-- Only reviewed 2025 events with saved legacy assignments and no guided setup.
SET NOCOUNT ON;
SET XACT_ABORT ON;
IF DB_NAME() <> N'LeagueScramblerDev' THROW 51000, 'Expected LeagueScramblerDev.', 1;
DECLARE @reviewed table (Id int PRIMARY KEY, Name nvarchar(100), DatePlayed date);
INSERT @reviewed VALUES
(30, N'Advanced 3s Tourney Jan 2025', '20250125'),
(31, N'Wallyball Unicorn Tournament', '20250322');

BEGIN TRANSACTION;
IF EXISTS (
    SELECT 1 FROM @reviewed target WHERE NOT EXISTS (
        SELECT 1 FROM dbo.LeagueType l WITH (UPDLOCK, HOLDLOCK)
        WHERE l.ID=target.Id AND l.LeagueName=target.Name
        AND (l.EventTypeId=2 OR (
            SELECT TOP (1) a.ActivityType FROM dbo.HistoricalActivityClassification a
            WHERE a.LeagueId=l.ID AND a.OriginalType=l.EventTypeId ORDER BY a.Id DESC)=2)
        AND NOT EXISTS (SELECT 1 FROM dbo.TournamentConfiguration c WHERE c.LeagueId=l.ID)
        AND NOT EXISTS (SELECT 1 FROM dbo.TournamentRound r WHERE r.LeagueId=l.ID)
        AND EXISTS (SELECT 1 FROM dbo.KingQueenTeam t WHERE t.LeagueID=l.ID
            AND t.ScrambleWithScoresToBeSaved=1 AND CONVERT(date,t.DateOfTeam)=target.DatePlayed)
        AND NOT EXISTS (SELECT 1 FROM dbo.KingQueenTeam t WHERE t.LeagueID=l.ID
            AND t.ScrambleWithScoresToBeSaved=1 AND CONVERT(date,t.DateOfTeam)<>target.DatePlayed)
    )
) THROW 51001, 'A reviewed tournament has changed. Inspect before archiving.', 1;

UPDATE l SET IsActive=0
OUTPUT INSERTED.ID, INSERTED.LeagueName, DELETED.IsActive AS WasActive, INSERTED.IsActive AS IsActive
FROM dbo.LeagueType l JOIN @reviewed target ON target.Id=l.ID
WHERE l.IsActive=1;
COMMIT TRANSACTION;
