IF OBJECT_ID(N'dbo.HistoricalSeason', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.HistoricalSeason (
        Slug nvarchar(100) NOT NULL CONSTRAINT PK_HistoricalSeason PRIMARY KEY,
        Name nvarchar(160) NOT NULL,
        SeasonYear int NOT NULL,
        SourceHash char(64) NOT NULL,
        ImportedUtc datetimeoffset NOT NULL CONSTRAINT DF_HistoricalSeason_ImportedUtc DEFAULT SYSUTCDATETIME(),
        Payload nvarchar(max) NOT NULL,
        CONSTRAINT CK_HistoricalSeason_Json CHECK (ISJSON(Payload) = 1),
        CONSTRAINT CK_HistoricalSeason_Year CHECK (SeasonYear BETWEEN 1900 AND 9999)
    );
END;
