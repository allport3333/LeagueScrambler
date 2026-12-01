SET XACT_ABORT ON;
BEGIN TRANSACTION;

IF COL_LENGTH('dbo.LeagueTeamScore', 'GameNumber') IS NULL
    ALTER TABLE dbo.LeagueTeamScore ADD GameNumber int NULL;
IF COL_LENGTH('dbo.LeagueTeamScore', 'CorrectionVersion') IS NULL
    ALTER TABLE dbo.LeagueTeamScore ADD CorrectionVersion uniqueidentifier NULL;

IF OBJECT_ID('dbo.LeagueTeamScoreCorrection', 'U') IS NULL
BEGIN
    CREATE TABLE dbo.LeagueTeamScoreCorrection (
        Id int IDENTITY PRIMARY KEY,
        ScheduleId int NOT NULL,
        ScoreId int NOT NULL,
        UserId int NOT NULL,
        CorrectedUtc datetime2 NOT NULL,
        OriginalScore int NOT NULL,
        CorrectedScore int NOT NULL,
        OriginalWonGame bit NOT NULL,
        CorrectedWonGame bit NOT NULL
    );
    CREATE INDEX IX_LeagueTeamScoreCorrection_ScoreId
        ON dbo.LeagueTeamScoreCorrection (ScoreId, Id);
END;

COMMIT;
