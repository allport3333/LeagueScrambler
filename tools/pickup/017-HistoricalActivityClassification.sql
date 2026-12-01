IF OBJECT_ID(N'dbo.HistoricalActivityClassification', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.HistoricalActivityClassification (
        Id int IDENTITY PRIMARY KEY,
        LeagueId int NOT NULL,
        OriginalType int NOT NULL CHECK (OriginalType IN (1,2,3)),
        ActivityType int NOT NULL CHECK (ActivityType IN (1,2,3)),
        Reason nvarchar(400) NOT NULL,
        ChangedBy nvarchar(128) NOT NULL,
        ChangedUtc datetime2 NOT NULL
    );
    CREATE INDEX IX_HistoricalActivityClassification_League
        ON dbo.HistoricalActivityClassification (LeagueId, Id DESC);
END;
