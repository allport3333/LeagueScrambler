-- Supply a reviewed organizer account ID with sqlcmd -v SaturdayOrganizerId=...
-- The production release requires a verified full backup and its explicit transaction context.
SET NOCOUNT ON;
SET XACT_ABORT ON;
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
SET ANSI_WARNINGS ON;
SET ANSI_PADDING ON;
SET ANSI_NULL_DFLT_ON ON;
SET ARITHABORT ON;
SET CONCAT_NULL_YIELDS_NULL ON;
SET NUMERIC_ROUNDABORT OFF;
IF DB_NAME() <> N'LeagueScramblerDev' AND NOT (DB_NAME()=N'LeagueScrambler' AND
    CONVERT(nvarchar(128),SERVERPROPERTY('MachineName'))=N'DESKTOP-UN67OEK' AND
    TRY_CONVERT(int,SESSION_CONTEXT(N'PickupProductionRelease'))=1 AND @@TRANCOUNT>0)
    THROW 51000,'Use the reviewed Development or production release context.',1;

DECLARE @organizer int = TRY_CONVERT(int,N'$(SaturdayOrganizerId)');
IF @organizer IS NULL THROW 51001,'Provide the reviewed organizer account identifier.',1;
BEGIN TRANSACTION;
DECLARE @legacy int;
SELECT @legacy=ID FROM dbo.LeagueType WITH (UPDLOCK,HOLDLOCK)
WHERE LeagueName=N'Saturday Pickup' AND EventTypeId=1;
IF @@ROWCOUNT<>1 OR @legacy IS NULL THROW 51002,'The original Saturday Pickup is ambiguous or unavailable.',1;

IF NOT EXISTS (SELECT 1 FROM dbo.[User] WHERE UserId=@organizer AND (UserRoleId=1 OR
    (UserRoleId=2 AND EXISTS(SELECT 1 FROM dbo.UserLeague WHERE UserId=@organizer AND LeagueTypeId=@legacy))))
    THROW 51003,'The organizer must be an authorized administrator or assigned organizer.',1;
IF ISNULL((SELECT TOP(1) ActivityType FROM dbo.HistoricalActivityClassification
    WHERE LeagueId=@legacy AND OriginalType=1 ORDER BY Id DESC),0)<>3
    THROW 51004,'Saturday Pickup must first have a reviewed Pickup classification.',1;
IF EXISTS (SELECT 1 FROM dbo.LeagueTeam WHERE LeagueID=@legacy)
    OR EXISTS (SELECT 1 FROM dbo.LeagueSchedule WHERE LeagueId=@legacy)
    OR EXISTS (SELECT 1 FROM dbo.TournamentConfiguration WHERE LeagueId=@legacy)
    OR NOT EXISTS (SELECT 1 FROM dbo.KingQueenTeam WHERE LeagueID=@legacy AND ScrambleWithScoresToBeSaved=1)
    THROW 51005,'Saturday Pickup history no longer matches the reviewed source.',1;
DECLARE @series uniqueidentifier;
SELECT @series=Id FROM dbo.PickupSeries WITH (UPDLOCK,HOLDLOCK) WHERE LegacyLeagueId=@legacy;
IF @series IS NULL
BEGIN
    SET @series=NEWID();
    INSERT dbo.PickupSeries (Id,OrganizerId,LegacyLeagueId,Name,Sport,TimeZone,Weekday,DurationMinutes,Status,DefaultsJson,Version)
    VALUES (@series,@organizer,@legacy,N'Saturday Pickup',N'Wallyball',N'America/Detroit',6,120,N'Active',
        N'{"ConfigurationMode":"size","TeamCount":2,"MaxTeamSize":4,"Balanced":true,"History":"none","Games":1}',1);
    INSERT dbo.PickupSeriesPlayer(SeriesId,PlayerId)
    SELECT @series,source.PlayerId FROM (
        SELECT p.PlayerId FROM dbo.KingQueenPlayer p JOIN dbo.KingQueenTeam team ON team.Id=p.KingQueenTeamId
        WHERE team.LeagueID=@legacy AND team.ScrambleWithScoresToBeSaved=1
        UNION SELECT PlayerId FROM dbo.PlayerSignIn WHERE LeagueId=@legacy
    ) source JOIN dbo.Player player ON player.Id=source.PlayerId;
    INSERT dbo.PickupSeriesManager(SeriesId,AccountId)
    SELECT DISTINCT @series,link.UserId FROM dbo.UserLeague link JOIN dbo.[User] account ON account.UserId=link.UserId
    WHERE link.LeagueTypeId=@legacy AND link.UserId<>@organizer AND account.UserRoleId IN (1,2);
END;
COMMIT;
SELECT Id,LegacyLeagueId,Name,Weekday,Status,
    (SELECT COUNT(*) FROM dbo.PickupSeriesPlayer p WHERE p.SeriesId=Id) AS RosterSize
FROM dbo.PickupSeries WHERE Id=@series;
