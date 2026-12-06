-- Run against the verified application catalog after a verified full backup.
SET XACT_ABORT ON;
BEGIN TRANSACTION;
IF OBJECT_ID('dbo.WsrSportReview','U') IS NULL
    CREATE TABLE dbo.WsrSportReview(LeagueId int NOT NULL PRIMARY KEY REFERENCES dbo.LeagueType(ID),
        Sport nvarchar(40) NOT NULL, Evidence nvarchar(400) NOT NULL, ReviewedUtc datetime2 NOT NULL DEFAULT SYSUTCDATETIME());
IF OBJECT_ID('dbo.WsrRun','U') IS NULL
    CREATE TABLE dbo.WsrRun(Id bigint IDENTITY PRIMARY KEY, Algorithm varchar(40) NOT NULL, Parameters nvarchar(max) NOT NULL,
        SourceHash char(64) NOT NULL, Cutoff date NOT NULL, TriggerSource varchar(30) NOT NULL,
        StartedUtc datetime2 NOT NULL DEFAULT SYSUTCDATETIME(), FinishedUtc datetime2 NULL,
        State varchar(20) NOT NULL, Failure nvarchar(500) NULL, Coverage nvarchar(max) NULL, Summary nvarchar(max) NULL);
IF OBJECT_ID('dbo.WsrPublication','U') IS NULL
    CREATE TABLE dbo.WsrPublication(Id tinyint PRIMARY KEY CHECK(Id=1), PublishedRun bigint NULL REFERENCES dbo.WsrRun(Id),
        Pending bit NOT NULL DEFAULT 1, LastCheckedUtc datetime2 NULL);
IF NOT EXISTS(SELECT 1 FROM dbo.WsrPublication WHERE Id=1) INSERT dbo.WsrPublication(Id) VALUES(1);
IF OBJECT_ID('dbo.WsrPlayer','U') IS NULL
BEGIN
    CREATE TABLE dbo.WsrPlayer(RunId bigint NOT NULL REFERENCES dbo.WsrRun(Id), Model varchar(8) NOT NULL,
        PlayerId int NOT NULL, Name nvarchar(300) NOT NULL, Rating float NULL, RankingValue float NULL, Pool int NULL,
        Rank int NULL, Reliability varchar(16) NOT NULL, Active bit NOT NULL, Games int NOT NULL, WinPercent float NULL,
        Document nvarchar(max) NOT NULL, PRIMARY KEY(RunId,Model,PlayerId));
    CREATE INDEX IX_WsrPlayer_Ranking ON dbo.WsrPlayer(RunId,Model,Pool,Rank,PlayerId);
END;
IF OBJECT_ID('dbo.WsrGame','U') IS NULL
BEGIN
    CREATE TABLE dbo.WsrGame(RunId bigint NOT NULL REFERENCES dbo.WsrRun(Id), SourceId varchar(240) NOT NULL,
        Played date NOT NULL, Format varchar(40) NOT NULL, Document nvarchar(max) NOT NULL, PRIMARY KEY(RunId,SourceId));
    CREATE TABLE dbo.WsrGamePlayer(RunId bigint NOT NULL, PlayerId int NOT NULL, SourceId varchar(240) NOT NULL,
        PRIMARY KEY(RunId,PlayerId,SourceId), FOREIGN KEY(RunId,SourceId) REFERENCES dbo.WsrGame(RunId,SourceId));
END;
IF OBJECT_ID('dbo.WsrIssue','U') IS NULL
    CREATE TABLE dbo.WsrIssue(Id bigint IDENTITY PRIMARY KEY, RunId bigint NOT NULL REFERENCES dbo.WsrRun(Id),
        Source nvarchar(240) NOT NULL, Event nvarchar(240) NOT NULL, Format nvarchar(50) NOT NULL, Reason nvarchar(180) NOT NULL);
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID('dbo.WsrIssue') AND name='IX_WsrIssue_Run')
    CREATE INDEX IX_WsrIssue_Run ON dbo.WsrIssue(RunId,Format,Id);
COMMIT;
