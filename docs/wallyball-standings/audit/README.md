# Wallyball Skill Rating audit · December 5, 2026

**WSR shows a competitive signal. The largest confirmed error was which games it counted.** The original Development publication omitted 507 verifiable King Queen games. Correcting the extraction changed the leaders and improved predictions on the original held-out games. Both skill formulas and the conservative ranking rule were retained. The distinction between a raw estimate and an official position matters particularly for Dan Knapchuck and Matthew Fodera.

## Findings against the twelve audit questions

| Question | Finding |
|---|---|
| 1. Does volume buy raw WSR? | There is no award per appearance. The revised Spearman correlation between games and raw WSR is **0.015** in each model. An even record against comparable opposition stays centered at 1500 across 100–1,000 games. Repeated above-average performance supplies stronger evidence and can legitimately raise raw WSR even at the same win rate. The same mechanism pushes consistently poor estimates downward. |
| 2. Is Current Skill sound? | An independent daily covariance and gradient calculation reproduced every published estimate. The dynamic model adapts to improvement and decline and beats a simple Elo baseline on these data. It uses a one-step Gaussian approximation each date. Its uncertainty is model dependent, and simultaneous extreme results need not give the same estimate as a fully converged nonlinear posterior. |
| 3. Is Career independent and sound? | Yes as a regularized estimate of average lifetime competitive strength. A separate numerical optimizer reproduced its joint optimum and marginal uncertainties. Reversing improving and declining careers gave exactly the same final Career estimate. The calendar date alone supplies no evidence to Career. Short careers with extreme results shrink toward the shared prior. |
| 4. Does team and opponent strength matter? | Both are in every forecast. In a controlled connected pool, a 60% winner facing the strong anchor finished at Current 1673; an 80% winner facing the weak anchor finished at 1434. Permanently paired players cannot be separated by their shared results alone. |
| 5. Are margins appropriate? | Margin changes the weight of a win or loss by at most 25% before the session discount. In the same 2v3 fixture, a winner gained 63.35 WSR at 21–20, 70.74 at 21–5 and 73.04 at 21–0. The bound is defensible; these Development games lack verified scoring targets, so the optimal coefficient and calibration across different target rules remain unverified. |
| 6. Are uncertainty and eligibility correct? | The implementation applies its stated gates. Provisional or new players gained 15.52 per winning appearance and lost 15.53 per losing appearance on average. Established players gained 9.98 and lost 10.15. The model supplies no special win bonus to either group. Individual model SDs and the SD 200 cutoff have not been validated against independently measured true individual skill. |
| 7. Why so many exclusions? | Two recoverable King Queen extraction errors are fixed. Of 2,299 candidate games now identified, 1,210 qualify and 1,089 are excluded. Most remaining exclusions come from missing participant identities, synthetic events, incomplete scores or inactive draws. Unpaired source rows are recorded separately. See the coverage table below. |
| 8. Are formats disproportionately represented? | Yes. King Queen supplies **1,095 of 1,210 games (90.5%)**, tournaments 115. Separate fixed-team, Rotating Pairs, Ladder and Pickup results supply zero eligible games in this snapshot. These rankings mainly describe the connected competition seen in King Queen. They cannot establish how players performed in missing formats. |
| 9. Does WSR predict future results? | Across 34 held-out playing dates, Current and refitted Career each gave **63.3% accuracy, 0.223 Brier, 0.636 log loss** at the reported precision. Simple team Elo gave 61.7%, 0.230 and 0.651. A neutral forecast gave 50%, 0.250 and 0.693. Close games and some probability bands remain difficult to predict. |
| 10. What was corrected? | Rating extraction now recognizes an identified substitute on a saved King Queen team when the same person also has dated attendance. It also recovers a single verified dated lineup from a reused draw number with empty shells on another date. The leaderboard now explicitly identifies WSR as the estimate alongside the existing rank explanation. |
| 11. Was leaderboard movement material? | Yes. Development run 2 had 100 rated players, 29 Current and 63 Career established. Run 3 has 103 rated, 58 Current and 79 Career established, plus 266 profiles without eligible games. Dave Kelly moved from Current #3 / Career #4 to #1 in both. Dan passed Matthew on raw skill in both models. Every player's old and new values and ranks are retained in [the comparison](changes.md). |
| 12. What remains uncertain? | Incomplete coverage, outcome correlation within sessions, a small number of seasons, uncertainty in the drift and threshold parameters, weakly constrained individual differences, and the effects of selection into scored events. Predicting a team result well does not independently validate an exact ordering of two individuals. |

## Dan Knapchuck and Matthew Fodera

Both players were resolved by permanent ID. The original published values agree with the screenshots. All 34 original Dan games, all 104 original Matthew games and every additional eligible game were traced individually. The ledgers include score, teammates, opponents, pre-date strength and probability, and each game's evidence in both fits. [Original game ledger](original-players.md) · [Revised game ledger](revised-players.md)

| Development publication | Player | Games (W–L) | Win % | Avg margin | Raw Current / SD | Current rank | Raw Career / SD | Career rank |
|---|---|---:|---:|---:|---:|---|---:|---:|
| Original | Dan | 34 (27–7) | 79.4 | +4.35 | 1934.30 / 231.91 | Provisional | 1905.07 / 190.85 | 3 |
| Original | Matthew | 104 (73–31) | 70.2 | +3.48 | 1996.24 / 183.85 | 1 | 1936.03 / 144.94 | 1 |
| Corrected | Dan | 59 (49–10) | 83.1 | +4.90 | **2167.23** / 206.03 | Provisional | **2143.89** / 168.90 | 2 |
| Corrected | Matthew | 159 (111–48) | 69.8 | +3.14 | **2128.35** / 166.55 | 2 | **2056.27** / 125.24 | 3 |

**Why Matthew originally led.** His opponents averaged 1514.93 pregame WSR, compared with Dan's 1510.15. His teammates averaged 1475.11 versus Dan's 1498.77. Opponent difficulty alone explains little. Matthew won **18.20 more games than his pre-date team expectations**, compared with Dan's **9.20**. Dan exceeded expectations by more per appearance. Matthew's original Winter 2026 extract contained **30 wins in 30 games** against a mean expected win probability of 0.627. Those games supplied +245.76 direct Current units. Corrected coverage makes that season **44–6**, and its direct contribution becomes +192.46. In the corrected Fall 2025 season, Dan went **39–6**, compared with **17–3** in his original extract.

The original Current difference can be reconstructed exactly. Matthew gained 442.99 from games he played and 53.25 from evidence elsewhere in the connected pool. Dan gained 306.33 directly and 127.97 indirectly. Starting both at 1500 gives Matthew a raw lead of **61.94**. His lower SD contributed another **48.07** to the **110.01** difference in their conservative scores. For Career the corresponding amounts were **30.96 raw + 45.90 from SD = 76.86**. An uncertainty deduction affects the rank score only. Evidence quantity, strength of schedule and outcome sequence jointly affect the raw estimate, so there is no uniquely identifiable causal percentage attributable to the extra games.

After correction, Dan played across **10 dates, 29 opponents and 26 teammates**; Matthew across **29 dates, 66 opponents and 56 teammates**. Both had at most five games with exactly the same teammate lineup. Dan's opponents and teammates averaged 1494.15 and 1468.98; Matthew's averaged 1504.66 and 1452.75. Dan had 49 wins against 33.58 expected; Matthew had 111 against 87.22 expected. Dan's raw Current lead is **38.88**, but Matthew's lower SD offsets **39.48**, leaving Matthew ahead by **0.60** in conservative score. Dan's raw Career lead is **87.63**, or **43.97** after accounting for the SD difference. The estimated SD of their *difference*, using their covariance, is about **253 Current and 197 Career**. The evidence does not establish a clear individual superiority of either player. [Pairwise uncertainty and sensitivity](sensitivity.md)

**Why Dan is provisional only in Current.** At the December 5, 2026 cutoff, both players satisfy the minimum games, dates, opponents and activity rules. Dan last played November 23, 2025. His corrected Current SD was 178.66 on that date and 206.03 at publication, above the 200 ceiling. Matthew played as recently as November 30, 2026. Career has no inactivity diffusion, so Dan's Career SD of 168.90 qualifies. In the original publication Dan's corresponding Current and Career SDs were 231.91 and 190.85. No absence counted as a loss.

**They did play the same tournament.** In Advanced 3s on January 25, 2025, Dan went **10–4** and Matthew **8–6**. Their recalculated mean pregame win probabilities were 48.7% and 52.6%. They lost both games as teammates with Steve Michon, 14–15 and 11–15. Dan won three of their four games on opposite sides. Each won seven of the eight games the other did not play. The per-game ledger names both lineups and records all four head-to-head scores.

**What if Dan played the same mix more often?** An in-memory counterfactual tripled his original 34 games on the same dates, preserving exactly his scores, win percentage, teammates and opponents. At 102 games his raw Current rose from **1934.30 to 2013.96**, Career from **1905.07 to 1985.92**. This quantifies prior shrinkage and the increased evidence attached to his strong performance. Repeating the evidence of an average player gave a very different result, as documented below. The counterfactual never entered the database.

## What the code actually computes

One observation is a verified game. Its vector $x$ assigns each player on side A $+1/n_A$ and each on side B $-1/n_B$. Let $S=400/\ln(10)$ and rating $r_i=1500+S b_i$. Team win probability is $p=1/(1+\exp(-x^Tb))$. The result $y$ is 1, 0 or 0.5 for a supported tie. Missing and ambiguous scores are excluded before the fit.

The observation weight is

$$
w=\frac{1+0.25\,|s_A-s_B|/\max(1,t,s_A,s_B)}
        {1+0.12\,(\bar n_{\mathrm{session}}-1)} .
$$

Here $t$ is a verified target if available and $\bar n$ is the mean number of appearances of the actual participants in this dated session. This discount applies even when teams rotate. The model uses a fixed coefficient for same-session correlation. Finals extending past the target use the higher actual score. Team scores supply no observations of individual point production.

**Current.** New players start at 1500 with SD 250. After first participation, elapsed time adds diagonal process variance of $110^2\Delta\text{days}/365.25$ in rating units. In latent units, for each date the engine computes every $p_g$ at the common prior mean, then updates

$$
C_1=(C_0^{-1}+\sum_g w_g p_g(1-p_g)x_gx_g^T)^{-1},
\qquad b_1=b_0+C_1\sum_g w_g x_g(y_g-p_g).
$$

The production implementation updates the full covariance by rank-one operations. Correlation permits later games involving teammates or opponents to revise an estimate even when that player sat out. Inactivity alone changes variance. Predictions use mean skills, without integrating over the entire skill distribution. The UI Current trend compares the last two available estimates through the player's last appearance; full history also shows subsequent indirect movements.

**Career.** Fit all eligible games jointly by maximizing $\sum_g w_g[y_g x_g^Tb-\log(1+\exp(x_g^Tb))]-b^Tb/(2v)$, with $v=(250/S)^2$. Damped Newton steps converge in latent skill space. The inverse penalized Hessian gives the approximate posterior covariance. Prior calendar years receive the same likelihood as recent years under the same scoring and session conditions. Published year-end history refits at successive cutoffs. In the ledgers, a Career evidence term is a summand of the gradient equation at the final optimum. Removing a game would require refitting the entire model.

**Rank and pools.** Established requires 20 games, 3 dates, 6 different opponents and model SD at most 200. Current additionally requires play within 24 months. The 90-day indicator does not affect rank. Within a connected pool the official order is raw WSR minus one marginal SD, with permanent ID as the deterministic tie breaker. An articulation player triggers the limited-comparison flag. These are operational eligibility rules. An official rank is not a statistically significant difference from the next player. Gender filters use permanent profiles and rank the eligible subset inside each pool; both the published raw estimate and overall rank survive filtering, searching and sorting.

**Replay and implementation checks.** The worker reads a consistent source snapshot, validates finite estimates and game counts, checks the source fingerprint again and publishes both models together. Changed or failed work leaves the prior publication available. An independently written dense-matrix solver and a separate likelihood optimizer reproduced every published final mean and SD to within 0.001 WSR in both runs, all dated Current means checked, and all pregame forecasts to numerical precision. Production formulas, publication rules and the independent replay are in [SkillModels.cs](../../../Allport%27s%20League%20Scrambler/Services/Wallyball/SkillModels.cs), [RatingPublication.cs](../../../Allport%27s%20League%20Scrambler/Services/Wallyball/RatingPublication.cs) and [model.py](../../../tools/wallyball-standings/audit/model.py).

## Volume, confidence and individual attribution

| Games played versus | Current Pearson / Spearman | Career Pearson / Spearman |
|---|---:|---:|
| Raw WSR | +0.108 / +0.015 | +0.111 / +0.015 |
| Conservative score | +0.266 / +0.188 | +0.274 / +0.218 |
| Numbered rank (eligible players only, smaller is better) | −0.186 / −0.147 | −0.214 / −0.195 |
| SD | −0.940 / −0.980 | −0.961 / −0.992 |

Before correction the raw Spearman correlations were +0.152 Current and +0.149 Career. In the revised 50–99 game band, median Current was 1524.46, versus 1457.52 in the 100–199 band; no rated player reached 200 actual games. For established players the revised correlation with raw Current was +0.101 Spearman. The 24-player provisional Career subgroup had Pearson +0.510 and Spearman +0.256. Its win percentage also rose with games. Descriptively controlling for win rate, margin, pregame strength on both sides and tournament share gave **−23.9 Current / −24.5 Career WSR per doubling** overall, and **+6.9 / −8.2** among established players. These overlapping games and selected populations do not identify a causal volume effect. [Original correlations and distributions](original-standings.md) · [Corrected correlations, distributions and top 20 in both models](revised-standings.md)

The average winning side gained 42.99 Current units per game, the losing side lost 43.74 and other players gained 0.97 in aggregate. Unequal posterior variances allow an individual game to change the population total. Revised mean Current was 1502.63. Career mean was exactly 1500 to computation precision because every lineup contrast sums to zero and the prior is centered. There is no separate provisional K factor. The real matrix has rank 102 for 103 people; the only exactly unidentified direction is the shared location. Some individual differences are still estimated poorly.

Across eight randomized 2v2 schedules and their outcome reversals, a 50% player averaged 1500 in both models at 100, 200, 500 and 1,000 games. At 1,000 games Current estimates ranged from 1462.7 to 1537.3. Twelve independent five-season simulations with new players and random outcomes gave mean population Current **1500.34**, range 1492.57–1507.39. Two partners always appearing together received equal means and retained Career SD 217 even after 200 separate playing dates. The model cannot identify which partner drove those outcomes. [Ten controlled scenarios and outputs](simulations.md)

Among the revised leaders, Devin June's 84 games at 47.6% wins gave Current 1750.8; Nick Sienkiewicz's 155 games at 60.6% gave 1731.1. Their teams had pregame expectations of 43.8% and 55.8%. Devin's teammates averaged 1421.8 versus Nick's 1523.4. Megan Camargo and Stephanie Tabone have nearly equal Career estimates (1819.4 and 1822.8) at 167 and 64 games. Megan's lower uncertainty (125.9 versus 168.9) gives her the higher official Career position. These are examples of the difference between a player's win percentage, inferred skill and eligibility-adjusted rank.

## Coverage correction and remaining gaps

| Source | Eligible | Excluded candidate games | Unpaired or aggregate source rows | Interpretation |
|---|---:|---:|---:|---|
| King Queen | 1095 | 410 | 603 | Includes 360 seeded candidate games, 35 unverified substitute cases, 80 inactive draws and 120 missing scores; reasons overlap. |
| Tournaments | 115 | 79 | 64 | Includes 70 test-labelled cases and 4 duplicate round scores. |
| Rotating Pairs | 0 | 420 | 14 | All 420 have unlinked identities; 414 also lack verified participation. A permanent pair is insufficient evidence. |
| Ladder | 0 | 160 | 0 | Both discovered events have test provenance; 120 candidate dates missing/future and 40 incomplete games. |
| Pickup | 0 | 20 | 253 | All 20 candidate games lack scores, 14 are also inactive. Draws without completed scores cannot rate players. |
| Regular League Play | 0 | 0 | 1788 | Unnumbered side-score rows lack verified individual game and lineup identity. |
| Historical imports | 0 | 0 | 1 archive | Wall Warriors archival standings and weekly totals do not supply game-level opponents and lineups. |
| Unresolved events | 0 | 0 | 154 | Original event identity could not be verified. |

Combined leagues are a subset of the above: 1,095 eligible K/Q games, 410 excluded candidates and 2,391 unpaired source rows. They are counted once. Fixture status and missing data can apply to the same candidate. A source row, archive or team score is not necessarily one game. Players are affected unevenly. For example, Ellen Haney occurs in 145 excluded slots out of 305 identifiable slots; Crissey Walton in 160 of 160. These counts describe stored identities and candidate slots, including fixtures. They do not certify that those people played those games. Unlinked players cannot be apportioned to individuals.

The old extractor treated a substitute score flag as proof of *unknown identity*. The scoring interface applies that flag to a named, saved team seat. The corrected extractor requires the same permanent player on the same league/date attendance before accepting that flagged K/Q seat. All the other game checks still apply, including verified opposing sides and valid scores. This recovered **467 existing games**. A separate fix recovered **40 more games** from two reused draw numbers. Only a unique populated date can qualify; empty shells on a different date remain auditable, and two populated dates still fail verification. No originally eligible game was lost. Newly reconstructed candidates also include incomplete games, so the eligible increase and the decrease in exclusions differ.

## Predictive validation and remaining limitations

The unit of holdout was the playing date. Every prediction used only prior dates' results. Career was refitted at each cutoff. Team Elo used the same daily snapshots with K=24. These are retrospective forecasts of the corrected record; the database does not retain when each historical observation first became available to an earlier administrator.

Current Brier improved from **0.238 to 0.229 on the identical 703 original games** when newly recovered *earlier* evidence was available. Across the full revised field its paired Brier advantage over basic Elo was about 0.006; the whole-date bootstrap interval for WSR minus Elo was **−0.009 to −0.004**. In the 55–65% forecast band, the forecast averaged 59.9% and the observed rate was 69.6% over 224 games. Accuracy was 63.6% in King Queen, 60.9% in tournaments, and 51.0% on near-even calls. The full tables stratify by event, season, player experience, opponent strength and target availability. [Original forward validation](original-predictions.md) · [Revised forward validation](revised-predictions.md) · [Matched-game comparison](sensitivity.md)

Removing the margin signal worsened Current Brier from 0.223 to 0.224. Removing the within-night discount improved it to 0.221, while eliminating time diffusion left Brier at 0.223 at this precision. This is evidence that the discount may be too strong for predicting the next game in these leagues. Giving every same-night game full weight also changes individual uncertainty. The small forecast improvement on this one schedule does not validate narrower uncertainty intervals or warrant a production parameter change. [Parameter sensitivity](sensitivity.md)

Thirty-four dates and two represented years limit independent validation. A date bootstrap may understate uncertainty across leagues and seasons. There is insufficient evidence to calibrate missing formats, certify the individual uncertainty intervals or claim one precise best player. The static and dynamic models give similar forecasts on this short record despite their different mathematics.

**Disposition.** The two confirmed errors were in source extraction. The session discount and the single-step daily update are modeling limitations. Missing lineups, opponents and score histories are source limitations. Dan’s Current eligibility follows the documented uncertainty threshold. The leaderboard wording now separates displayed skill from rank. Movement toward the prior with scant evidence, movement away with sustained results, and greater confidence from more independent competition are expected behavior. Identifying a dominant player among permanently inseparable teammates requires additional competitive evidence.

## Verification and reproduction

- Verified Visual Studio Development on **BeastAllport / LeagueScramblerDev**. A full COPY_ONLY backup with checksum passed RESTORE VERIFYONLY before recalculation. The worker published WSR-1.1 as run 3; run 2 and its historical ratings remain stored. Counts and SQL row checksums matched across 19 source tables before and after. No schema migration was needed. No source scores or individual ratings were manually edited.
- Angular production compilation and .NET Release build passed. Angular reported existing stylesheet budget warnings. All 72 Angular tests, the WSR model suite, the isolated SQL publication/source/authorization/gender suite, the initial-publication Chrome flow, the standings Chrome regression, 72 existing King Queen standings parity combinations, the Scrambler V2 browser regression and three historical archive validation tests passed.
- The SQL suite covers disputed substitute identity, a corroborated 21–0, empty versus populated conflicting dates, corrected substitutes, refreshed scores, coalescing, stale calculations, failed publication and recovery, deletion/restoration, and ordinary profile changes. The gender tests compare published values in both rating modes. Chrome covered 390, 430, 768, 1024, 1366, 1440, 1920 and 2560 pixels in both themes and automatic refresh through a real score correction.
- From the repository root, run `dotnet run --project tests/wallyball -c Release` for the model checks, then the same command with `-- --pipeline` for the disposable database tests. Use `-- --audit-simulations path/to/simulations.md` for the in-memory experiments.
- The guarded `-- --audit-input path/to/input.json` captures a read-only export from the verified local catalog and checks its fingerprint against publication. Capture each version with its matching extractor. With Python, NumPy and SciPy available, run `python tools/wallyball-standings/audit/report.py before.json after.json output-directory`. Exports containing full source records remain outside Git. The committed appendices preserve the results of both snapshots.
