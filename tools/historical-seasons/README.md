# Historical season archive

Open **Past Leagues** from King & Queen or League Dashboard standings, select the imported season, or visit
`/historical-seasons/wall-warriors-fall-2026`. The archive is read-only in the app.
Verified player links open historical weekly results in Past Leagues. Current player statistics keep their existing league context. The standings exports use the shared PNG renderer.

## Development import

Run these from the repository root on the Windows development machine:

```powershell
node --test tools/historical-seasons/validate.test.cjs
node tools/historical-seasons/import.cjs
node tools/historical-seasons/import.cjs --apply
```

The first import command previews validation, profile matching and record counts.
An optional positional JSON path selects another season. Use the checked-in
Fall 2026 source as the format example. For other seasons, include an
`identityLeagueNames` array of corroborating existing league names when available.
Without roster evidence, names stay unlinked. Apply uses Windows authentication
against local `LeagueScramblerDev`, verifies a full copy-only backup, and runs
migration 015 and the archive insert in one transaction. The command compares
live-table counts and checksums before and after import. Repeating the same
source is a no-op. Changed data for an existing archive slug is rejected.

Each archive row stores one immutable source snapshot identified by
its SHA-256 provenance hash. Ranks, scores, historical display names, schedule
and profile-link decisions are stored together. No operational league, player,
game, schedule, attendance or scramble rows are created by the import.

The Fall 2026 source is attributed to that season by the organizer and the named
schedule. The individual standings do not independently contain a year.
The other original King ranks are reconstructed from the three supplied rank
changes and the original relative ordering. The team report lists 215 wins and
205 losses in aggregate. The archive preserves the official standings as supplied
without reconciling them to unsupplied game results.

## Reviewed Fall 2026 identity links
The development-only resolution command previews reviewed aliases and existing profile IDs.
Apply verifies a new backup, adds the audit table with migration 016, and
records each link or minimal profile creation in the same transaction.

```powershell
node tools/historical-seasons/resolve-fall-2026.cjs
node tools/historical-seasons/resolve-fall-2026.cjs --apply
```

A repeat run reports that the profiles are already linked. Neither current
profile names nor archived display names are changed.

After starting an app build that includes the archive routes, run:

```powershell
node tests/functional/scripts/historical-seasons.cjs
```

The browser script defaults to `https://localhost:5001`. Set
`LEAGUE_ARCHIVE_TEST_ORIGIN` for a temporary localhost verification instance.

Personal Past Leagues uses the signed-in account's linked player IDs and saved participation. Public archive discovery remains at /historical-seasons. Historical payloads without a visibility field keep their legacy public behavior. An explicit visibility of private restricts season and player-result access to linked participants, admins, and managers of the sourceLeagueId. Organizers use Historical Season Administration for managed archives. A private archive without a sourceLeagueId has no manager scope beyond global administration.
