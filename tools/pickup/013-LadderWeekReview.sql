SET XACT_ABORT ON;
BEGIN TRANSACTION;
IF OBJECT_ID(N'dbo.LadderWeekReview',N'U') IS NULL
BEGIN
    CREATE TABLE dbo.LadderWeekReview (
        Id int IDENTITY CONSTRAINT PK_LadderWeekReview PRIMARY KEY,
        WeekId int NOT NULL CONSTRAINT FK_LadderWeekReview_Week REFERENCES dbo.LadderWeek(Id),
        ActorId int NOT NULL,
        RecordedUtc datetimeoffset NOT NULL,
        Reason nvarchar(500) NOT NULL,
        Kind nvarchar(40) NOT NULL,
        BeforeState nvarchar(max) NOT NULL,
        AfterState nvarchar(max) NOT NULL,
        AppliedVersion uniqueidentifier NOT NULL,
        ReversesId int NULL CONSTRAINT FK_LadderWeekReview_Reversal REFERENCES dbo.LadderWeekReview(Id)
    );
    CREATE INDEX IX_LadderWeekReview_Week ON dbo.LadderWeekReview(WeekId,Id DESC);
END;
COMMIT TRANSACTION;
