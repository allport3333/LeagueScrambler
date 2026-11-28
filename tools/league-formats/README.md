# League format development checks

Existing leagues and tournaments use format 0. Migration 007 adds the shared format column without changing event type. Migrations 008 and 009 add dedicated Casual and Ladder competition tables. Back up the target Development database before applying them in order.

Migration 010 adds the finalized Ladder score correction audit. Corrections update the game score and derived standings, while retaining the published movement and later court assignments. The League Setup correction panel is available to authorized administrators of Ladder leagues with finalized weeks.

League creation and League Setup offer Combined, Team Play Only, and King/Queen Only. Combined is the default. Format changes require event management access and are blocked once competition records exist. Ladder and Casual are displayed as in development. Their database-backed tests set those formats on disposable fixtures to exercise the APIs.

Run the .NET checks using:

    dotnet run --project tools/league-formats/LeagueFormatChecks.csproj -c Release -p:BuildFrontend=false

After building the web project in Release and Angular in production mode, apply any missing migrations through 010 to the disposable fixture database and run:

    node tests/functional/scripts/facilities.cjs
    node tests/functional/scripts/league-formats.cjs
    node tests/functional/scripts/casual-league.cjs
    node tests/functional/scripts/ladder-league.cjs

The SQL/API checks use the existing temporary fixture host. They must not be pointed at a shared Development or production database.
