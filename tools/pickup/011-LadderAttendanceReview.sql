SET XACT_ABORT ON;
BEGIN TRANSACTION;
IF OBJECT_ID(N'dbo.LadderWeek', N'U') IS NULL OR OBJECT_ID(N'dbo.LadderWeekSlot', N'U') IS NULL
    THROW 51111, 'The existing Ladder schema is required before applying attendance review.', 1;
IF COL_LENGTH(N'dbo.LadderWeek', N'AttendanceReviewedUtc') IS NULL
    ALTER TABLE dbo.LadderWeek ADD AttendanceReviewedUtc datetimeoffset NULL;
IF COL_LENGTH(N'dbo.LadderWeek', N'AttendanceReviewedBy') IS NULL
    ALTER TABLE dbo.LadderWeek ADD AttendanceReviewedBy int NULL;
IF COL_LENGTH(N'dbo.LadderWeekSlot', N'SubPlaying') IS NULL
    ALTER TABLE dbo.LadderWeekSlot ADD SubPlaying bit NOT NULL CONSTRAINT DF_LadderWeekSlot_SubPlaying DEFAULT (0);
IF COL_LENGTH(N'dbo.LadderWeekSlot', N'SubstituteName') IS NULL
    ALTER TABLE dbo.LadderWeekSlot ADD SubstituteName nvarchar(100) NULL;
COMMIT;
