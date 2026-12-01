SET XACT_ABORT ON;
SET NOCOUNT ON;
IF DB_NAME() NOT IN (N'LeagueScramblerDev', N'LeagueScramblerPickupTest')
 AND NOT (DB_NAME()=N'LeagueScrambler' AND @@TRANCOUNT>0 AND TRY_CONVERT(int,SESSION_CONTEXT(N'PickupProductionRelease'))=1)
 THROW 51000,'Use a Development catalog or the authorized Pickup release transaction.',1;
BEGIN TRANSACTION;
IF COL_LENGTH('dbo.PickupSeries','RegistrationEnabled') IS NULL
    ALTER TABLE dbo.PickupSeries ADD RegistrationEnabled bit NOT NULL CONSTRAINT DF_PickupSeries_RegistrationEnabled DEFAULT (1);
IF COL_LENGTH('dbo.PickupRegistration','SeriesRsvp') IS NULL
    ALTER TABLE dbo.PickupRegistration ADD SeriesRsvp bit NOT NULL CONSTRAINT DF_PickupRegistration_SeriesRsvp DEFAULT (0);
COMMIT TRANSACTION;
