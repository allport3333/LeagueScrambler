-- Reviewed local archive labels only. No operational EventTypeId values are changed.
SET NOCOUNT ON;
SET XACT_ABORT ON;
IF DB_NAME() <> N'LeagueScramblerDev' THROW 51000, 'Run this reviewed seed on LeagueScramblerDev only.', 1;
DECLARE @expected table (Id int, Title nvarchar(128), Type int, Reason nvarchar(400));
INSERT @expected VALUES
(2,N'Saturday Pickup',3,N'Organizer-confirmed recurring pickup. Saved rotating teams and attendance without fixed teams, league fixtures or guided pickup sessions.'),
(26,N'Sunday Night Pickup',3,N'Organizer-confirmed recurring pickup. Saved rotating teams and attendance without fixed teams, league fixtures or guided pickup sessions.'),
(30,N'Advanced 3s Tourney Jan 2025',2,N'Organizer-confirmed legacy tournament. Saved rotating teams; no fixed-team schedule or configured Tournament Center workflow.');
BEGIN TRANSACTION;
IF EXISTS (SELECT 1 FROM @expected e WHERE NOT EXISTS (
    SELECT 1 FROM dbo.LeagueType l WITH (UPDLOCK,HOLDLOCK) WHERE l.ID=e.Id AND l.LeagueName=e.Title AND l.EventTypeId=1
    AND EXISTS (SELECT 1 FROM dbo.KingQueenTeam t WHERE t.LeagueID=l.ID AND t.ScrambleWithScoresToBeSaved=1)
    AND NOT EXISTS (SELECT 1 FROM dbo.LeagueTeam t WHERE t.LeagueID=l.ID)
    AND NOT EXISTS (SELECT 1 FROM dbo.LeagueSchedule s WHERE s.LeagueID=l.ID)
    AND NOT EXISTS (SELECT 1 FROM dbo.TournamentConfiguration c WHERE c.LeagueId=l.ID)
)) THROW 51001, 'A reviewed target or its compatibility evidence changed.', 1;
INSERT dbo.HistoricalActivityClassification (LeagueId,OriginalType,ActivityType,Reason,ChangedBy,ChangedUtc)
SELECT e.Id,1,e.Type,e.Reason,ORIGINAL_LOGIN(),SYSUTCDATETIME()
FROM @expected e WHERE NOT EXISTS (SELECT 1 FROM dbo.HistoricalActivityClassification h WITH (UPDLOCK,HOLDLOCK)
    WHERE h.LeagueId=e.Id);
COMMIT TRANSACTION;
SELECT LeagueId,OriginalType,ActivityType,ChangedBy,ChangedUtc FROM dbo.HistoricalActivityClassification ORDER BY Id;
