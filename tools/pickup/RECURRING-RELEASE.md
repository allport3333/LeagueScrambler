# Recurring Pickup release

Recurring series reuse the existing Pickup session, registration, and game-set tables. Apply migration `019-PickupSeries.sql` before starting the new application. It adds the series, roster, manager and score revision tables, plus dated occurrence and duplicate-request keys. A dated occurrence snapshots the series defaults, timezone and optional start time. A session without a start time uses the local day boundaries internally and displays the date.

Apply `020-PickupSeriesRegistration.sql` after 019. Existing series default to open self-registration and existing session registrations default to no weekly signup. The migration preserves the saved playing flags, teams and scores. There is no second registration table. Weekly signup opens on a dated occurrence after an organizer creates it.

## Reviewed Saturday Pickup conversion

- Verify that the existing historical Saturday Pickup classification is Pickup and confirm the organizer's account in the target database. The conversion checks the original event by exact name and format, checks for saved draws and incompatible league records, and preserves its original identifier.
- Use the established verified SQL and IIS backups. Include migration 019 and `Convert-SaturdayPickupSeries.sql` in the release's `migrations` folder.
- For an explicitly authorized production deployment, run the established release script with `-SaturdayPickupOrganizerId <verified-account-id>`. It runs the conversion in the production migration transaction. Repeating the conversion returns the existing series and preserves edited roster and settings. Omitting the organizer argument deploys the schema and code without creating the converted series.
- Development accepts `sqlcmd -i tools/pickup/Convert-SaturdayPickupSeries.sql -v SaturdayOrganizerId=<verified-account-id>` after applying migration 019 and verifying the database backup.
- Compare original draw, team, attendance and score record counts and checksums before and after conversion. Verify the archived dates and a new occurrence independently. Sunday Night Pickup remains a separate historical event.
- The reviewed default is Saturday in America/Detroit. Facility and start time remain unset. The source participant pool becomes the editable recurring roster. Every new occurrence begins with zero checked-in players.
- During a rollback before live use, keep the additive schema. After users start recurring occurrences, review compatibility before replacing the application with a build that predates optional facility locations or series support.
