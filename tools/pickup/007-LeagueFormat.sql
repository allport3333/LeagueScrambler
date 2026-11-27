SET XACT_ABORT ON;
SET NOCOUNT ON;
BEGIN TRANSACTION;
IF COL_LENGTH(N'dbo.LeagueType', N'Format') IS NULL
BEGIN
    ALTER TABLE dbo.LeagueType ADD [Format] tinyint NOT NULL
        CONSTRAINT DF_LeagueType_Format DEFAULT (0);
    EXEC(N'ALTER TABLE dbo.LeagueType ADD CONSTRAINT CK_LeagueType_Format
        CHECK ([Format] BETWEEN 0 AND 4 AND (EventTypeId = 1 OR [Format] = 0));');
END;
COMMIT TRANSACTION;
