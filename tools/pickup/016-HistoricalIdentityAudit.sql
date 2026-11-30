IF OBJECT_ID(N'dbo.HistoricalIdentityAudit', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.HistoricalIdentityAudit (
        AuditId int IDENTITY(1,1) NOT NULL CONSTRAINT PK_HistoricalIdentityAudit PRIMARY KEY,
        SeasonSlug nvarchar(100) NOT NULL,
        Division nvarchar(16) NOT NULL,
        HistoricalName nvarchar(160) NOT NULL,
        PriorIdentity nvarchar(20) NOT NULL,
        PlayerId int NOT NULL,
        ProfileName nvarchar(160) NOT NULL,
        CreatedProfile bit NOT NULL,
        Evidence nvarchar(500) NOT NULL,
        ChangedBy nvarchar(128) NOT NULL CONSTRAINT DF_HistoricalIdentityAudit_ChangedBy DEFAULT ORIGINAL_LOGIN(),
        ChangedUtc datetimeoffset NOT NULL CONSTRAINT DF_HistoricalIdentityAudit_ChangedUtc DEFAULT SYSUTCDATETIME(),
        CONSTRAINT FK_HistoricalIdentityAudit_Season FOREIGN KEY (SeasonSlug) REFERENCES dbo.HistoricalSeason(Slug)
    );
END;
