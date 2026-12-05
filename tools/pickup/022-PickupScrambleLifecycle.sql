SET XACT_ABORT ON;
BEGIN TRANSACTION;

IF OBJECT_ID(N'dbo.PickupGameSet', N'U') IS NULL OR OBJECT_ID(N'dbo.PickupRegistration', N'U') IS NULL
    THROW 51000, 'Apply the Pickup foundation, workspace, and series migrations first.', 1;

IF COL_LENGTH(N'dbo.PickupGameSet', N'IsActive') IS NULL
    ALTER TABLE dbo.PickupGameSet ADD IsActive bit NOT NULL CONSTRAINT DF_PickupGameSet_IsActive DEFAULT (1);
IF COL_LENGTH(N'dbo.PickupGameSet', N'RemovedUtc') IS NULL
    ALTER TABLE dbo.PickupGameSet ADD RemovedUtc datetimeoffset NULL;
IF COL_LENGTH(N'dbo.PickupGameSet', N'RemovedBy') IS NULL
    ALTER TABLE dbo.PickupGameSet ADD RemovedBy int NULL;
IF COL_LENGTH(N'dbo.PickupRegistration', N'AttendanceTouched') IS NULL
    ALTER TABLE dbo.PickupRegistration ADD AttendanceTouched bit NOT NULL CONSTRAINT DF_PickupRegistration_AttendanceTouched DEFAULT (0);

COMMIT TRANSACTION;
SELECT DB_NAME() AS DatabaseName, 'Pickup scramble lifecycle columns verified' AS Result;
