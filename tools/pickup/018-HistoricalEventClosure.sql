IF OBJECT_ID(N'dbo.HistoricalEventClosure', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.HistoricalEventClosure (
        Id int IDENTITY PRIMARY KEY,
        LeagueId int NOT NULL,
        WasActive bit NOT NULL,
        Status nvarchar(12) NOT NULL CHECK (Status IN (N'Ended', N'Completed')),
        KingQueenFinal bit NOT NULL,
        Reason nvarchar(500) NOT NULL,
        ChangedBy nvarchar(128) NOT NULL,
        ChangedUtc datetime2 NOT NULL
    );
    CREATE INDEX IX_HistoricalEventClosure_Event ON dbo.HistoricalEventClosure (LeagueId, Id DESC);
END;
