SET XACT_ABORT ON;
SET NOCOUNT ON;
BEGIN TRANSACTION;

IF OBJECT_ID(N'dbo.LadderWeek', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.LadderWeek (
        Id int IDENTITY NOT NULL CONSTRAINT PK_LadderWeek PRIMARY KEY,
        LeagueId int NOT NULL CONSTRAINT FK_LadderWeek_League FOREIGN KEY REFERENCES dbo.LeagueType(ID),
        WeekNumber int NOT NULL CONSTRAINT CK_LadderWeek_Number CHECK (WeekNumber > 0),
        GameDate date NOT NULL,
        TimeZone nvarchar(80) NOT NULL,
        Rules nvarchar(1000) NOT NULL,
        Version uniqueidentifier NOT NULL,
        FinalizedUtc datetimeoffset NULL,
        FinalizedBy int NULL,
        MovementDecision nvarchar(max) NULL,
        CONSTRAINT UQ_LadderWeek_LeagueWeek UNIQUE (LeagueId, WeekNumber)
    );
    CREATE TABLE dbo.LadderWeekSlot (
        WeekId int NOT NULL CONSTRAINT FK_LadderWeekSlot_Week FOREIGN KEY REFERENCES dbo.LadderWeek(Id),
        PlayerId int NOT NULL CONSTRAINT FK_LadderWeekSlot_Registered FOREIGN KEY REFERENCES dbo.Player(Id),
        PlayingPlayerId int NOT NULL CONSTRAINT FK_LadderWeekSlot_Playing FOREIGN KEY REFERENCES dbo.Player(Id),
        Court int NOT NULL CONSTRAINT CK_LadderWeekSlot_Court CHECK (Court > 0),
        Seat int NOT NULL CONSTRAINT CK_LadderWeekSlot_Seat CHECK (Seat BETWEEN 1 AND 6),
        Deduction int NOT NULL CONSTRAINT CK_LadderWeekSlot_Deduction CHECK (Deduction >= 0),
        DeductionReason nvarchar(500) NULL,
        NextCourt int NULL,
        CONSTRAINT PK_LadderWeekSlot PRIMARY KEY (WeekId, PlayerId),
        CONSTRAINT UQ_LadderWeekSlot_Playing UNIQUE (WeekId, PlayingPlayerId),
        CONSTRAINT UQ_LadderWeekSlot_Seat UNIQUE (WeekId, Court, Seat),
        CONSTRAINT CK_LadderWeekSlot_Movement CHECK (NextCourt IS NULL OR (NextCourt > 0 AND ABS(NextCourt - Court) <= 1))
    );
    CREATE TABLE dbo.LadderGame (
        WeekId int NOT NULL CONSTRAINT FK_LadderGame_Week FOREIGN KEY REFERENCES dbo.LadderWeek(Id),
        Court int NOT NULL CONSTRAINT CK_LadderGame_Court CHECK (Court > 0),
        Number int NOT NULL CONSTRAINT CK_LadderGame_Number CHECK (Number BETWEEN 1 AND 10),
        TeamIds nvarchar(160) NOT NULL,
        FirstScore int NULL CONSTRAINT CK_LadderGame_First CHECK (FirstScore >= 0),
        SecondScore int NULL CONSTRAINT CK_LadderGame_Second CHECK (SecondScore >= 0),
        RecordedBy int NULL,
        UpdatedUtc datetimeoffset NULL,
        CONSTRAINT PK_LadderGame PRIMARY KEY (WeekId, Court, Number),
        CONSTRAINT CK_LadderGame_ScorePair CHECK ((FirstScore IS NULL AND SecondScore IS NULL) OR
            (FirstScore IS NOT NULL AND SecondScore IS NOT NULL))
    );
END;
COMMIT TRANSACTION;
