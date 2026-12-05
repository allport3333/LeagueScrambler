SET XACT_ABORT ON;
BEGIN TRANSACTION;
IF OBJECT_ID(N'dbo.PickupSeriesPlayer', N'U') IS NULL
    THROW 51000, 'Apply the Pickup series migrations first.', 1;
IF COL_LENGTH(N'dbo.PickupSeriesPlayer', N'HiddenFromDefaultSignIn') IS NULL
    ALTER TABLE dbo.PickupSeriesPlayer ADD HiddenFromDefaultSignIn bit NOT NULL
        CONSTRAINT DF_PickupSeriesPlayer_HiddenFromDefaultSignIn DEFAULT (0);
COMMIT TRANSACTION;
SELECT DB_NAME() AS DatabaseName, 'Pickup series player visibility column verified' AS Result;
