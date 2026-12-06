# revised · forward validation

Expanding training window. Each complete date is held out from its own fit. Current forecasts use the prior evening's state, career is re-optimized before each held-out date, and basic team Elo uses K=24 with 1500 initialization and simultaneous daily updates. Unknown entrants start at 1500. Accuracy gives half credit to 50/50 calls.

## Pre-date forecasts

| Model | Stratum | Games | Accuracy | Brier | Log loss | Mean forecast | Wins observed |
|---|---|---|---|---|---|---|---|
| Current | All | 1210 | 0.633 | 0.223 | 0.636 | 0.493 | 0.498 |
| Current | Event 419 Tournament | 20 | 0.600 | 0.224 | 0.639 | 0.474 | 0.500 |
| Current | Event Advanced 3s Tourney Jan 2025 | 28 | 0.536 | 0.244 | 0.681 | 0.485 | 0.429 |
| Current | Event WW Fall 2025 | 358 | 0.665 | 0.222 | 0.634 | 0.476 | 0.475 |
| Current | Event WW Winter 2025 | 339 | 0.615 | 0.229 | 0.649 | 0.479 | 0.448 |
| Current | Event WW Winter 2026 | 398 | 0.628 | 0.218 | 0.624 | 0.516 | 0.560 |
| Current | Event Wallyball Unicorn Tournament | 67 | 0.642 | 0.221 | 0.632 | 0.534 | 0.537 |
| Current | Format King Queen | 1095 | 0.636 | 0.223 | 0.635 | 0.491 | 0.498 |
| Current | Format Tournaments | 115 | 0.609 | 0.227 | 0.645 | 0.512 | 0.504 |
| Current | Min prior games 0 | 213 | 0.627 | 0.229 | 0.650 | 0.512 | 0.479 |
| Current | Min prior games 1–19 | 335 | 0.597 | 0.235 | 0.661 | 0.470 | 0.504 |
| Current | Min prior games 20+ | 662 | 0.654 | 0.215 | 0.619 | 0.499 | 0.502 |
| Current | Side B pregame WSR 1450–1550 | 583 | 0.574 | 0.244 | 0.681 | 0.493 | 0.496 |
| Current | Side B pregame WSR <1450 | 301 | 0.694 | 0.206 | 0.599 | 0.626 | 0.658 |
| Current | Side B pregame WSR >1550 | 326 | 0.684 | 0.202 | 0.590 | 0.371 | 0.356 |
| Current | Target unknown | 1210 | 0.633 | 0.223 | 0.636 | 0.493 | 0.498 |
| Current | Year 2025 | 812 | 0.636 | 0.226 | 0.642 | 0.482 | 0.468 |
| Current | Year 2026 | 398 | 0.628 | 0.218 | 0.624 | 0.516 | 0.560 |
| Current | P [0.00,0.35) | 193 | 0.772 | 0.174 | 0.528 | 0.270 | 0.228 |
| Current | P [0.35,0.45) | 256 | 0.578 | 0.248 | 0.688 | 0.407 | 0.422 |
| Current | P [0.45,0.55) | 358 | 0.510 | 0.250 | 0.694 | 0.494 | 0.458 |
| Current | P [0.55,0.65) | 224 | 0.696 | 0.222 | 0.637 | 0.599 | 0.696 |
| Current | P [0.65,1.00) | 179 | 0.732 | 0.188 | 0.560 | 0.724 | 0.732 |
| Career | All | 1210 | 0.633 | 0.223 | 0.636 | 0.493 | 0.498 |
| Career | Event 419 Tournament | 20 | 0.600 | 0.225 | 0.640 | 0.474 | 0.500 |
| Career | Event Advanced 3s Tourney Jan 2025 | 28 | 0.536 | 0.244 | 0.681 | 0.484 | 0.429 |
| Career | Event WW Fall 2025 | 358 | 0.668 | 0.222 | 0.633 | 0.475 | 0.475 |
| Career | Event WW Winter 2025 | 339 | 0.609 | 0.229 | 0.649 | 0.479 | 0.448 |
| Career | Event WW Winter 2026 | 398 | 0.636 | 0.219 | 0.626 | 0.515 | 0.560 |
| Career | Event Wallyball Unicorn Tournament | 67 | 0.612 | 0.220 | 0.631 | 0.534 | 0.537 |
| Career | Format King Queen | 1095 | 0.638 | 0.223 | 0.635 | 0.491 | 0.498 |
| Career | Format Tournaments | 115 | 0.591 | 0.227 | 0.645 | 0.512 | 0.504 |
| Career | Min prior games 0 | 213 | 0.617 | 0.228 | 0.648 | 0.512 | 0.479 |
| Career | Min prior games 1–19 | 335 | 0.594 | 0.236 | 0.662 | 0.470 | 0.504 |
| Career | Min prior games 20+ | 662 | 0.659 | 0.216 | 0.619 | 0.498 | 0.502 |
| Career | Side B pregame WSR 1450–1550 | 583 | 0.570 | 0.244 | 0.683 | 0.493 | 0.496 |
| Career | Side B pregame WSR <1450 | 301 | 0.704 | 0.205 | 0.597 | 0.627 | 0.658 |
| Career | Side B pregame WSR >1550 | 326 | 0.681 | 0.203 | 0.590 | 0.368 | 0.356 |
| Career | Target unknown | 1210 | 0.633 | 0.223 | 0.636 | 0.493 | 0.498 |
| Career | Year 2025 | 812 | 0.632 | 0.225 | 0.641 | 0.482 | 0.468 |
| Career | Year 2026 | 398 | 0.636 | 0.219 | 0.626 | 0.515 | 0.560 |
| Career | P [0.00,0.35) | 188 | 0.777 | 0.172 | 0.525 | 0.264 | 0.223 |
| Career | P [0.35,0.45) | 276 | 0.558 | 0.250 | 0.694 | 0.406 | 0.442 |
| Career | P [0.45,0.55) | 341 | 0.535 | 0.248 | 0.689 | 0.496 | 0.455 |
| Career | P [0.55,0.65) | 224 | 0.656 | 0.230 | 0.653 | 0.599 | 0.656 |
| Career | P [0.65,1.00) | 181 | 0.757 | 0.181 | 0.544 | 0.726 | 0.757 |
| Team Elo | All | 1210 | 0.617 | 0.230 | 0.651 | 0.496 | 0.498 |
| Team Elo | Event 419 Tournament | 20 | 0.600 | 0.231 | 0.652 | 0.472 | 0.500 |
| Team Elo | Event Advanced 3s Tourney Jan 2025 | 28 | 0.536 | 0.246 | 0.684 | 0.489 | 0.429 |
| Team Elo | Event WW Fall 2025 | 358 | 0.637 | 0.228 | 0.648 | 0.478 | 0.475 |
| Team Elo | Event WW Winter 2025 | 339 | 0.596 | 0.232 | 0.655 | 0.484 | 0.448 |
| Team Elo | Event WW Winter 2026 | 398 | 0.626 | 0.228 | 0.647 | 0.520 | 0.560 |
| Team Elo | Event Wallyball Unicorn Tournament | 67 | 0.612 | 0.228 | 0.648 | 0.522 | 0.537 |
| Team Elo | Format King Queen | 1095 | 0.620 | 0.229 | 0.650 | 0.495 | 0.498 |
| Team Elo | Format Tournaments | 115 | 0.591 | 0.233 | 0.657 | 0.505 | 0.504 |
| Team Elo | Min prior games 0 | 213 | 0.617 | 0.234 | 0.661 | 0.509 | 0.479 |
| Team Elo | Min prior games 1–19 | 335 | 0.590 | 0.241 | 0.675 | 0.474 | 0.504 |
| Team Elo | Min prior games 20+ | 662 | 0.631 | 0.222 | 0.635 | 0.503 | 0.502 |
| Team Elo | Side B pregame WSR 1450–1550 | 583 | 0.552 | 0.247 | 0.688 | 0.498 | 0.496 |
| Team Elo | Side B pregame WSR <1450 | 301 | 0.704 | 0.213 | 0.617 | 0.601 | 0.658 |
| Team Elo | Side B pregame WSR >1550 | 326 | 0.653 | 0.214 | 0.615 | 0.395 | 0.356 |
| Team Elo | Target unknown | 1210 | 0.617 | 0.230 | 0.651 | 0.496 | 0.498 |
| Team Elo | Year 2025 | 812 | 0.613 | 0.230 | 0.652 | 0.484 | 0.468 |
| Team Elo | Year 2026 | 398 | 0.626 | 0.228 | 0.647 | 0.520 | 0.560 |
| Team Elo | P [0.00,0.35) | 144 | 0.722 | 0.195 | 0.577 | 0.287 | 0.278 |
| Team Elo | P [0.35,0.45) | 252 | 0.607 | 0.237 | 0.667 | 0.405 | 0.393 |
| Team Elo | P [0.45,0.55) | 444 | 0.536 | 0.248 | 0.689 | 0.497 | 0.477 |
| Team Elo | P [0.55,0.65) | 245 | 0.629 | 0.232 | 0.657 | 0.603 | 0.629 |
| Team Elo | P [0.65,1.00) | 125 | 0.784 | 0.182 | 0.552 | 0.708 | 0.784 |
| Neutral | All | 1210 | 0.500 | 0.250 | 0.693 | 0.500 | 0.498 |
| Neutral | Event 419 Tournament | 20 | 0.500 | 0.250 | 0.693 | 0.500 | 0.500 |
| Neutral | Event Advanced 3s Tourney Jan 2025 | 28 | 0.500 | 0.250 | 0.693 | 0.500 | 0.429 |
| Neutral | Event WW Fall 2025 | 358 | 0.500 | 0.250 | 0.693 | 0.500 | 0.475 |
| Neutral | Event WW Winter 2025 | 339 | 0.500 | 0.250 | 0.693 | 0.500 | 0.448 |
| Neutral | Event WW Winter 2026 | 398 | 0.500 | 0.250 | 0.693 | 0.500 | 0.560 |
| Neutral | Event Wallyball Unicorn Tournament | 67 | 0.500 | 0.250 | 0.693 | 0.500 | 0.537 |
| Neutral | Format King Queen | 1095 | 0.500 | 0.250 | 0.693 | 0.500 | 0.498 |
| Neutral | Format Tournaments | 115 | 0.500 | 0.250 | 0.693 | 0.500 | 0.504 |
| Neutral | Min prior games 0 | 213 | 0.500 | 0.250 | 0.693 | 0.500 | 0.479 |
| Neutral | Min prior games 1–19 | 335 | 0.500 | 0.250 | 0.693 | 0.500 | 0.504 |
| Neutral | Min prior games 20+ | 662 | 0.500 | 0.250 | 0.693 | 0.500 | 0.502 |
| Neutral | Side B pregame WSR 1450–1550 | 583 | 0.500 | 0.250 | 0.693 | 0.500 | 0.496 |
| Neutral | Side B pregame WSR <1450 | 301 | 0.500 | 0.250 | 0.693 | 0.500 | 0.658 |
| Neutral | Side B pregame WSR >1550 | 326 | 0.500 | 0.250 | 0.693 | 0.500 | 0.356 |
| Neutral | Target unknown | 1210 | 0.500 | 0.250 | 0.693 | 0.500 | 0.498 |
| Neutral | Year 2025 | 812 | 0.500 | 0.250 | 0.693 | 0.500 | 0.468 |
| Neutral | Year 2026 | 398 | 0.500 | 0.250 | 0.693 | 0.500 | 0.560 |
| Neutral | P [0.45,0.55) | 1210 | 0.500 | 0.250 | 0.693 | 0.500 | 0.498 |

## Paired Brier difference vs basic Elo, bootstrap by whole date

| Model | Dates | Difference | 2.5% | 97.5% |
|---|---|---|---|---|
| Current | 34 | -0.006 | -0.009 | -0.004 |
| Career | 34 | -0.006 | -0.009 | -0.003 |
| Team Elo | 34 | 0.000 | 0.000 | 0.000 |
| Neutral | 34 | 0.020 | 0.011 | 0.029 |

All date blocks are reused in this descriptive uncertainty calculation. Seasonal dependence can make the interval optimistic. Held-out predictions use no same-day scores; forecast bins and thresholds were fixed in advance of measuring these tables.
