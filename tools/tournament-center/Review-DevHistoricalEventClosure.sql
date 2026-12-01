-- Reviewed Development-only decisions. Final K/Q placement is independent of team fixture completeness.
SET NOCOUNT ON;
SET XACT_ABORT ON;
IF DB_NAME() <> N'LeagueScramblerDev' THROW 51000, 'Expected LeagueScramblerDev.', 1;
DECLARE @reviewed table (Id int PRIMARY KEY, Name nvarchar(100), LastFixture date, LastDraw date, KqFinal bit, Reason nvarchar(500));
INSERT @reviewed VALUES
(27,N'WW Winter 2025','20250406','20250406',1,N'Ten saved K/Q draws with five games per team through the last scheduled night. Eight team fixtures lack paired score records. Ended league with verified final K/Q results.'),
(33,N'WW Fall 2025','20251130','20251207',0,N'Season has ended. Nine scheduled team fixtures lack paired scores; two unscored K/Q draws share dates with scored draws. Supersession is unverified.'),
(30,N'Advanced 3s Tourney Jan 2025',NULL,'20250125',0,N'Previously archived as ended. Twelve unscored saved teams and no final tournament record.'),
(31,N'Wallyball Unicorn Tournament',NULL,'20250322',0,N'Previously archived as ended. All saved teams have recorded scores; the legacy record has no authoritative final-round plan or final declaration.');
SELECT l.ID,l.LeagueName,l.EventTypeId,l.IsActive,r.LastFixture,r.LastDraw,N'Ended' AS ProposedStatus,r.KqFinal,r.Reason
FROM @reviewed r JOIN dbo.LeagueType l ON l.ID=r.Id ORDER BY r.Id;

BEGIN TRANSACTION;
IF EXISTS (
    SELECT 1 FROM @reviewed r WHERE NOT EXISTS (
        SELECT 1 FROM dbo.LeagueType l WITH(UPDLOCK,HOLDLOCK)
        WHERE l.ID=r.Id AND l.LeagueName=r.Name AND l.EventTypeId=CASE WHEN r.Id=31 THEN 2 ELSE 1 END
        AND ISNULL((SELECT CONVERT(date,MAX(s.Date)) FROM dbo.LeagueSchedule s WHERE s.LeagueId=r.Id),'19000101')=ISNULL(r.LastFixture,'19000101')
        AND (SELECT CONVERT(date,MAX(k.DateOfTeam)) FROM dbo.KingQueenTeam k WHERE k.LeagueID=r.Id AND k.ScrambleWithScoresToBeSaved=1)=r.LastDraw
        AND NOT EXISTS (SELECT 1 FROM dbo.LeagueScheduleEvent e WHERE e.LeagueId=r.Id AND e.Date>r.LastDraw)
    )
) THROW 51001, 'A reviewed event changed.', 1;
IF (SELECT COUNT(DISTINCT k.ScrambleNumber) FROM dbo.KingQueenTeam k WHERE k.LeagueID=27 AND k.ScrambleWithScoresToBeSaved=1)<>10
OR EXISTS (SELECT 1 FROM dbo.KingQueenTeam k WHERE k.LeagueID=27 AND k.ScrambleWithScoresToBeSaved=1 AND
    (SELECT COUNT(*) FROM dbo.KingQueenRoundScores s WHERE s.KingQueenTeamId=k.Id)<>5)
OR EXISTS (SELECT 1 FROM dbo.KingQueenTeam k WHERE k.LeagueID=27 AND k.ScrambleWithScoresToBeSaved=1 AND
    (SELECT COUNT(DISTINCT s.RoundId) FROM dbo.KingQueenRoundScores s WHERE s.KingQueenTeamId=k.Id AND s.RoundId BETWEEN 1 AND 5)<>5)
THROW 51002, 'Reviewed K/Q results are incomplete.', 1;

DECLARE @inserted table (LeagueId int PRIMARY KEY);
INSERT dbo.HistoricalEventClosure (LeagueId,WasActive,Status,KingQueenFinal,Reason,ChangedBy,ChangedUtc)
OUTPUT inserted.LeagueId INTO @inserted
SELECT r.Id,l.IsActive,N'Ended',r.KqFinal,r.Reason,ORIGINAL_LOGIN(),SYSUTCDATETIME()
FROM @reviewed r JOIN dbo.LeagueType l ON l.ID=r.Id
WHERE NOT EXISTS (SELECT 1 FROM dbo.HistoricalEventClosure c WITH(UPDLOCK,HOLDLOCK) WHERE c.LeagueId=r.Id);
UPDATE l SET IsActive=0 FROM dbo.LeagueType l JOIN @inserted i ON i.LeagueId=l.ID WHERE l.IsActive=1;
COMMIT TRANSACTION;
SELECT c.LeagueId,c.WasActive,c.Status,c.KingQueenFinal,c.ChangedUtc
FROM dbo.HistoricalEventClosure c JOIN @reviewed r ON r.Id=c.LeagueId ORDER BY c.Id;
