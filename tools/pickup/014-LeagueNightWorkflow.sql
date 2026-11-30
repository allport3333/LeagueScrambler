SET XACT_ABORT ON;
IF OBJECT_ID(N'dbo.LeagueNightWorkflow', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.LeagueNightWorkflow (
        LeagueId int NOT NULL,
        Activity nvarchar(16) NOT NULL,
        Date date NOT NULL,
        Step int NOT NULL,
        Version uniqueidentifier NOT NULL,
        CompletedUtc datetimeoffset NULL,
        CONSTRAINT PK_LeagueNightWorkflow PRIMARY KEY (LeagueId, Activity, Date),
        CONSTRAINT FK_LeagueNightWorkflow_League FOREIGN KEY (LeagueId) REFERENCES dbo.LeagueType(ID)
    );
END;
IF COL_LENGTH('dbo.LeagueNightWorkflow', 'Configuration') IS NULL
    ALTER TABLE dbo.LeagueNightWorkflow ADD Configuration nvarchar(max) NULL;
IF OBJECT_ID(N'dbo.LeagueNightScramble', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.LeagueNightScramble (
        LeagueId int NOT NULL, Activity nvarchar(16) NOT NULL, Date date NOT NULL,
        RequestId uniqueidentifier NOT NULL, ScrambleNumber int NOT NULL, ExpectedRounds int NOT NULL,
        CONSTRAINT PK_LeagueNightScramble PRIMARY KEY (LeagueId,Activity,Date,RequestId),
        CONSTRAINT FK_LeagueNightScramble_Night FOREIGN KEY (LeagueId,Activity,Date) REFERENCES dbo.LeagueNightWorkflow(LeagueId,Activity,Date),
        CONSTRAINT UQ_LeagueNightScramble_Number UNIQUE (LeagueId,ScrambleNumber)
    );
END;
IF COL_LENGTH('dbo.LeagueNightScramble', 'VersionAfterSave') IS NULL
    ALTER TABLE dbo.LeagueNightScramble ADD VersionAfterSave uniqueidentifier NULL;
