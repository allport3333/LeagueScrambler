SET XACT_ABORT ON;
BEGIN TRANSACTION;
IF OBJECT_ID(N'dbo.LadderRuleChange', N'U') IS NULL
    CREATE TABLE dbo.LadderRuleChange (
        Id int IDENTITY NOT NULL CONSTRAINT PK_LadderRuleChange PRIMARY KEY,
        LeagueId int NOT NULL CONSTRAINT FK_LadderRuleChange_League REFERENCES dbo.LeagueType(ID),
        EffectiveWeek int NOT NULL,
        ActorId int NOT NULL,
        ChangedUtc datetimeoffset NOT NULL,
        Impact nvarchar(max) NOT NULL
    );
IF OBJECT_ID(N'dbo.CK_LadderWeekSlot_Seat', N'C') IS NOT NULL
    ALTER TABLE dbo.LadderWeekSlot DROP CONSTRAINT CK_LadderWeekSlot_Seat;
ALTER TABLE dbo.LadderWeekSlot WITH CHECK ADD CONSTRAINT CK_LadderWeekSlot_Seat CHECK (Seat BETWEEN 1 AND 8);
IF OBJECT_ID(N'dbo.CK_LadderGame_Number', N'C') IS NOT NULL
    ALTER TABLE dbo.LadderGame DROP CONSTRAINT CK_LadderGame_Number;
ALTER TABLE dbo.LadderGame WITH CHECK ADD CONSTRAINT CK_LadderGame_Number CHECK (Number BETWEEN 1 AND 35);
COMMIT TRANSACTION;
