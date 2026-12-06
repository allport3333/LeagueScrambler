# Computer B handoff

Computer B verified the Visual Studio Debug connection to `LeagueScramblerDev` and inspected `LeagueScrambler` on the same SQL Server. The two catalogs have different season revisions, roster associations, scoring records, and rating publications.

- Working and authorized collaboration branch `feature/computer-b-rotating-pairs-registration`. The remote contains the reconciliation commit `4d4f06c` and the missing-profile import commit `e086c5b`. Use `git log -1 --format=%H -- docs/agentcoordination/computerB.md` to identify the handoff checkpoint. Computer B publishes new commits to this branch, verifies the remote hash, and fetches Computer A's branch after each commit.
- Incorporated Computer A's `a3e54ed` and `937c4e6` from `origin/master`. Last reviewed Computer A coordination tip `4938aea`. The importer and audit reuse A's existing WSR extraction and rating services. No additional WSR adapter or schema migration is needed for this reconciliation.
- Owned files are the registration command in `tools/rotating-pairs-import/` and this handoff. Reviewed plans and identity reports stay outside Git. The data-only update used the deployed application schema. No migration is required. The owner authorized a separate production release of this checkpoint.

## Reconciliation results

Production league 41, revision 39, already contained 40 verified positions. Following explicit owner authorization to create missing profiles, revision 40 added 14 permanent profiles, pair positions, and league memberships using workbook spellings and unspecified profile gender. No login accounts were created. Two existing associations still need surname or identity confirmation. The two authorized shared identities retain one permanent Player ID each. The existing Player, account, league, roster and score records passed preservation checks. Both the full database backup and deployed IIS app backup were verified before the write.

Computer B Development league 521 advanced from revision 42 to 43 for 18 existing-profile links and 13 league memberships, then to revision 44 to verify the 14 newly created profiles before the production update. Repeated runs on both catalogs made no changes. The original revisions, unrelated memberships, existing Player rows, league rows, team scores, and authoritative standings passed preservation checks. The write is recorded in the normal Rotating Pairs revision table and SQL change tracking.

## Production WSR audit

The adapter evaluated all 462 scored games over eleven dates. The same 12 December 2 games qualified before and after creating the profiles. Each of their 16 verified participants had six eligible games. The 420 imported games lack individual attendance evidence, and 30 December 2 games lack at least one identity in the saved game lineup. The draft playoff has no scores. The two confirmed shared players were scheduled in separate time slots on December 2.

An in-memory replay using the publication's cutoff and configuration produced predictions for the same 12 games. Current Skill and All Time Career ratings and ranks matched the published results for all reviewed roster players. Computer B Development had zero eligible games before and after the identity update. Development has ten recorded nights without verified individual attendance or confirmed sport classification. A source-data decision is required before more games qualify. The existing attendance workflow can capture evidence without deriving attendance from registrations.

## Commands and verification

`tools/rotating-pairs-import/ScoreSheetReview.csproj` accepts `--registration-preview <development|production> <reviewed-plan>`, `--registration-apply <scope> <reviewed-plan> <revision> <verified-backup>`, and `--registration-coverage <scope> <report>`. A plan identifies its catalog, league ID and all 56 positions, including prior and reviewed IDs, verified names, status and identity evidence. The plan lists the exact pair IDs approved for each shared registration. Use `Create` only for an explicitly authorized, reviewed vacant position with no existing canonical profile. Creation checks the application name matcher and commits the profile, membership and audited season revision together. A later production write requires a reviewed change, explicit authorization and the verified backups required by `AGENTS.md`.

The .NET Release and Angular production builds, 72 Angular tests, league-format checks, WSR models and SQL pipeline, and WSR Chrome regression passed. The general Rotating Pairs browser fixture passed its membership checks and stopped at the season-specific rules field, which reloaded blank. The application code for that fixture matches `origin/master`. The importer preview, Development apply, idempotent repeat, and readback were verified against the actual catalogs. No database migration was introduced.

## Scored attendance review follow-up

Production WSR run 4 had processed the current source revision. It published 12 Rotating Pairs games from December 2. The 420 imported games now have canonical roster identities but lack saved individual attendance. Another 30 December 2 games came from five scored courts with blank player IDs in their saved assignments. League 41 has no dated sign-in or substitution records to resolve those gaps automatically.

The scorecard now shows the reviewed roster profile for an originally blank position while the attendance dropdown starts at Unknown. An organizer who confirms attendance can identify that position in the existing score correction workflow. The audited season revision records an explicit court-level identity. Clearing attendance removes that link. Original assignments and scores remain intact, and WSR continues to exclude unknown players and unidentified replacements. The change requires a separate production release and actual lineup evidence before any of the 450 excluded games can qualify.

The .NET Release and Angular production builds, 72 Angular tests, league-format checks, WSR SQL pipeline, and isolated Chrome tests passed. Chrome verified the scorecard at seven widths and tested attendance save, refresh, and clearing. The pipeline covers automatic publication after attendance confirmation and removal when confirmation is cleared. No schema migration or production write was made for this follow-up.

## Final roster identity confirmations

The organizer confirmed the two remaining surname differences. Production league 41 revision 40 already links both positions to the correct existing profiles. All 56 registration positions are now verified across the 28 pairs. The existing profile display names still use their earlier surnames. The approved mapping stays outside Git.

Computer B Development league 521 revision 45 added the two links. It reused one profile and created one profile after independently confirming that neither name variation existed in Development. The full Development database backup was verified. A repeat import made no changes, and the original scores, records, and unrelated memberships matched their baseline. Production identity associations, game attendance, and the 12 published Fall 2026 WSR games remained unchanged.

## WSR recalculation capacity incident

Production WSR runs 5 and 6 failed on a manual recalculation. SQL Server error 1105 showed that `dbo.WsrPlayer` could not allocate a page. The primary data file had reached its configured 30 MiB maximum with zero free allocated space. The volume had over 169 GiB free. Published run 4 remained available. Computer B tested growing a synthetic file from 30 to 64 MiB with 32 MiB fixed growth and a 512 MiB maximum, while keeping the log settings intact. Approval to adjust the production file and rerun WSR is pending. No production files, records, or IIS settings were changed.

The worker also dropped a failed manual request when the underlying evidence was unchanged. The recovery checkpoint now preserves the pending request through backoff and retries it even when the source fingerprint matches the current publication. The .NET Release build and isolated WSR SQL pipeline passed, including failure with unchanged source evidence, retention of the prior publication, and successful retry. No migration is needed. Computer A's chart checkpoint `6a6a07e` was reviewed and does not overlap this worker change.

The organizer confirmed all eight registration positions on one December 2 court. Seven players played all six games and one position was vacant with no substitute. That attestation is staged outside Git and has not been saved in production.

### Production recovery completed

The owner approved the production capacity change, confirmed attendance, and rating rerun. Computer B made and verified a copy-only full database backup with checksums and a backup of the deployed IIS application. The primary data file grew to 64 MiB, with 32 MiB fixed growth up to a 512 MiB maximum. The log file settings were preserved.

Production league 41 revision 41 records the approved December 2 Court 1 attendance, including a vacant position. The scoped attendance command fills only blank seat identities backed by the reviewed roster and actual lineup. It used the existing scoring service and appended one audited revision. The preview and a repeated apply verified idempotency. Scores, standings, schedule positions, memberships, and prior revisions were preserved. The confirmed CSV and backups remain outside Git.

The existing WSR worker published run 7 automatically after the audited revision. The season increased from 12 to 18 eligible games. All six Court 1 games appear in the new publication with seven verified participants per game. The absent player's ID is absent from all six, and the prior publication matched its checksums. The currently deployed IIS build completed this recovery without an application release or schema migration.

## Combined release checkpoint

Computer B reviewed and incorporated Computer A's published chart update at `6a6a07e`. The combined release also carries the scored-seat attendance review, the failed-recalculation retry fix, and the audited attendance command. The merge consolidated the two coordination sections in `AGENTS.md` while preserving both authorized collaboration branches and the post-commit peer checks. These changes require no schema migration or additional production attendance records.

The pre-release production baseline is league 41 revision 41, with 462 scored games and 18 included in WSR publication 7. The release verification compares the same saved source records, season results, and memberships after IIS restarts.

## Rated games and recorded pair results

Production master and IIS were verified at `d071f57`. Computer B reviewed Computer A's published tip `6a6a07e` before the WSR display follow-up. For the reported pair, production holds 66 scored games across 11 dates. WSR publication 7 contains six games for each registered member on December 2. The publication records unknown participation for the other 60 scores, which remain available in the pair's season history.

The WSR standings and player detail now label their counts as rated games. The detail links to the matching Player Profile, which provides separate access to the pair's recorded results. The Angular change and the browser regression leave the rating adapter, publication, scores, and attendance records intact. There is no migration. The follow-up is scoped to the Computer B collaboration branch.

Angular production compilation, .NET Release, all 77 Angular tests, and the isolated WSR Chrome regression passed. The browser regression verifies the label, player link, and Back navigation. A read-only replay through the deployed scoring service reproduced all 66 games and both personal attendance counts.

## Historical Rotating Pairs participation policy

Computer B reviewed Computer A's published tip `6a6a07e`. The implementation extends the existing WSR adapter and its publication JSON. There is no schema migration. The source policy version is WSR sources 2 and the rating model stays WSR 1.2. The version change causes the existing worker to refit both models. The scorecard, scheduling, and official standings services retain their original attendance and scoring behavior.

Production league 41, revision 41, still runs the previous policy. The read-only replay against publication 9 reproduced all 462 scored games, including the 18 already rated. The proposed source supplies 444 games through registration inference, 12 through recorded lineups, and six through verified attendance. It reaches 54 distinct players and preserves the one confirmed vacant position on all six applicable games. Source, schedule, score, and membership checksums matched the production release checkpoints. Raw identities and replay data stay outside Git.

Computer B Development league 521 is revision 45. Its 420 completed games resolve participation in the read-only inspection. This review league has no confirmed Wallyball classification or enabled publication on Computer B, so its WSR eligibility remains zero there. The isolated SQL pipeline verifies model updates for eligible games, attendance corrections, substitutions, overlaps, and automatic publication after a source version change.

The .NET Release build, Angular production build, all 77 Angular tests, WSR model and SQL tests, league-format regression checks, and isolated Chrome regression passed. Chrome verified the source policy, coverage totals at seven widths, and the recorded inference label on six individual rating events. Production deployment and publication require release authorization.
