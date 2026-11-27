SET XACT_ABORT ON;
BEGIN TRANSACTION;
IF OBJECT_ID(N'dbo.LadderScoreCorrection', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.LadderScoreCorrection (
        Id int IDENTITY NOT NULL CONSTRAINT PK_LadderScoreCorrection PRIMARY KEY,
        WeekId int NOT NULL,
        Court int NOT NULL,
        GameNumber int NOT NULL,
        ActorId int NOT NULL,
        CorrectedUtc datetimeoffset NOT NULL,
        Reason nvarchar(500) NOT NULL,
        Impact nvarchar(max) NOT NULL,
        CONSTRAINT FK_LadderScoreCorrection_Game FOREIGN KEY (WeekId, Court, GameNumber)
            REFERENCES dbo.LadderGame (WeekId, Court, Number)
    );
    CREATE INDEX IX_LadderScoreCorrection_Game ON dbo.LadderScoreCorrection(WeekId, Court, GameNumber, Id);
END;
COMMIT TRANSACTION;
