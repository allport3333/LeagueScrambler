-- SQL Server's commit journal is the durable invalidation queue. It also observes
-- reviewed SQL imports and corrections made outside EF. Existing applications
-- retain their OUTPUT statements and do not need DML triggers.
SET XACT_ABORT ON;
IF OBJECT_ID('dbo.WsrPublication','U') IS NULL THROW 51000,'Apply WSR migration 001 first.',1;
IF NOT EXISTS(SELECT 1 FROM sys.change_tracking_databases WHERE database_id=DB_ID())
    ALTER DATABASE CURRENT SET CHANGE_TRACKING = ON (CHANGE_RETENTION=7 DAYS,AUTO_CLEANUP=ON);
BEGIN TRANSACTION;
DECLARE @table sysname;
DECLARE sources CURSOR LOCAL FAST_FORWARD FOR
SELECT name FROM sys.tables WHERE schema_id=SCHEMA_ID('dbo') AND name IN
('WsrSportReview','EventFacility','LeagueType','HistoricalActivityClassification','HistoricalSeason','HistoricalIdentityAudit',
 'LeagueSettings','LeagueTeamScore','LeagueTeam','LeagueSchedule','KingQueenTeam','KingQueenPlayer','KingQueenRoundScores',
 'LeagueNightScramble','PlayerSignIn','PickupGameSet','PickupSession','PickupSeries','RotatingPairsRevision',
 'TournamentConfiguration','TournamentRound','LadderWeek','LadderWeekSlot','LadderGame','Player')
AND NOT EXISTS(SELECT 1 FROM sys.change_tracking_tables WHERE object_id=sys.tables.object_id);
OPEN sources;
FETCH NEXT FROM sources INTO @table;
WHILE @@FETCH_STATUS=0
BEGIN
    DECLARE @statement nvarchar(500)=N'ALTER TABLE dbo.'+QUOTENAME(@table)+N' ENABLE CHANGE_TRACKING';
    EXEC sp_executesql @statement;
    FETCH NEXT FROM sources INTO @table;
END;
CLOSE sources;
DEALLOCATE sources;
IF COL_LENGTH('dbo.WsrPublication','Enabled') IS NULL
BEGIN
    ALTER TABLE dbo.WsrPublication ADD Enabled bit NOT NULL DEFAULT 0, ProcessedRevision bigint NULL,
        ScannedDate date NULL, Progress nvarchar(160) NULL, RetryAfterUtc datetime2 NULL, FailureCount int NOT NULL DEFAULT 0;
    EXEC(N'UPDATE dbo.WsrPublication SET Enabled=CASE WHEN PublishedRun IS NULL THEN 0 ELSE 1 END, Pending=0;');
END;
IF COL_LENGTH('dbo.WsrRun','SkillHash') IS NULL
    ALTER TABLE dbo.WsrRun ADD SkillHash char(64) NULL, SourceRevision bigint NULL;
COMMIT;
