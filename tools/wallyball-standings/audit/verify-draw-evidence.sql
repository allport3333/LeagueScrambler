-- Read-only reconciliation for the December 5 Development publications.
SET NOCOUNT ON;
IF DB_NAME() <> 'LeagueScramblerDev' THROW 51000, 'Expected Development catalog.', 1;
DECLARE @original bigint = 2, @corrected bigint = 3;
IF NOT EXISTS (SELECT 1 FROM dbo.WsrRun WHERE Id=@original AND Algorithm='WSR-1.0' AND State='Published')
    OR NOT EXISTS (SELECT 1 FROM dbo.WsrRun WHERE Id=@corrected AND Algorithm='WSR-1.1' AND State='Published')
    THROW 51000, 'Expected the retained historical snapshots.', 1;

-- Score row, team, round and seat identities are separate from rating-game identity.
WITH SourceSides AS (
    SELECT g.SourceId, g.Played, g.Format, side.TeamId, side.Score, side.OtherScore, side.Lineup,
        CONVERT(int,JSON_VALUE(parts.path,'$[1]')) LeagueId,
        CONVERT(int,JSON_VALUE(parts.path,'$[2]')) DrawNumber,
        CONVERT(int,JSON_VALUE(parts.path,'$[5]')) RoundNumber
    FROM dbo.WsrGame g
    CROSS APPLY (VALUES('["'+REPLACE(g.SourceId,'/','","')+'"]')) parts(path)
    CROSS APPLY (VALUES
        (CONVERT(int,JSON_VALUE(parts.path,'$[3]')),JSON_VALUE(g.Document,'$.scoreA'),JSON_VALUE(g.Document,'$.scoreB'),JSON_QUERY(g.Document,'$.a')),
        (CONVERT(int,JSON_VALUE(parts.path,'$[4]')),JSON_VALUE(g.Document,'$.scoreB'),JSON_VALUE(g.Document,'$.scoreA'),JSON_QUERY(g.Document,'$.b'))
    ) side(TeamId,Score,OtherScore,Lineup)
    WHERE g.RunId=@corrected
), Compared AS (
    SELECT s.SourceId, rs.Id ScoreRowId,
        CASE WHEN t.LeagueID=s.LeagueId AND t.ScrambleNumber=s.DrawNumber AND t.ScrambleWithScoresToBeSaved=1
             AND rs.RoundScore=CONVERT(int,s.Score) AND rs.RoundWon=IIF(CONVERT(int,s.Score)>CONVERT(int,s.OtherScore),1,0)
             AND p.Lineup=s.Lineup AND NOT EXISTS (
                 SELECT 1 FROM dbo.KingQueenPlayer seat WHERE seat.KingQueenTeamId=t.Id AND seat.isSubScore=1
                 AND (s.Format<>'King Queen' OR NOT EXISTS (SELECT 1 FROM dbo.PlayerSignIn a WHERE a.PlayerId=seat.PlayerId
                     AND a.LeagueId=t.LeagueID AND CONVERT(date,a.DateTime)=s.Played)))
             THEN 1 ELSE 0 END MatchesSource
    FROM SourceSides s LEFT JOIN dbo.KingQueenTeam t ON t.Id=s.TeamId
    LEFT JOIN dbo.KingQueenRoundScores rs ON rs.KingQueenTeamId=s.TeamId AND rs.RoundId=s.RoundNumber
    OUTER APPLY (SELECT '['+STRING_AGG(CONVERT(varchar(max),seat.PlayerId),',') WITHIN GROUP (ORDER BY seat.PlayerId)+']' Lineup
        FROM dbo.KingQueenPlayer seat WHERE seat.KingQueenTeamId=t.Id) p
)
SELECT COUNT(DISTINCT SourceId) Games, COUNT(*) SideRows, COUNT(DISTINCT ScoreRowId) DistinctScoreRows,
       SUM(1-MatchesSource) Mismatches FROM Compared;

SELECT COUNT(*) SharedGames, SUM(CASE WHEN a.Played=b.Played AND a.Format=b.Format
    AND JSON_QUERY(a.Document,'$.a')=JSON_QUERY(b.Document,'$.a') AND JSON_QUERY(a.Document,'$.b')=JSON_QUERY(b.Document,'$.b')
    AND JSON_VALUE(a.Document,'$.scoreA')=JSON_VALUE(b.Document,'$.scoreA') AND JSON_VALUE(a.Document,'$.scoreB')=JSON_VALUE(b.Document,'$.scoreB')
    THEN 0 ELSE 1 END) ChangedGames
FROM dbo.WsrGame a JOIN dbo.WsrGame b ON a.SourceId=b.SourceId AND b.RunId=@corrected WHERE a.RunId=@original;
