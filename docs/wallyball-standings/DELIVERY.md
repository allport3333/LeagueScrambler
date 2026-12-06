# Overall Wallyball Standings

## Running the standings

After deployment with migrations 001 and 002, open **Administration → Overall Wallyball Standings → Calculate Initial Ratings**. If the existing unclassified events have been reviewed as Wallyball, the administrator can confirm that fact on the initial form. Explicit sport metadata takes precedence. The confirmation records the administrator’s account ID and covers only the existing event IDs. A new event needs its own valid classification.

The browser can close as soon as the request is accepted. The ASP.NET hosted worker calculates both models, publishes one complete snapshot and retains its evidence and histories. Subsequent material changes trigger updates automatically. **Recalculate Ratings** requests a full replay for recovery or administrative review. Ordinary players and league managers cannot use the endpoints.

The normal cadence is a ten-second server check and a five-second browser status poll. The status names the current operation and shows publication time, failure and retry state. The previous publication remains readable while an update runs. Both the leaderboard and an open player detail view switch to the newly published run.

The worker runs inside the application process. During host downtime, SQL Server retains the work. The worker resumes when the application starts. Continuous processing while the website has no visitors requires a running application host. Production host lifetime, throughput and permissions were not exercised in this local implementation.

## Implementation

| Area | Implementation and verification |
|---|---|
| Extraction | `RatingSources`, `DrawSources`, `RotatingSources` and `RatingEvidence` resolve actual saved sides, completed scores, permanent IDs, dated substitutes and exclusions. Combined leagues have independent sources. The coverage report distinguishes paired games from source rows that cannot establish a matchup. |
| Calculation | `SkillModels` implements a dynamic Gaussian skill estimate and an independent regularized career fit. `RatingPublication` creates player histories, reliability, pool ranks, evidence summaries and data issues. The model document defines the likelihood, margin normalization, correlated games, covariance and eligibility. |
| Publication | `RatingWorker`, registered once in `Startup`, holds a SQL application lock, consumes a durable SQL Server change-tracking checkpoint, records processing stages and verifies the source fingerprint again before atomically publishing. It retries failures with backoff. The worker also checks the local cutoff date and periodically verifies evidence even when the source revision has not advanced. |
| Administrator API | `WallyballStandingsController` serves status, initial calculation, recalculation, standings, details, games and source issues. All endpoints require global Admin. Mutating routes use the existing same-origin check. Queries and pagination are parameterized. |
| Angular | `StandingsComponent` serves `/overall-wallyball-standings` and the permanent player ID detail route. The existing Administration capability resolver governs navigation. Both model tabs show their own published ranks and histories. Game date and format filters narrow evidence. Sorting preserves the published rank. |
| Persistence | `001-rating-publication.sql` creates WsrSportReview, WsrPublication, WsrRun, WsrPlayer, WsrGame, WsrGamePlayer and WsrIssue. A publication references an immutable successful run. Player rows are keyed by run/model/player, game rows by run/source and game-participant rows by run/player/source. The scripts define indexes for rank and evidence lookup. |
| Refresh | `002-rating-source-revisions.sql` enables SQL Server Change Tracking on 25 relevant source tables, and adds the enablement flag, durable progress/checkpoint and retry state to WsrPublication and semantic input hash/revision to WsrRun. The source transaction itself registers changes, including direct imports. A batch with identical game evidence can reuse the fitted models for coverage changes. An unrelated profile edit does not create a rating run. |

Counts, issue reasons, eligibility ranges, real distributions, example updates and held-out calibration appear in [VALIDATION.md](VALIDATION.md). The model definitions, version and future integration boundary appear in [MODEL.md](MODEL.md).

## Development database verification

The Visual Studio Debug application was observed using **BeastAllport / LeagueScramblerDev** through local shared memory. The SQL scripts were run in dependency order and rerun to check idempotence. Two full copy-only backups with checksums were verified using SQL Server RESTORE VERIFYONLY before their respective schema changes.

| Script | Verified backup in SQL Server’s local backup directory |
|---|---|
| 001 | LeagueScramblerDev_WSR_4B30F221365B4ECC854D5D2C01F0B2C7.bak |
| 002 | LeagueScramblerDev_WSR_Revisions_4EB5CDE4-EC67-4DAD-8EA1-40230322EDC3.bak |

All 19 pre-existing source table row counts and aggregate row checksums matched after migration and calculation, including original scores, assignments, attendance, Top Players, Pickup game sets, historical archives and identity audit records. The delivered changes use the repository's versioned SQL-script convention. The production database, IIS and deployment configuration were outside the verification target.

## Verification evidence

- Angular production compilation and the .NET solution Release build succeeded. Angular reported existing budget/browser warnings. Angular Vitest passed 72 tests in 23 files.
- `tests/wallyball/ModelChecks.cs` and the console runner verify independent fits, expectation, margins, uncertainty, ordering, isolation, provisional and unrated treatment, and duplicate handling. The synthetic scale check fitted both models to 2,400 games and 240 people in 0.2 seconds on the Development machine. This measures model computation only.
- `tests/wallyball/PipelineChecks.cs` uses a separate fresh SQL database per run. It tests ambiguous and genuine zero scores, ordinary and split substitutions, scored Pickup, fixed teams with unknown lineups, Ladder sport confirmation, tournament voiding, malformed boards, and real SQL rollback. It also exercises concurrent workers, a source correction during computation, reads during publication, restart and retry.
- `tests/functional/scripts/wallyball-initial.cjs` tests the actual initial-calculation button on a fresh installation. Closing the initiating page leaves the job running. Returning shows both models and the manual recalculation action.
- `tests/functional/scripts/wallyball-standings.cjs` tests the Administration route, ordinary-player/manager denial, search, both models, detail, coverage and histories. A change through the actual King Queen scoring API updates the visible evidence and leaderboard in open browser pages. The fixture checks durable removal/restoration across host restart and unplayed profile creation.
- Regression runs included King Queen team configuration, 72 ranking-parity combinations, combined league and King Queen night wizards, scored Pickup lifecycle, Rotating Pairs corrections and Profile, Ladder, tournament results, historical archive validation, and the Scrambler V2 workspace/print regression with Top, Low, Bye and standings-based selection. The print regression used an explicit temporary baseline path. An initial harness attempt lacked its Playwright browser and a subsequent attempt used a mismatched baseline path. The corrected run passed.
- Chrome screenshots covered 390, 430, 768, 1024, 1366 × 768, 1440, 1920 × 1080 and 2560 widths in both light and navy themes. The desktop table stays centered. On phones the controls wrap and the rankings table scrolls horizontally within its container. The test verifies that the page itself has no horizontal overflow.
- Isolated browser accounts and WSR fixture score rows were removed after the test. Dedicated SQL fixture databases were removed. The verification hosts were stopped.

## Limits of the evidence

The Development publication used 588 King Queen games and 115 tournament games. The 588 King Queen games from combined leagues are already included in that total. The remaining formats have extraction and fixture coverage but yielded no eligible Development games. In particular, an official score or standing alone cannot identify actual participants. The owner’s sport confirmation does not establish who played, prove a final score, or turn a synthetic fixture into a competitive result.

On 304 later King Queen games both models had Brier score 0.253 and log loss 0.702. A constant 50% prediction scored 0.250 and 0.693. These data did not establish a predictive advantage. The lowest-probability bin was particularly poorly calibrated. Results were too sparse for a separate real-data assessment of other formats. The documented rank incorporates uncertainty, and the feature remains separate from all team-balancing and Top Player decisions.

Test-labelled competitions are held for provenance review. Unnumbered fixed-team side scores, aggregate archived standings, unlinked participants and standings adjustments cannot currently support individual rating credit. Stable lineups provide limited evidence to distinguish teammates. Team scores do not identify personal scoring contributions. The feature estimates competitive ability within observed competition pools.
