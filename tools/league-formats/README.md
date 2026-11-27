# League format development checks

Existing leagues and tournaments use format 0. Migration 007 adds the shared format column without changing event type. Migrations 008 and 009 add dedicated Casual and Ladder competition tables. Back up the target Development database before applying them in order.

Creation currently accepts only the Combined format. Do not enable the other values until their navigation, management, and player workflows are ready. The database-backed tests set formats only on disposable fixtures so they can exercise the new APIs.

Run the .NET checks using:

    dotnet run --project tools/league-formats/LeagueFormatChecks.csproj -c Release -p:BuildFrontend=false

After building the web project in Release and Angular in production mode, apply migrations 007 through 009 to the disposable fixture database and run:

    node tests/functional/scripts/facilities.cjs
    node tests/functional/scripts/casual-league.cjs
    node tests/functional/scripts/ladder-league.cjs

The SQL/API checks use the existing temporary fixture host. They must not be pointed at a shared Development or production database.
