# Estimated skill and official rank · WSR 1.2

## What the rank means

WSR 1.2 ranks eligible players by their estimated skill within each connected competition pool. The former rule ranked by the estimate minus one marginal standard deviation. The former order was a defensible answer to a different question: who has the highest conservative score? With approximately normal uncertainty, that score is near the 16th percentile of an individual skill estimate. It does not measure the probability that one particular player is better than another.

Official rank now answers which eligible player has the highest point estimate. Established requires at least 20 verified games, 3 dates, 6 distinct opponents and model SD at most 200 under the current configuration. Current also requires participation within 24 months. Identity breaks exact numerical ties deterministically. The administrator can sort by conservative score separately. That sort, gender filtering and player search preserve the official rank. The table and player detail identify the estimated WSR, uncertainty, conservative score and eligibility.

The fits, source selection, numerical parameters and historical player data are identical between the WSR 1.1 baseline and the WSR 1.2 replay. In Development, 25 of 58 Current ranks changed, by at most four places. In Career, 70 of 79 changed, by at most nine. Across all 369 profiles per model, no raw estimate, SD, conservative score, eligibility or history changed. Source and skill fingerprints matched, as did all 1,210 game documents.

| Player | Current WSR (SD) | Current rank, 1.1 → 1.2 | Career WSR (SD) | Conservative Career | Career rank, 1.1 → 1.2 |
|---|---:|---|---:|---:|---|
| Dan Knapchuck | 2167.23 (206.03) | Provisional → provisional | 2143.89 (168.90) | 1974.99 | 2 → **1** |
| Dave Kelly | 2144.76 (170.50) | 1 → **1** | 2127.14 (136.42) | 1990.72 | 1 → **2** |
| Matthew Fodera | 2128.35 (166.55) | 2 → **2** | 2056.27 (125.24) | 1931.03 | 3 → **3** |

Dan's estimated Career advantage over Dave is 16.75 WSR. After accounting for their fitted covariance, the model SD of that difference is 209.65. The data give little precision about their relative order. Dave has a higher conservative Career score because his SD is 32.48 lower. Dan remains provisional in Current because his SD is 206.03. His last verified game was November 23, 2025; Current uncertainty increases during inactivity.

## Why the raw scores increased between 1.0 and 1.1

The earlier change from 703 to 1,210 eligible games was a change in historical extraction. Of the 507 additional King Queen games, 467 had named substitute seats corroborated by dated attendance. Another 40 came from verified dated lineups sharing an old scramble number with empty team records. The original 703 games kept the same dates, lineups and scores. Independently joining the 1,210 saved game identities back to league, scramble, team, round and player records yielded exactly 2,420 different side-score rows, zero source mismatches and zero reused side scores. This verifies the recorded evidence. It cannot independently verify events that people failed to record at the gym. [Read-only reconciliation SQL](../../tools/wallyball-standings/audit/verify-draw-evidence.sql)

| Player | Verified record | Win % | Expected wins | Wins above expectation | Avg opponent WSR | Avg teammate WSR | Avg margin | Recovered record |
|---|---|---:|---:|---:|---:|---:|---:|---|
| Dave Kelly | 95–38 | 71.4 | 76.82 | +18.18 | 1514.81 | 1463.45 | +3.67 | 36–14 |
| Dan Knapchuck | 49–10 | 83.1 | 33.58 | +15.42 | 1494.15 | 1468.98 | +4.90 | 22–3 |
| Matthew Fodera | 111–48 | 69.8 | 87.22 | +23.78 | 1504.66 | 1452.75 | +3.14 | 38–17 |

Each row uses all of that player's verified games. Expected wins sum the team's pre-date probabilities. Teammate strength excludes the focal player. Dan had the largest excess wins **per appearance**. Dave faced the strongest average opponents of the three. Matthew played with the weakest average teammates and accumulated the largest total excess wins. WSR estimates individual skill jointly from changing lineups, so these totals alone do not determine the ordering.

To isolate how the evidence changed, refit each model four ways: original games alone, original plus the player's recovered games, original plus everybody else's recovered games, and the complete corrected set. Average the marginal effect of adding each block first and last. These effects sum to the observed change. They include jointly revised teammate and opponent strengths and recalculated same-session weights. They do not measure personal points scored or prove what would have happened had the player competed on more dates.

| Player | Model | WSR 1.0 → 1.1 | From own recovered games | From other recovered games |
|---|---|---:|---:|---:|
| Dave | Current | 1849.68 → 2144.76 | +163.77 | +131.31 |
| Dave | Career | 1856.99 → 2127.14 | +149.33 | +120.83 |
| Dan | Current | 1934.30 → 2167.23 | +169.39 | +63.55 |
| Dan | Career | 1905.07 → 2143.89 | +181.77 | +57.05 |
| Matthew | Current | 1996.24 → 2128.35 | +80.80 | +51.31 |
| Matthew | Career | 1936.03 → 2056.27 | +78.36 | +41.88 |

Dan’s 22–3 recovered record accounts for most of his Career increase. Dave’s 36–14 is close to his original winning percentage, yet almost 121 Career points of his increase are attributable to additional information from games he did not play. This demonstrates why comparing only win percentage and number of appearances can give a misleading explanation.

## Tests for participation inflation

The production engine fitted 64 independent synthetic schedules. In each schedule six equally skilled players had 20 to 1,000 opportunities across the same 100-day calendar, with the same pool of rotating teammates and opponents. All played on the first and last date. Each game had a fair independent outcome and a random margin. Win totals were allowed to vary naturally. SE is the standard error of the mean across schedules. Model SD measures individual uncertainty.

| Games | Mean Current ± SE | Mean Current SD | Mean Career ± SE | Mean Career SD |
|---:|---:|---:|---:|---:|
| 20 | 1501.9 ± 17.1 | 155.9 | 1501.8 ± 17.1 | 150.5 |
| 50 | 1507.6 ± 10.1 | 119.7 | 1507.6 ± 10.0 | 113.2 |
| 100 | 1495.8 ± 6.2 | 99.3 | 1496.5 ± 6.1 | 92.3 |
| 200 | 1503.0 ± 7.0 | 86.4 | 1502.0 ± 6.9 | 79.0 |
| 500 | 1500.0 ± 4.2 | 76.6 | 1500.1 ± 4.0 | 68.9 |
| 1,000 | 1499.5 ± 3.1 | 72.5 | 1498.3 ± 2.9 | 65.1 |

More games reduced uncertainty throughout this experiment. They produced no systematic increase in raw WSR. In a separate connected 2v2 fixture with normal eligibility rules, the 38–12 player ranked first (1813.6 Current and 1820.7 Career), ahead of the 100–100 player, seventh (1474.0 and 1471.4).

Across 103 real rated players the games/raw WSR Pearson correlations were +0.108 Current and +0.111 Career. Both Spearman correlations were +0.015. Controlling for win fraction, pre-date opponent and teammate strength, and mean score margin gave descriptive slopes of **−11.75 Current and −12.83 Career WSR per doubling of games**. Shared games and nonrandom attendance limit causal interpretation. The prior audit also controlled for competition format and reported separate eligibility groups. [Underlying distributions and correlations](audit/revised-standings.md)

Both models start at 1500 and learn from team performance against expectation. Repeated strong results can move an estimate farther above the prior at a constant win rate. Current uses chronological daily updates and uncertainty growth. Reversing two 80-game blocks of strong and weak results yielded final Current estimates of 1605.6 after improvement and 1372.7 after decline. Career fits the complete weighted record jointly; both final Career estimates were 1500. Independent optimization reproduced the published estimates within 0.001 WSR. No evidence here justified changing the update coefficients or fitting parameters. [Predictive performance on held-out dates](audit/revised-predictions.md)

These findings apply chiefly to the recorded King Queen and tournament pool. It contains only 34 distinct competitive dates. The optimal night discount and the calibration of marginal player uncertainty remain open questions.

## Reproduction and Development verification

Use the existing audit export for WSR 1.0 and export the WSR 1.1 snapshot with its matching extractor. Run `python tools/wallyball-standings/audit/ranking_review.py original.json corrected.json` with NumPy and SciPy for the independent fits and adjusted comparisons. Run `dotnet run --project tests/wallyball -c Release -- --audit-simulations output.md` for the controlled schedules and production model checks.

The Development connection used by Visual Studio Debug was verified as **BeastAllport / LeagueScramblerDev**. A full COPY_ONLY backup passed checksum verification. The first WSR 1.2 publication hit the existing 30 MB data-file maximum; rollback retained the previous published run. The Development data-file limit was increased to 64 MB, leaving the log limit intact. Run 15 then published WSR 1.2. The still-running WSR 1.1 Debug host subsequently published run 16. Both snapshots remain available for comparison. Counts and checksums matched across 19 source tables. No schema migration was required.

The Angular production compilation and .NET Release build passed, along with 72 Angular tests, the production model tests, the isolated SQL publication and gender-ranking suite, 72 King Queen ranking parity checks, three historical archive tests and the Scrambler V2 regression. The new rank test covers eligible estimates in the reverse order of conservative scores, a higher provisional estimate and exact ties in both models. The Chrome standings test exercised both models, gender filters, optional sorting, detail, score corrections, restoration and refresh at eight widths in light and dark themes. Its first run timed out opening a second standings page; the complete isolated rerun passed. The separate initial-calculation browser test also passed.
