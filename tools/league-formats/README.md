# League format development checks

Existing leagues and tournaments use format 0. Migration 007 adds the shared format column without changing event type. Migrations 008 and 009 add dedicated Casual and Ladder competition tables. Back up the target Development database before applying them in order.

Migration 010 adds the finalized Ladder score correction audit. Corrections update the game score and derived standings, while retaining the published movement and later court assignments. The League Setup correction panel is available to authorized administrators of Ladder leagues with finalized weeks.

League creation and League Setup offer Combined, Team Play Only, King/Queen Only, and Individual Ladder. Combined is the default. Format changes require event management access and are blocked once competition records exist. Casual is displayed as in development.

Ladder Season Rules are saved in the existing league settings table. The first prepared week snapshots them for the season. Open Ladder Management to prepare weeks, assign six registered players per court, assign full-night substitutes, generate ten games per court, record scores, review movement, and publish the next week. The setup supports symmetric exchanges, reasoned changes to movement, manual tiebreaks, attendance requirements, deductions, and optional exclusion of substitute points from season totals.

From Ladder Management, open the guided workspace at `/ladder/:leagueId/wizard`. The setup flow prepares a dated week before saving its courts. The weekly flow derives completed stages from saved assignments, games, scores, finalization, and the next week's roster. The URL records the selected week and step. Reopening from management recommends the next unfinished stage. Movement previews remain drafts until finalization.

Run the .NET checks using:

    dotnet run --project tools/league-formats/LeagueFormatChecks.csproj -c Release -p:BuildFrontend=false

After building the web project in Release and Angular in production mode, apply any missing migrations through 010 to the disposable fixture database and run:

    node tests/functional/scripts/facilities.cjs
    node tests/functional/scripts/league-formats.cjs
    node tests/functional/scripts/casual-league.cjs
    node tests/functional/scripts/ladder-league.cjs
    node tests/functional/scripts/ladder-browser.cjs
    node tests/functional/scripts/ladder-wizard.cjs

The SQL/API checks use the existing temporary fixture host. They must not be pointed at a shared Development or production database.
