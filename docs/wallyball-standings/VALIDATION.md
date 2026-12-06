# Development rating validation

This is the original WSR-1.0 baseline. The [December 5 audit](audit/README.md) compares it with the corrected WSR-1.1 publication.

Cutoff 2026-12-05. Algorithm WSR-1.0. Fingerprint `9D1CE5119E764B8CAE7A3EFD8667C422280CD336967CF9989DA12B4170F5C799`.

| Source | Events | Games | Both scores | Sides | Identities | Sport | Eligible | Excluded | Players | Eligible dates | Other source issues |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|---:|
| Historical imports | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |  –  | 1 |
| King Queen | 6 | 1435 | 1315 | 1435 | 850 | 1435 | 588 | 847 | 84 | 2025-01-19 – 2026-11-30 | 631 |
| Ladder | 2 | 160 | 120 | 160 | 150 | 160 | 0 | 160 | 0 |  –  | 0 |
| League Play | 6 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |  –  | 1788 |
| Pickup | 8 | 20 | 0 | 20 | 20 | 20 | 0 | 20 | 0 |  –  | 253 |
| Rotating Pairs | 2 | 420 | 413 | 420 | 0 | 420 | 0 | 420 | 0 |  –  | 14 |
| Tournaments | 5 | 194 | 134 | 194 | 190 | 194 | 115 | 79 | 43 | 2025-01-25 – 2025-04-19 | 64 |
| Unresolved events | 3 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |  –  | 154 |
| Combined leagues (subset) | 6 | 1435 | 1315 | 1435 | 850 | 1435 | 588 | 847 | 84 | 2025-01-19 – 2026-11-30 | 2419 |

## Exclusions

- **Historical imports** Aggregate archive without individual game assignments and scores (1).
- **King Queen** Substitute identity unverified (585), Draw without recorded games (575), Development seed fixture (360), Missing scores (120), Inactive draw (80), Original opponent slot unverified (56), Unverified outcome (15).
- **Ladder** Competition provenance needs review (test-labelled event) (160), Missing or future game date (120), Incomplete ladder game (40), Missing scores (40), Unlinked player (10).
- **League Play** Unnumbered side score without a verified individual game or lineup (1788).
- **Pickup** Draw without recorded games (252), Missing scores (20), Inactive Pickup scramble (14), Cancelled or draft session (2), Original opponent slot unverified (1).
- **Rotating Pairs** Unlinked player (420), Unknown participation (414), Court without individual game scores (14), Missing scores (7).
- **Tournaments** Competition provenance needs review (test-labelled event) (70), Draw without recorded games (64), Missing scores (60), Duplicate round score (4), Substitute identity unverified (4), Unverified outcome (1).
- **Unresolved events** Source event no longer identifiable (154).

## Distributions

### Current

100 estimates, min 1195.5, median 1495.4, max 1996.2. 29 Established, 269 Unrated, 71 Provisional.

- 100+ games — 6 estimates, min 1293.7, median 1662.0, max 1996.2.
- 20–99 games — 68 estimates, min 1195.5, median 1501.1, max 1934.3.
- 1–19 games — 26 estimates, min 1293.6, median 1475.0, max 1640.1.
- Players with King Queen evidence — 84 estimates, min 1195.5, median 1480.0, max 1996.2.
- Players with Tournaments evidence — 43 estimates, min 1264.0, median 1517.1, max 1996.2.
### Career

100 estimates, min 1207.9, median 1486.9, max 1936.0. 63 Established, 269 Unrated, 37 Provisional.

- 100+ games — 6 estimates, min 1310.8, median 1677.4, max 1936.0.
- 20–99 games — 68 estimates, min 1207.9, median 1490.9, max 1909.6.
- 1–19 games — 26 estimates, min 1294.9, median 1475.8, max 1643.9.
- Players with King Queen evidence — 84 estimates, min 1207.9, median 1473.0, max 1936.0.
- Players with Tournaments evidence — 43 estimates, min 1246.9, median 1518.3, max 1936.0.

## Examples

- King Queen `draw/37/21/13876/13877/5`, 2026-11-30. First side scored 14–20, pregame expected win 37.2 %, weight 0.726. Player #4040 moved from 1831.2 to 1826.8 across that date. Their full-record career fit is 1848.1.
- Tournaments `draw/32/19/5200/5201/2`, 2025-04-19. First side scored 21–18, pregame expected win 38.5 %, weight 0.498. Player #10 moved from 1346.9 to 1389.7 across that date. Their full-record career fit is 1388.6.

## Forward validation

Two non-overlapping chronological holdouts. Fit only through the last training date. Unseen players start at 1500. For each prediction, the outcome is the first side winning. Neutral predictions have Brier 0.250 and log loss 0.693.

### Annual drift 110, margin weight 0.25

- Current, All: 304 games, Brier 0.253, log loss 0.702, mean forecast 52.4 %, observed 56.2 %.
- Current, King Queen: 304 games, Brier 0.253, log loss 0.702, mean forecast 52.4 %, observed 56.2 %.
- Current, Includes provisional: 299 games, Brier 0.252, log loss 0.701, mean forecast 52.6 %, observed 55.9 %.
- Current, p 0.4–0.6: 139 games, Brier 0.251, log loss 0.695, mean forecast 49.9 %, observed 45.3 %.
- Current, p < 0.4: 70 games, Brier 0.300, log loss 0.798, mean forecast 36.0 %, observed 58.6 %.
- Current, p > 0.6: 95 games, Brier 0.222, log loss 0.643, mean forecast 68.0 %, observed 70.5 %.
- Current, All established: 5 games, Brier 0.304, log loss 0.803, mean forecast 42.0 %, observed 80.0 %.
- Career, All: 304 games, Brier 0.253, log loss 0.702, mean forecast 52.4 %, observed 56.2 %.
- Career, King Queen: 304 games, Brier 0.253, log loss 0.702, mean forecast 52.4 %, observed 56.2 %.
- Career, Includes provisional: 264 games, Brier 0.253, log loss 0.703, mean forecast 51.6 %, observed 54.9 %.
- Career, p 0.4–0.6: 144 games, Brier 0.248, log loss 0.689, mean forecast 49.6 %, observed 44.4 %.
- Career, p < 0.4: 65 games, Brier 0.306, log loss 0.811, mean forecast 35.5 %, observed 61.5 %.
- Career, p > 0.6: 95 games, Brier 0.224, log loss 0.646, mean forecast 68.3 %, observed 70.5 %.
- Career, All established: 40 games, Brier 0.251, log loss 0.696, mean forecast 57.6 %, observed 65.0 %.

### Annual drift 70, margin weight 0.15

- Current, All: 304 games, Brier 0.253, log loss 0.702, mean forecast 52.3 %, observed 56.2 %.
- Current, King Queen: 304 games, Brier 0.253, log loss 0.702, mean forecast 52.3 %, observed 56.2 %.
- Current, Includes provisional: 294 games, Brier 0.252, log loss 0.701, mean forecast 52.5 %, observed 55.1 %.
- Current, p 0.4–0.6: 149 games, Brier 0.250, log loss 0.693, mean forecast 49.9 %, observed 44.3 %.
- Current, p < 0.4: 65 games, Brier 0.305, log loss 0.809, mean forecast 36.1 %, observed 61.5 %.
- Current, p > 0.6: 90 games, Brier 0.220, log loss 0.638, mean forecast 67.9 %, observed 72.2 %.
- Current, All established: 10 games, Brier 0.268, log loss 0.730, mean forecast 46.9 %, observed 90.0 %.
- Career, All: 304 games, Brier 0.253, log loss 0.702, mean forecast 52.4 %, observed 56.2 %.
- Career, King Queen: 304 games, Brier 0.253, log loss 0.702, mean forecast 52.4 %, observed 56.2 %.
- Career, Includes provisional: 269 games, Brier 0.255, log loss 0.707, mean forecast 52.0 %, observed 54.6 %.
- Career, p 0.4–0.6: 144 games, Brier 0.248, log loss 0.690, mean forecast 49.6 %, observed 44.4 %.
- Career, p < 0.4: 65 games, Brier 0.306, log loss 0.809, mean forecast 35.8 %, observed 61.5 %.
- Career, p > 0.6: 95 games, Brier 0.224, log loss 0.647, mean forecast 68.0 %, observed 70.5 %.
- Career, All established: 35 games, Brier 0.237, log loss 0.667, mean forecast 55.2 %, observed 68.6 %.

The models predict outcomes, so no score-error metric is defined. Repeated opponents within dates limit effective validation size. Sparse bridges, stable teams and incomplete individual lineups restrict comparisons. Format distributions describe the same universal estimate and can overlap. Eligible formats with few held-out games cannot support separate calibration. These exploratory comparisons do not certify predictive superiority or tune the ordering of particular players.
