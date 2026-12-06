# Computer B handoff

Computer B verified the Visual Studio Debug connection to `LeagueScramblerDev` and inspected `LeagueScrambler` on the same SQL Server. The two catalogs have different season revisions, roster associations, scoring records, and rating publications.

- Working branch `feature/computer-b-rotating-pairs-registration`. Use `git log -1 --format=%H -- docs/agentcoordination/computerB.md` for this handoff commit. No Computer B commit from this task has been pushed.
- Incorporated Computer A's `a3e54ed` and `937c4e6` from `origin/master`. Last reviewed Computer A coordination tip `4938aea`. The importer and audit reuse A's existing WSR extraction and rating services. No additional WSR adapter or schema migration is needed for this reconciliation.
- Owned files are the registration command in `tools/rotating-pairs-import/` and this handoff. Reviewed plans and identity reports stay outside Git. Production remains on its existing deployed application. No push, deployment, IIS setting change, or production data write was required.

## Reconciliation results

Production league 41, revision 39, already contains the 40 reliably verified positions from the 56-position registration. Fourteen positions have no reliably matched existing profile. Two existing associations need surname or identity confirmation. Keep those records under review. The two authorized shared identities already reuse one permanent Player ID each. The production preview found zero safe additions and zero missing memberships for the verified players.

Computer B Development league 521 advanced from revision 42 to 43. The transaction added 18 pair positions and 13 league memberships after a verified full database backup. A second run made no changes. The original revisions, unrelated memberships, player directory, league rows, team scores, and authoritative standings passed preservation checks. The write is recorded in the normal Rotating Pairs revision table and SQL change tracking.

## Production WSR audit

The adapter evaluated all 462 scored games over eleven dates. Twelve games on the completed December 2 league night qualified and were published. Each of the 16 verified participants had six eligible games. There were 420 imported games without individual attendance evidence, including 318 with missing canonical identities, and another 30 December 2 games lacked at least one saved player identity. The draft playoff has no scores. The two confirmed shared players were scheduled in separate time slots on December 2.

An in-memory replay using the publication's cutoff and configuration produced predictions for the same 12 games. Current Skill and All Time Career ratings and ranks matched the published results for all reviewed roster players. Computer B Development had zero eligible games before and after the identity update. Development has ten recorded nights without verified individual attendance or confirmed sport classification. A source-data decision is required before more games qualify. The existing attendance workflow can capture evidence without deriving attendance from registrations.

## Commands and verification

`tools/rotating-pairs-import/ScoreSheetReview.csproj` accepts `--registration-preview <development|production> <reviewed-plan>`, `--registration-apply <scope> <reviewed-plan> <revision> <verified-backup>`, and `--registration-coverage <scope> <report>`. A plan identifies its catalog, league ID and all 56 positions, including prior and reviewed IDs, verified names, status and identity evidence. The plan lists the exact pair IDs approved for each shared registration. A later production write requires a reviewed change, explicit authorization and the verified backups required by `AGENTS.md`.

The .NET Release and Angular production builds, 72 Angular tests, league-format checks, WSR models and SQL pipeline, and WSR Chrome regression passed. The general Rotating Pairs browser fixture passed its membership checks and stopped at the season-specific rules field, which reloaded blank. The application code for that fixture matches `origin/master`. The importer preview, Development apply, idempotent repeat, and readback were verified against the actual catalogs. No database migration was introduced.
