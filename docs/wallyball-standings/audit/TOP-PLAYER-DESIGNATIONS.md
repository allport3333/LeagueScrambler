# King Queen balancing and individual WSR

Computer A, December 6, 2026. The audit used Development publication 19, WSR 1.2, and all 1,095 published King Queen games across 31 playing dates. The Fall 2026 archive was inspected separately. Production data was outside this audit.

## Wall Warriors Fall 2026

The organizer identifies Chris Allport as Top and Thomas Oery as a B player. Development preserves that season in `HistoricalSeason` under `wall-warriors-fall-2026`. Its 39 King and 17 Queen rows contain ten weekly scores each. The archive links Chris to permanent profile 1 and “Tom Oery” to Thomas’s profile 6268. Chris finished seventh with an official 747 and Tom tenth with 736. The weekly figures include adjustments and zeros. The schedule contains fixed-team fixtures. Neither contains the K/Q membership rows, opposing sides or round scores.

There are **zero verifiable individual King Queen games for this archive** and zero per-game Top or ordinary designations for either player. Games actually played, teammates, opposition, game win percentage, margin, expectation and rating changes for this season are unknown. No weekly zero supplies evidence of a loss. The separate WW Test League, ID 133, has synthetic fixtures using some of the same identities. Its December 3 draw cannot establish a Fall 2026 appearance. [Development seeder provenance](../../../tools/ww-test-league/README.md)

## How far the first-seat rule goes

Commit `60a1c87` confirms the organizer's recollection. Balanced construction called `fillTopPlayers` before filling Low, male and female slots. Random construction used the ordinary random pool. After successful allocation, `reorderMatchups` sorted each team's players by gender. The save controller enumerated the resulting request list, added association rows and saved them as a batch. Development's `KingQueenPlayer.Id` is an identity column. Sorting by it recovers the order of the surviving association IDs. It cannot reverse the earlier presentation sort. In particular, an ordinary male can precede a female Top. A team that received no Top still has a first seat. Modern V2 also orders players for presentation, can demote overflow candidates and explicitly returns the retained IDs.

The legacy save API permits moving an existing association to another team while retaining its ID. Manual score entry can create teams and associations independently of the generator. Drafts, inactive draws, replacement lineups and missing team shells are separate sources of uncertainty. A player’s first association is useful corroboration only in the context of its draw. [Historical generator](https://github.com/allport3333/LeagueScrambler/blob/60a1c87/Allport%27s%20League%20Scrambler/ClientApp/src/app/scrambler/scrambler.component.ts) · [Current V2](../../../Allport's%20League%20Scrambler/ClientApp/src/app/scrambler/scramble-engine.ts)

| Development league | Saved draws with members | Teams | First seats in current Top list | Later seats in current Top list | Evidence about selection |
|---|---:|---:|---:|---:|---|
| WW Winter 2025 | 10 | 142 | 138 | 29 | 19 stored ranks. Chris is fourth. Six draws have every first seat on today's list. |
| WW Fall 2025 | 11 | 160 | 157 | 30 | 20 stored ranks. Chris is sixth. Eight draws have every first seat on today's list. |
| WW Winter 2026 | 15 | 216 | 0 | 0 | No current list. November 30 has a balanced nightly configuration whose version has changed. December 1 has a stored-source menu choice and no linked saved draw. |

These are counts of saved teams with surviving members, including unscored teams. In the first two seasons, Thomas has no current Top-list entry. The repeated agreement strongly supports a practice of seeding listed players. The database has no effective dates or revision history for those lists, and the score records do not say which selector the organizer used. Neither a season-long fixed list nor standings-based selection on particular scored dates can be certified from this evidence.

Four legacy nightly links exist in Development. One still matches the exact workflow version issued when the scramble was saved. WW Test League draw 61 on December 3 has an applied standings source, balanced mode, and the same 16 selected IDs in player flags, the Top list and the first seats of all 16 teams. It has 57 assigned players and zero score rows. The other three links point to older workflow versions. Updating the night overwrites its configuration.

## Verified performances in seasons that do have games

Each expectation uses every participant's pre-date universal Current Skill estimate, including the neutral prior for a debut. Players on the focal player's side are excluded from the opponent average, and the focal player is excluded from the teammate average. Each game has equal weight in these descriptive means. Every pregame probability was independently reproduced from the prior snapshots and compared with the published prediction to within 1e-9.

| Season | Player | Games (W–L) | Teammate WSR | Opponent WSR | Expected wins % | Actual wins % | Average margin | Net change on played dates | Games seated first |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Winter 2025 | Chris | 50 (34–16) | 1529.8 | 1502.3 | 56.7 | 68.0 | +2.42 | +132.23 | 50 |
| Winter 2025 | Thomas | 45 (36–9) | 1474.5 | 1501.1 | 53.7 | 80.0 | +5.64 | +315.94 | 0 |
| Fall 2025 | Chris | 50 (30–20) | 1456.8 | 1499.3 | 54.6 | 60.0 | +2.26 | +113.48 | 50 |
| Winter 2026 | Chris | 54 (26–28) | 1466.6 | 1554.2 | 52.0 | 48.1 | +0.70 | −10.71 | 29 |
| Winter 2026 | Thomas | 35 (17–18) | 1582.3 | 1541.8 | 60.5 | 48.6 | +1.34 | −150.28 | 0 |

There are no published Fall 2025 games for Thomas. The first-seat counts measure association position. They cannot certify any of these games as Top or ordinary. The last rating column sums each distinct date's change once. WSR fits an entire playing date together and can respond to evidence elsewhere in the connected player group. It supplies no unique individual-game point attribution.

On the nine shared Winter 2025 dates, Chris's teammates averaged 1545.2 and Thomas's 1474.5. Thomas exceeded his expected win rate by 26.3 percentage points over his games that season. On the seven shared Winter 2026 dates, the averages were 1458.0 and 1582.3. The stronger teammates in Thomas's Winter 2026 games helped raise his expected win rate to 60.5%. He fell 11.9 percentage points short. Chris fell 3.9 points short of his expectation. Which player drew stronger teammates changed by season. The data cannot identify how much of the difference the organizer caused.

To reproduce the per-game ledger on Computer A, run `python tests/wallyball/top_history_audit.py <local-csv-path> --run 19`. The 234 player-game rows include the source identity, actual teammates and opponents by name, their pregame ratings, the score, expectation, seat and closing rating. A shared game appears once for each focal player involved. The script reads one published run and does not write to SQL. [Audit script](../../../tests/wallyball/top_history_audit.py)

## Why the balancing constraint matters

For each game the design vector assigns each player on A a coefficient of +1 divided by the size of A, and each player on B −1 divided by the size of B. The log odds are proportional to the difference in mean skill. A weaker teammate lowers the team's expected win probability. The daily Current Skill update uses a common pregame mean, weighted residuals and the full joint covariance. Players do not all receive a fixed share of a win. Career fits all eligible games jointly with a Gaussian prior and measures uncertainty using the inverse penalized Hessian. Scores influence both models through a bounded margin weight and games repeated in a session have reduced weight. [Shipping equations and implementation](../../../Allport's%20League%20Scrambler/Services/Wallyball/SkillModels.cs)

Suppose every team has one Top and two ordinary players. Add 240 WSR to every Top and subtract 120 from each ordinary player. Every team mean and win probability stays exactly the same. The game likelihood cannot distinguish those two populations, however many games they play. Rotating ordinary teammates helps separate people **within** groups. Other formats, changing roles or occasional unrestricted matchups can supply evidence **between** groups. The prior supplies a neutral estimate in the unobserved direction. An official rank or a small marginal standard deviation alone cannot demonstrate that this particular skill contrast was learned.

## Controlled simulations

Twenty-four deterministic seeds per schedule, 24 players, 20 nights per season and three games per matchup. Fit the shipping models on the first two seasons and score probabilities on the next 20 nights with the estimates frozen. True Top players averaged 1740, and ordinary players averaged 1380 for three-player teams, with further individual variation inside each group. The equal-skill control used 1500 for everyone. The rotating standings scenario selected by cumulative prior wins with shuffled ties. The mixed scenario used one unrestricted Pickup night in four. These simulations reproduce the assignment constraint. They do not model gender-specific attendance, injuries or a distinct sport-specific scoring mechanism.

Values in paired columns are Current / Career. Bias is estimated minus true WSR. The last column is individual RMSE after an experimental centered offset of +120 for the initially designated group and −120 divided by team size minus one for everyone else. For the standings scenario this is an initial-group diagnostic, not a recreation of every night's dynamic designation.

| Schedule | Size | Top bias | Ordinary bias | Individual RMSE | Mean model SD | Next-season Brier | RMSE after offset |
|---|---:|---:|---:|---:|---:|---:|---:|
| Random | 3 | −46 / −52 | +23 / +26 | 95 / 93 | 162 / 113 | .2245 / .2245 | 104 / 98 |
| One fixed Top per team | 2 | −240 / −240 | +240 / +240 | 251 / 248 | 149 / 96 | .2611 / .2569 | 141 / 136 |
| One fixed Top per team | 3 | −240 / −240 | +120 / +120 | 188 / 186 | 167 / 118 | .2544 / .2533 | 118 / 113 |
| One fixed Top per team | 4 | −240 / −240 | +80 / +80 | 172 / 168 | 185 / 139 | .2581 / .2564 | 123 / 117 |
| Same partners every night | 3 | −240 / −240 | +120 / +120 | 177 / 176 | 256 / 213 | .2505 / .2495 | 99 / 97 |
| Equal ability, artificial labels | 3 | 0 / 0 | 0 / 0 | 82 / 76 | 167 / 117 | .2573 / .2566 | 118 / 114 |
| Standings-based rotation | 3 | −27 / −34 | +14 / +17 | 89 / 86 | 161 / 112 | .2477 / .2461 | 109 / 102 |
| Fixed Top plus unrestricted nights | 3 | −121 / −125 | +60 / +62 | 127 / 124 | 162 / 113 | .2544 / .2531 | 94 / 88 |

In identical fixed-role matchups the hypothetical offset changes every player's estimate while leaving every game prediction identical. It improves skill recovery when the organizer's labels happen to point in the right direction and worsens it in the equal-skill control. Repeated identical partners also had much larger model SDs. A marginal SD is conditional on the model's prior and cannot guarantee coverage of an unobserved systematic role gap. The test asserts the exact fixed-design invariance for both models and checks that arbitrary labels harm equal-skill recovery. Reproduce with `dotnet run -c Release --project tests/wallyball/Checks.csproj -- --top-balancing`. [Simulation implementation](../../../tests/wallyball/TopBalancingChecks.cs)

## Alternatives and decision

| Approach | Evidence and decision |
|---|---|
| A. Keep existing teammate and opponent adjustment | The predicted 60.5% for Thomas in Winter 2026 reflects the draw he actually received. Both models can learn contrasts for which the schedules supply independent evidence. Retain this common baseline. |
| B. Use recorded Top as context | Preserve the designation and show it for review. A term for the difference in each side's Top fraction is exactly zero in one-Top-per-side games of equal size. No published Development King Queen game currently has a verified draw-specific label, so a historical coefficient cannot be validated. |
| C. Adjust personal ratings for being selected | The offset experiment gives different answers for accurate and arbitrary labels from indistinguishable balanced outcomes. Its magnitude and sign cannot be learned from these games. No retroactive adjustment is justified. |
| D. Change how team strength is estimated | Tested a forecast using 80% team mean and 20% strongest participant's estimate on each side. It improved historical team forecasts modestly. These are existing pregame WSR estimates, not individual ratings refitted under a new likelihood. The experiment does not demonstrate improved individual skill recovery. |

| Development King Queen games | Games | WSR Brier | Strongest-player blend Brier |
|---|---:|---:|---:|
| Winter 2025 | 339 | .22910 | .22841 |
| Fall 2025 | 358 | .22216 | .21780 |
| Winter 2026 | 398 | .21778 | .21463 |
| All | 1,095 | .22272 | .21993 |

Lower Brier scores are better. A neutral forecast scores .25000. The paired difference was −.00279, with an exploratory 95% bootstrap interval of −.00532 to −.00016 resampling the 31 whole dates 2,000 times. Predictions use only earlier-date evidence. These seasons share players. This is one exploratory blend with no independent future-season replication, and team wins do not reveal who personally scored. The improvement merits a prospective comparison, including refitting and tests in other formats before changing either rating model.

**Decision:** retain WSR 1.2. This change writes zero rating updates and changes zero official ranks, gender ranks, historical points or peaks. The snapshot table is outside WSR source extraction and invalidation. Other formats keep their existing evidence and scoring.

## Future evidence and verification

The Angular generator captures selected Top and Low IDs, applied selection source, balanced or random mode, the ordered retained IDs and ordered overflow demotions. For balanced V2 the concatenated retained and demoted lists supply effective priority order. Random mode retains nobody even if the organizer had selected names. Manual changes to an identifiable base list are recorded separately. Older configurations without recoverable provenance can report unknown.

The authorized save writes the snapshot once in the transaction that creates the draw, keyed by league and scramble number with its playing date, persistent team IDs and original rosters. The nightly workflow uses the existing idempotency key. Direct Management binds the record when allocating its team IDs. Later finalization, team edits, ranking changes and soft deletion cannot overwrite the generation record. Older clients without generation metadata remain unresolved.

In administrator player detail, expand **Draw priorities** in a King Queen game's evidence. The administrator-only `GET /api/wallyball-standings/king-queen/{leagueId}/{scrambleNumber}/priorities` also exposes original team, position, effective Top status, current association order and separately labelled present-list corroboration. A missing snapshot yields unknown historical status for each seat.

Migration `024-KingQueenPriorityHistory.sql` adds one table with a composite primary key and a league foreign key. It backfills only a matching night version with independently matching selection and seat evidence. Computer A verified the running Visual Studio Debug process against `BeastAllport / LeagueScramblerDev`, took a full copy-only checksum backup and verified it with `RESTORE VERIFYONLY WITH CHECKSUM`. The first migration run inserted one reconstruction and subsequent runs inserted zero. Before and after checks matched for all 2,785 team rows, 4,526 player associations and 3,156 score rows. [Migration and reconstruction predicate](../../../tools/pickup/024-KingQueenPriorityHistory.sql)

Development verification also exercised the tournament deletion guard because it inspects every cascading league relationship. The guard now recognizes the new owned draw history and the existing event-to-facility link. The tournament API removed its isolated test events and preserved shared records. Its separate browser script still assumes an obsolete classic-theme attribute and tournament continuation button. Scrambler V2's timing regression failed twice under default Node on this machine and passed with `node --jitless`. V2 only yields when the search takes at least eight milliseconds.

After the fixture runs, SQL Server exhausted the Development data file's 64 MB cap during rating publication. The previous complete snapshot remained readable. Increasing the Development cap to 128 MB and retrying published run 29. Its source and skill fingerprints matched run 19 exactly. A two-way comparison of every published player document across both models returned zero differences. No tournament test events or accounts from these runs remain. The three historical row counts and checksums above were verified again after cleanup.
