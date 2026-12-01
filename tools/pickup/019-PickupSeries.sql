SET XACT_ABORT ON;
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
SET ANSI_WARNINGS ON;
SET ANSI_PADDING ON;
SET ANSI_NULL_DFLT_ON ON;
SET ARITHABORT ON;
SET CONCAT_NULL_YIELDS_NULL ON;
SET NUMERIC_ROUNDABORT OFF;
SET NOCOUNT ON;
IF DB_NAME() NOT IN (N'LeagueScramblerDev', N'LeagueScramblerPickupTest')
 AND NOT (DB_NAME()=N'LeagueScrambler' AND @@TRANCOUNT>0 AND TRY_CONVERT(int,SESSION_CONTEXT(N'PickupProductionRelease'))=1)
 THROW 51000,'Use a Development catalog or the authorized Pickup release transaction.',1;
BEGIN TRANSACTION;
IF OBJECT_ID('dbo.PickupSeries') IS NULL
BEGIN
    CREATE TABLE dbo.PickupSeries (
        Id uniqueidentifier PRIMARY KEY, OrganizerId int NOT NULL REFERENCES dbo.[User](UserId),
        VenueId int NULL REFERENCES dbo.PickupVenue(Id), LegacyLeagueId int NULL REFERENCES dbo.LeagueType(ID),
        Name nvarchar(100) NOT NULL, Sport nvarchar(40) NOT NULL, Description nvarchar(1200) NULL,
        TimeZone nvarchar(80) NOT NULL, Weekday int NOT NULL CHECK (Weekday BETWEEN 0 AND 6),
        StartTime time NULL, EndDate date NULL, DurationMinutes int NOT NULL CHECK (DurationMinutes BETWEEN 30 AND 720),
        Status nvarchar(12) NOT NULL CHECK (Status IN ('Active','Paused','Archived')),
        DefaultsJson nvarchar(max) NOT NULL CHECK (ISJSON(DefaultsJson)=1), Version int NOT NULL
    );
    CREATE UNIQUE INDEX UX_PickupSeries_LegacyLeague ON dbo.PickupSeries(LegacyLeagueId) WHERE LegacyLeagueId IS NOT NULL;
    CREATE TABLE dbo.PickupSeriesPlayer (
        SeriesId uniqueidentifier NOT NULL REFERENCES dbo.PickupSeries(Id),
        PlayerId int NOT NULL REFERENCES dbo.Player(Id), PRIMARY KEY(SeriesId,PlayerId)
    );
    CREATE TABLE dbo.PickupSeriesManager (
        SeriesId uniqueidentifier NOT NULL REFERENCES dbo.PickupSeries(Id),
        AccountId int NOT NULL REFERENCES dbo.[User](UserId), PRIMARY KEY(SeriesId,AccountId)
    );
    ALTER TABLE dbo.PickupSession ALTER COLUMN VenueId int NULL;
    ALTER TABLE dbo.PickupSession ADD SeriesId uniqueidentifier NULL REFERENCES dbo.PickupSeries(Id),
        SeriesDefaultsJson nvarchar(max) NULL, AttendanceVersion int NOT NULL CONSTRAINT DF_PickupSession_AttendanceVersion DEFAULT(0);
    EXEC(N'CREATE UNIQUE INDEX UX_PickupSession_SeriesDate ON dbo.PickupSession(SeriesId,LocalDate) WHERE SeriesId IS NOT NULL');
    ALTER TABLE dbo.PickupGameSet ADD RequestId uniqueidentifier NULL;
    EXEC(N'CREATE UNIQUE INDEX UX_PickupGameSet_Request ON dbo.PickupGameSet(SessionId,RequestId) WHERE RequestId IS NOT NULL');
END;
IF COL_LENGTH('dbo.PickupSeriesPlayer','DisplayName') IS NULL
    ALTER TABLE dbo.PickupSeriesPlayer ADD DisplayName nvarchar(100) NULL;
IF OBJECT_ID('dbo.PickupScoreRevision') IS NULL
    CREATE TABLE dbo.PickupScoreRevision (
        GameSetId uniqueidentifier NOT NULL REFERENCES dbo.PickupGameSet(Id),
        Version int NOT NULL, ChangedBy int NOT NULL REFERENCES dbo.[User](UserId),
        ChangedUtc datetimeoffset NOT NULL, PriorScoresJson nvarchar(max) NOT NULL CHECK(ISJSON(PriorScoresJson)=1),
        PRIMARY KEY(GameSetId,Version)
    );
IF COL_LENGTH('dbo.PickupSession','AttendanceVersion') IS NULL OR COL_LENGTH('dbo.PickupGameSet','RequestId') IS NULL
 THROW 51001,'Incomplete Pickup Series schema.',1;
COMMIT;
