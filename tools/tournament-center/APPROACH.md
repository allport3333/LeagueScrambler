# Tournament Center

LeagueType remains the event container. PlayersLeague assigns event membership, LeagueDivision defines divisions, and UserLeague scopes Manager access. Event creation reuses the existing transaction and settings. The Development classification script verifies the specific fixture IDs and names.

PlayerSignIn stores attendance by event, local date, and player. Open and manual modes use checked-in members. Skipped mode uses the roster. An absent player has no round assignment. A bye is an eligible participant assigned to rest and receives no score.

## Development migration order

1. Apply `Apply-EventTypes.sql`.
2. Apply `Apply-TournamentCheckIn.sql`.
3. Apply `Apply-TournamentRoundSettings.sql`.
4. Apply `Apply-TournamentRounds.sql`.
5. Apply `Apply-TournamentWorkflow.sql`.
6. Apply `Apply-TournamentRoundManagement.sql`.
7. Run `Classify-DevelopmentEvents.sql` only in LeagueScramblerDev when the guarded example classifications are needed.

The settings column is nullable for existing configurations. The center supplies initial values until the organizer saves. TournamentRound uniquely maps an event and round number to a saved scramble and records the generation settings and eligibility snapshot. KingQueenTeam and KingQueenPlayer hold teams and assignments, ByeRounds and ByePlayer hold rests, and KingQueenRoundScores stores games within matchups. No existing data is migrated into guided rounds.

## Round management

After initial generation, additions preview and append only new rounds. The newest retained round supplies batch defaults. Active round counts exclude deleted and voided rounds. Middle deletions leave a gap so published or scored rounds keep their labels. Additions start after the highest retained label, within the existing 30-round numbering limit. The last scramble identity is retained to keep deleted scramble references from resolving to new assignments.

Directors can mark registered players unavailable for future generation, or confirm that change together with replacement of unplayed rounds. Availability does not change attendance or registration. Administrators can void a scored round. Its assignments, scores, actor ID, and UTC timestamp remain available for review while its scores are excluded from standings and its assignments are excluded from active printing.

## Use and safeguards

Open Tournament Center after creation. Manage Participants uses the existing player search, registration, and membership services inside the wizard. The setup step is saved on TournamentConfiguration. Once rounds exist, the center opens the operational dashboard directly. Set the check-in mode, save team and round settings, and generate a preview. Saving makes the rounds visible to linked participants. Refreshing loads the persisted rounds and points to the next incomplete score entry. Standings are available before, during, and after score entry through the existing King & Queen calculation.

Generation runs Scrambler V2 in the browser with a bounded search and ranks candidate schedules by historical violations, bye spread, and repeat cost. Gender balancing and Top/Low placement are independent. Strict fallback is opt-in and the engine only uses it when it proves strict assignment impossible for that round. An explicit even active-team limit is required for automatic rests. Previously saved and preserved rounds inform the replacement preview.

The server checks roster identity, eligibility, capacity, manual byes, team sizes, retained Top Player separation, and strict pair exclusions on save. It uses a transaction and event-scoped lock for round settings, assignments, and scores. Existing score records prevent regeneration. A round with no saved score can be replaced after the organizer reviews the preview, including if matchups have already been printed. Reprint and redistribute those matchups after replacement.

Printing shares the existing Scrambler print document and offers a printable preview by round or selection. Rounds use the existing adjacent team pairing and established King & Queen point and win semantics. Completion is derived from the saved score rows. There is no separately editable completion state.

## Focused checks

Build Angular in production mode and run the Angular unit tests. From the repository root, with the project Node toolchain and Edge available, run `dotnet run --project tools/tournament-center/EventTypeCheck -c Release`. The test proves database identity, creates scoped fixture events, runs the same team engine used in the app, checks the 24-player roster and 20-player attendance flow, saves five rounds, exercises score protection and regeneration, verifies restart/resume, and finishes all scores. It also saves a random tournament with both manual and capacity-based byes. The fixture rows are removed by event identity in cleanup.

For fixture-based visual verification, copy the Angular production browser bundle under this worktree's ignored `tests/functional/artifacts` directory. Set `LEAGUE_TEST_DIST` to the copied browser directory and `LEAGUE_TEST_OUT` to the screenshot destination. Run `node tests/functional/scripts/tournament-center.cjs` to check the three themes, modal print preview, and responsive organizer and participant pages without a database mutation.

For the Profile Tournament Results route, run the read-only Development check and the scoped fixture check. Both can export API responses for the Chrome check. The Chrome check opens Advanced 3s through the real Profile route and uses the exported responses for protected historical and synthetic fixtures.

```powershell
$env:LEAGUE_TOURNAMENT_RESULTS_FIXTURES = Join-Path $env:TEMP 'league-tournament-results'
dotnet run --project tools/tournament-center/EventTypeCheck -c Release -- --historical-results
dotnet run --project tools/tournament-center/EventTypeCheck -c Release -- --results-fixtures
node tests/functional/scripts/tournament-results.cjs
```

Start the app with the production browser bundle serving on `https://localhost:5001` before the Chrome check. The fixture check removes its synthetic players, events, teams and scores after it runs.

The legacy Scrambler submitted teams in screen order and inserted each team separately to obtain its identity. The save path then finalized those rows in ascending ID order. See commit `793577a` for the original client and server paths. Saved scores reference the team ID and game number. Score edits update those values on the existing team, and byes use separate player records.

The results adapter uses the same order for legacy rotating-team draws with consistent saved identities. Draft and empty teams retain their slots, and missing assignments affect only their own pair. An odd draw retains its complete pairs and checks the remaining team against the saved bye players. An identity allocated to a different draw does not consume a slot. An unexplained gap leaves subsequent pair numbers uncertain, so the adapter retains those later teams separately. Guided rounds and fixed-team fixtures retain their current sources.

The search compares complete schedules within a budget and can report inconclusive results. It makes no guarantee of a globally minimum repeat count.

New tournaments record the creating user as owner. Administrators can manage any tournament. Owners with the Manager role can manage their own tournaments. The migration leaves legacy ownership unset for administrator review. Ordinary league management continues to use UserLeague assignments.
