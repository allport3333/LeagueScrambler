# Controlled experiments with the production rating engine

All schedules are synthetic. Each trial starts at the neutral 1500 prior. Seeds, scorelines, chronology and checks are in AuditSimulations.cs.

## A and D. Match volume at fixed performance

| Games | Wins | Sequences | Current mean (min–max) | Career mean (min–max) | Mean Current SD | Mean Career SD | Current / Career means of the eight original seeds |
|---|---|---|---|---|---|---|---|
| 34 | 17 | 16 | 1500.0 (1428.4–1571.6) | 1500.0 (1432.6–1567.4) | 136.4 | 136.8 | 1494.8 / 1493.9 |
| 100 | 50 | 16 | 1500.0 (1461.5–1538.5) | 1500.0 (1464.5–1535.5) | 105.6 | 103.7 | 1502.1 / 1503.8 |
| 104 | 52 | 16 | 1500.0 (1475.1–1524.9) | 1500.0 (1471.1–1528.9) | 104.9 | 102.8 | 1494.4 / 1495.6 |
| 200 | 100 | 16 | 1500.0 (1480.3–1519.7) | 1500.0 (1487.2–1512.8) | 95.8 | 92.1 | 1502.1 / 1503.9 |
| 500 | 250 | 16 | 1500.0 (1485.8–1514.2) | 1500.0 (1496.8–1503.2) | 92.4 | 84.5 | 1498.9 / 1499.2 |
| 1000 | 500 | 16 | 1500.0 (1462.7–1537.3) | 1500.0 (1496.7–1503.3) | 94.3 | 81.8 | 1490.1 / 1500.5 |
| 34 | 27 | 8 | 1803.3 (1777.5–1829.8) | 1822.4 (1789.3–1853.1) | 138.4 | 144.3 | 1803.3 / 1822.4 |
| 104 | 83 | 8 | 1879.1 (1865.1–1892.6) | 1899.2 (1881.4–1916.9) | 109.1 | 111.0 | 1879.1 / 1899.2 |

The 50% panel pairs eight randomized schedules with their outcome reversals to isolate directional bias. Ranges show the effect of schedule and outcome order. The last two rows use approximately 79.4% wins, identical margins and the same randomized pool. Additional above-average evidence can legitimately move a raw estimate farther from the prior.

## B and C. Strength of schedule

30/40 against the strong anchor: Current 1779.5, Career 1776.5.

75/150 against the average anchor: Current 1404.8, Career 1405.2.

80/100 against the weak anchor: Current 1434.3, Career 1434.6.

60/100 against the strong anchor: Current 1673.1, Career 1677.2.

## E and F. Sustained change

Improvement across two 80-game periods (20% and 80% in opposite orders): Current 1369.7 to 1605.6, final Career 1500.0.

Decline across two 80-game periods (20% and 80% in opposite orders): Current 1608.8 to 1372.7, final Career 1500.0.

## G and H. Repeated partners and disconnected pools

200 unchanged 2v2 lineups on one date: each winning-side partner has Current 1585.0 (SD 223.1) and Career 1591.1 (SD 224.6). Disjoint comparison pool IDs 1 and 5.

200 unchanged 2v2 lineups on 200 dates: each winning-side partner has Current 1622.2 (SD 229.0) and Career 1618.7 (SD 217.0). Disjoint comparison pool IDs 1 and 5.

## I. Margin and unequal teams

21–20 (2v3): weight 1.012, winner Current change 63.35 each, loser -42.24 each, population sum of changes 0.0000.

21–5 (2v3): weight 1.190, winner Current change 70.74 each, loser -47.16 each, population sum of changes 0.0000.

21–0 (2v3): weight 1.250, winner Current change 73.04 each, loser -48.69 each, population sum of changes -0.0000.

## J. Population drift with entry

Twelve independent fixed seeds, five seasons, fair outcomes, random margins, 8 original players and 4 new entrants each subsequent season. Final population mean Current 1500.34 (range 1492.57–1507.39); Career 1500.0000 (range 1500.0000–1500.0000). Latest entrant cohort mean Current 1502.4.
