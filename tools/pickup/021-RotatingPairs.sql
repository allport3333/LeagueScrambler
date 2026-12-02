SET XACT_ABORT ON;
SET NOCOUNT ON;
BEGIN TRANSACTION;
IF OBJECT_ID('dbo.RotatingPairsRevision','U') IS NULL
BEGIN
    ALTER TABLE dbo.LeagueType DROP CONSTRAINT CK_LeagueType_Format;
    ALTER TABLE dbo.LeagueType WITH CHECK ADD CONSTRAINT CK_LeagueType_Format
        CHECK ([Format] BETWEEN 0 AND 5 AND (EventTypeId = 1 OR [Format] = 0));
    CREATE TABLE dbo.RotatingPairsRevision (
        LeagueId int NOT NULL REFERENCES dbo.LeagueType(ID),
        Revision int NOT NULL CHECK (Revision > 0),
        ActorId int NOT NULL,
        ChangedUtc datetime2 NOT NULL DEFAULT SYSUTCDATETIME(),
        Action varchar(24) NOT NULL,
        Reason nvarchar(400) NULL,
        Season varbinary(max) NOT NULL,
        CONSTRAINT PK_RotatingPairsRevision PRIMARY KEY (LeagueId, Revision)
    );
END;
COMMIT;
