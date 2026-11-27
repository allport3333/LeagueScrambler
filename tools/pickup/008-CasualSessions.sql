SET XACT_ABORT ON;
SET NOCOUNT ON;
BEGIN TRANSACTION;

IF OBJECT_ID(N'dbo.CasualSession', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.CasualSession (
        Id int IDENTITY NOT NULL CONSTRAINT PK_CasualSession PRIMARY KEY,
        LeagueId int NOT NULL CONSTRAINT FK_CasualSession_League FOREIGN KEY REFERENCES dbo.LeagueType(ID),
        Name nvarchar(100) NOT NULL,
        LocalDate date NOT NULL,
        LocalTime time NOT NULL,
        TimeZone nvarchar(80) NOT NULL,
        State tinyint NOT NULL CONSTRAINT CK_CasualSession_State CHECK (State BETWEEN 0 AND 5),
        Scoring tinyint NOT NULL CONSTRAINT CK_CasualSession_Scoring CHECK (Scoring BETWEEN 0 AND 3),
        CoursePar nvarchar(160) NOT NULL,
        MinimumParticipants int NOT NULL CONSTRAINT CK_CasualSession_Participants CHECK (MinimumParticipants BETWEEN 1 AND 100),
        AllowGuests bit NOT NULL,
        Version uniqueidentifier NOT NULL
    );
    CREATE INDEX IX_CasualSession_LeagueDate ON dbo.CasualSession(LeagueId, LocalDate, LocalTime);

    CREATE TABLE dbo.CasualParticipant (
        SessionId int NOT NULL CONSTRAINT FK_CasualParticipant_Session FOREIGN KEY REFERENCES dbo.CasualSession(Id),
        PlayerId int NOT NULL CONSTRAINT FK_CasualParticipant_Player FOREIGN KEY REFERENCES dbo.Player(Id),
        JoinedUtc datetimeoffset NOT NULL,
        CONSTRAINT PK_CasualParticipant PRIMARY KEY (SessionId, PlayerId)
    );

    CREATE TABLE dbo.CasualScore (
        SessionId int NOT NULL,
        PlayerId int NOT NULL,
        Position int NOT NULL CONSTRAINT CK_CasualScore_Position CHECK (Position BETWEEN 1 AND 36),
        [Value] int NOT NULL CONSTRAINT CK_CasualScore_Value CHECK ([Value] BETWEEN 0 AND 1000000),
        RecordedBy int NOT NULL,
        UpdatedUtc datetimeoffset NOT NULL,
        CONSTRAINT PK_CasualScore PRIMARY KEY (SessionId, PlayerId, Position),
        CONSTRAINT FK_CasualScore_Participant FOREIGN KEY (SessionId, PlayerId) REFERENCES dbo.CasualParticipant(SessionId, PlayerId)
    );

    CREATE TABLE dbo.CasualSessionAudit (
        Id bigint IDENTITY NOT NULL CONSTRAINT PK_CasualSessionAudit PRIMARY KEY,
        SessionId int NOT NULL CONSTRAINT FK_CasualSessionAudit_Session FOREIGN KEY REFERENCES dbo.CasualSession(Id),
        UserId int NOT NULL,
        CreatedUtc datetimeoffset NOT NULL,
        [Action] nvarchar(30) NOT NULL,
        Detail nvarchar(max) NOT NULL
    );
    CREATE INDEX IX_CasualSessionAudit_SessionId ON dbo.CasualSessionAudit(SessionId);
END;

COMMIT TRANSACTION;
