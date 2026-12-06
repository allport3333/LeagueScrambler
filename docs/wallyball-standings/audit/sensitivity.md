# Source and rating sensitivity

## Sensitivity of forward forecasts to model assumptions

| Variant | Model | Brier | Log loss |
|---|---|---|---|
| Published | Current | 0.223 | 0.636 |
| Published | Career | 0.223 | 0.636 |
| Ignoring margin | Current | 0.224 | 0.638 |
| Ignoring margin | Career | 0.224 | 0.638 |
| Ignoring within-night correlation | Current | 0.221 | 0.631 |
| Ignoring within-night correlation | Career | 0.221 | 0.632 |
| No time diffusion | Current | 0.223 | 0.636 |
| No time diffusion | Career | 0.223 | 0.636 |

One assumption changed at a time, with the same expanding-date validation games and no parameter fitting on held-out scores. Career has no time diffusion. Small differences on this single schedule cannot establish optimal parameter values.

## Previously omitted games

| Original reason(s) | New eligible games |
|---|---|
| Substitute identity unverified | 467 |
| Newly recovered dated lineup | 40 |

No originally eligible source ID disappeared. Each recovered game retains one stable source identifier.

## Forward prediction on the identical original held-out games

| Model | Games | Old Brier | Revised Brier |
|---|---|---|---|
| Current | 703 | 0.238 | 0.229 |
| Career | 703 | 0.238 | 0.229 |
| Team Elo | 703 | 0.241 | 0.234 |

Revised forecasts can use newly verified games from earlier dates. Both versions exclude all results from the predicted date.

## Uncertainty at last play and publication

| Source | Player | Last played | Current SD at last play | Current SD at cutoff | Career SD |
|---|---|---|---|---|---|
| Original | Dan Knapchuck | 2025-11-23 | 207.009 | 231.912 | 190.846 |
| Original | Matthew Fodera | 2026-11-30 | 183.394 | 183.845 | 144.942 |
| Revised | Dan Knapchuck | 2025-11-23 | 178.656 | 206.028 | 168.898 |
| Revised | Matthew Fodera | 2026-11-30 | 166.048 | 166.546 | 125.240 |

Later games can update correlated skills and offset some of the increase in Current uncertainty during inactivity.

## Matthew minus Dan

| Source | Model | Raw gap | Lower-SD advantage in rank score | Rank-score gap | Model SD of raw difference |
|---|---|---|---|---|---|
| Original | Current | 61.942 | 48.066 | 110.009 | 277.606 |
| Original | Career | 30.958 | 45.904 | 76.862 | 220.095 |
| Revised | Current | -38.883 | 39.481 | 0.599 | 252.929 |
| Revised | Career | -87.625 | 43.658 | -43.966 | 197.003 |

The uncertainty of their difference includes cross-player covariance. A difference smaller than one model SD offers little support for a definitive ordering. Only eligible players receive official positions.

## Shared January tournament

| Source | Relationship | Unique games | Dan wins/played | Matthew wins/played |
|---|---|---|---|---|
| Original | Same team | 2 | 0/2 | 0/2 |
| Original | Opponents | 4 | 3/4 | 1/4 |
| Original | Separate games | 16 | 7/8 | 7/8 |
| Revised | Same team | 2 | 0/2 | 0/2 |
| Revised | Opponents | 4 | 3/4 | 1/4 |
| Revised | Separate games | 16 | 7/8 | 7/8 |

## Counterfactual with Dan's exact original record

| Schedule | Games | Raw Current | SD | Raw Career | SD |
|---|---|---|---|---|---|
| Original | 34 | 1934.297 | 231.912 | 1905.068 | 190.846 |
| Synthetic tripling | 102 | 2013.958 | 219.337 | 1985.918 | 177.558 |

Only this in-memory experiment deliberately repeats Dan’s original 34 scorelines twice on their original dates, with the same teammates and opponents. It holds his win rate, average score, lineup mix and dates exactly constant. Repetition changes the evidence for everyone on those sides as well as the session discount. This tests sensitivity to an identical mix, not what would have happened if either person had actually played more.

## Identifiability and population accounting

| Source | Rated IDs | Lineup matrix rank | Unmeasured directions | Mean winning-side change/game | Mean losing-side change/game | Mean indirect change/game | Mean Current | Mean Career |
|---|---|---|---|---|---|---|---|---|
| Original | 100 | 99 | 1 | 50.224 | -51.133 | 1.301 | 1502.759 | 1500.000 |
| Revised | 103 | 102 | 1 | 42.993 | -43.742 | 0.974 | 1502.634 | 1500.000 |

One global location is always unidentified by opposing team averages. Other null directions are linear combinations of skills the recorded lineups cannot distinguish. A neutral prior supplies their scale; an individual player’s raw estimate is not directly observed.

## Current update by reliability before the result

| Pregame status | Outcome | Player appearances | Mean direct WSR change | Median direct WSR change |
|---|---|---|---|---|
| Established | Loss | 2390 | -10.146 | -9.415 |
| Established | Win | 2515 | 9.982 | 9.371 |
| Provisional or new | Loss | 1847 | -15.527 | -15.388 |
| Provisional or new | Win | 1734 | 15.523 | 15.732 |
