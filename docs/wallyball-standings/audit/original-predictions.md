# original · forward validation

Expanding training window. Each complete date is held out from its own fit. Current forecasts use the prior evening's state, career is re-optimized before each held-out date, and basic team Elo uses K=24 with 1500 initialization and simultaneous daily updates. Unknown entrants start at 1500. Accuracy gives half credit to 50/50 calls.

## Pre-date forecasts

| Model | Stratum | Games | Accuracy | Brier | Log loss | Mean forecast | Wins observed |
|---|---|---|---|---|---|---|---|
| Current | All | 703 | 0.612 | 0.238 | 0.670 | 0.503 | 0.492 |
| Current | Event 419 Tournament | 20 | 0.600 | 0.235 | 0.663 | 0.476 | 0.500 |
| Current | Event Advanced 3s Tourney Jan 2025 | 28 | 0.429 | 0.254 | 0.700 | 0.498 | 0.429 |
| Current | Event WW Fall 2025 | 219 | 0.598 | 0.246 | 0.685 | 0.473 | 0.457 |
| Current | Event WW Winter 2025 | 150 | 0.563 | 0.242 | 0.676 | 0.486 | 0.400 |
| Current | Event WW Winter 2026 | 219 | 0.676 | 0.232 | 0.660 | 0.541 | 0.584 |
| Current | Event Wallyball Unicorn Tournament | 67 | 0.642 | 0.219 | 0.629 | 0.521 | 0.537 |
| Current | Format King Queen | 588 | 0.618 | 0.240 | 0.674 | 0.502 | 0.490 |
| Current | Format Tournaments | 115 | 0.583 | 0.230 | 0.652 | 0.508 | 0.504 |
| Current | Min prior games 0 | 272 | 0.564 | 0.247 | 0.689 | 0.496 | 0.504 |
| Current | Min prior games 1–19 | 257 | 0.638 | 0.233 | 0.661 | 0.494 | 0.420 |
| Current | Min prior games 20+ | 174 | 0.649 | 0.231 | 0.654 | 0.526 | 0.580 |
| Current | Side B pregame WSR 1450–1550 | 417 | 0.596 | 0.236 | 0.665 | 0.502 | 0.460 |
| Current | Side B pregame WSR <1450 | 125 | 0.688 | 0.234 | 0.666 | 0.649 | 0.688 |
| Current | Side B pregame WSR >1550 | 161 | 0.596 | 0.246 | 0.687 | 0.390 | 0.422 |
| Current | Target unknown | 703 | 0.612 | 0.238 | 0.670 | 0.503 | 0.492 |
| Current | Year 2025 | 484 | 0.584 | 0.241 | 0.675 | 0.485 | 0.450 |
| Current | Year 2026 | 219 | 0.676 | 0.232 | 0.660 | 0.541 | 0.584 |
| Current | P [0.00,0.35) | 49 | 0.612 | 0.254 | 0.708 | 0.302 | 0.388 |
| Current | P [0.35,0.45) | 163 | 0.656 | 0.231 | 0.654 | 0.395 | 0.344 |
| Current | P [0.45,0.55) | 272 | 0.553 | 0.246 | 0.686 | 0.497 | 0.471 |
| Current | P [0.55,0.65) | 142 | 0.641 | 0.232 | 0.656 | 0.598 | 0.641 |
| Current | P [0.65,1.00) | 77 | 0.675 | 0.228 | 0.653 | 0.701 | 0.675 |
| Career | All | 703 | 0.612 | 0.238 | 0.670 | 0.503 | 0.492 |
| Career | Event 419 Tournament | 20 | 0.600 | 0.235 | 0.662 | 0.475 | 0.500 |
| Career | Event Advanced 3s Tourney Jan 2025 | 28 | 0.429 | 0.254 | 0.701 | 0.498 | 0.429 |
| Career | Event WW Fall 2025 | 219 | 0.598 | 0.246 | 0.686 | 0.472 | 0.457 |
| Career | Event WW Winter 2025 | 150 | 0.563 | 0.242 | 0.676 | 0.485 | 0.400 |
| Career | Event WW Winter 2026 | 219 | 0.676 | 0.232 | 0.660 | 0.543 | 0.584 |
| Career | Event Wallyball Unicorn Tournament | 67 | 0.642 | 0.218 | 0.628 | 0.521 | 0.537 |
| Career | Format King Queen | 588 | 0.618 | 0.240 | 0.674 | 0.502 | 0.490 |
| Career | Format Tournaments | 115 | 0.583 | 0.230 | 0.652 | 0.508 | 0.504 |
| Career | Min prior games 0 | 272 | 0.564 | 0.247 | 0.689 | 0.496 | 0.504 |
| Career | Min prior games 1–19 | 257 | 0.638 | 0.233 | 0.660 | 0.493 | 0.420 |
| Career | Min prior games 20+ | 174 | 0.649 | 0.231 | 0.655 | 0.528 | 0.580 |
| Career | Side B pregame WSR 1450–1550 | 417 | 0.596 | 0.236 | 0.664 | 0.502 | 0.460 |
| Career | Side B pregame WSR <1450 | 125 | 0.688 | 0.234 | 0.666 | 0.651 | 0.688 |
| Career | Side B pregame WSR >1550 | 161 | 0.596 | 0.246 | 0.688 | 0.389 | 0.422 |
| Career | Target unknown | 703 | 0.612 | 0.238 | 0.670 | 0.503 | 0.492 |
| Career | Year 2025 | 484 | 0.584 | 0.241 | 0.675 | 0.485 | 0.450 |
| Career | Year 2026 | 219 | 0.676 | 0.232 | 0.660 | 0.543 | 0.584 |
| Career | P [0.00,0.35) | 69 | 0.609 | 0.250 | 0.698 | 0.316 | 0.391 |
| Career | P [0.35,0.45) | 160 | 0.650 | 0.232 | 0.656 | 0.406 | 0.350 |
| Career | P [0.45,0.55) | 235 | 0.564 | 0.245 | 0.684 | 0.495 | 0.472 |
| Career | P [0.55,0.65) | 162 | 0.623 | 0.232 | 0.656 | 0.594 | 0.623 |
| Career | P [0.65,1.00) | 77 | 0.662 | 0.233 | 0.664 | 0.703 | 0.662 |
| Team Elo | All | 703 | 0.581 | 0.241 | 0.676 | 0.501 | 0.492 |
| Team Elo | Event 419 Tournament | 20 | 0.600 | 0.239 | 0.670 | 0.476 | 0.500 |
| Team Elo | Event Advanced 3s Tourney Jan 2025 | 28 | 0.429 | 0.253 | 0.698 | 0.499 | 0.429 |
| Team Elo | Event WW Fall 2025 | 219 | 0.580 | 0.247 | 0.688 | 0.477 | 0.457 |
| Team Elo | Event WW Winter 2025 | 150 | 0.563 | 0.241 | 0.676 | 0.489 | 0.400 |
| Team Elo | Event WW Winter 2026 | 219 | 0.584 | 0.238 | 0.670 | 0.533 | 0.584 |
| Team Elo | Event Wallyball Unicorn Tournament | 67 | 0.672 | 0.228 | 0.648 | 0.513 | 0.537 |
| Team Elo | Format King Queen | 588 | 0.577 | 0.242 | 0.678 | 0.501 | 0.490 |
| Team Elo | Format Tournaments | 115 | 0.600 | 0.236 | 0.664 | 0.503 | 0.504 |
| Team Elo | Min prior games 0 | 272 | 0.579 | 0.248 | 0.689 | 0.495 | 0.504 |
| Team Elo | Min prior games 1–19 | 257 | 0.603 | 0.235 | 0.665 | 0.493 | 0.420 |
| Team Elo | Min prior games 20+ | 174 | 0.552 | 0.239 | 0.671 | 0.524 | 0.580 |
| Team Elo | Side B pregame WSR 1450–1550 | 417 | 0.546 | 0.242 | 0.677 | 0.501 | 0.460 |
| Team Elo | Side B pregame WSR <1450 | 125 | 0.688 | 0.236 | 0.667 | 0.616 | 0.688 |
| Team Elo | Side B pregame WSR >1550 | 161 | 0.590 | 0.242 | 0.678 | 0.412 | 0.422 |
| Team Elo | Target unknown | 703 | 0.581 | 0.241 | 0.676 | 0.501 | 0.492 |
| Team Elo | Year 2025 | 484 | 0.580 | 0.243 | 0.678 | 0.487 | 0.450 |
| Team Elo | Year 2026 | 219 | 0.584 | 0.238 | 0.670 | 0.533 | 0.584 |
| Team Elo | P [0.00,0.35) | 22 | 0.409 | 0.317 | 0.836 | 0.323 | 0.591 |
| Team Elo | P [0.35,0.45) | 159 | 0.686 | 0.223 | 0.638 | 0.405 | 0.314 |
| Team Elo | P [0.45,0.55) | 337 | 0.515 | 0.249 | 0.690 | 0.494 | 0.493 |
| Team Elo | P [0.55,0.65) | 137 | 0.620 | 0.232 | 0.657 | 0.598 | 0.620 |
| Team Elo | P [0.65,1.00) | 48 | 0.667 | 0.239 | 0.678 | 0.678 | 0.667 |
| Neutral | All | 703 | 0.500 | 0.250 | 0.693 | 0.500 | 0.492 |
| Neutral | Event 419 Tournament | 20 | 0.500 | 0.250 | 0.693 | 0.500 | 0.500 |
| Neutral | Event Advanced 3s Tourney Jan 2025 | 28 | 0.500 | 0.250 | 0.693 | 0.500 | 0.429 |
| Neutral | Event WW Fall 2025 | 219 | 0.500 | 0.250 | 0.693 | 0.500 | 0.457 |
| Neutral | Event WW Winter 2025 | 150 | 0.500 | 0.250 | 0.693 | 0.500 | 0.400 |
| Neutral | Event WW Winter 2026 | 219 | 0.500 | 0.250 | 0.693 | 0.500 | 0.584 |
| Neutral | Event Wallyball Unicorn Tournament | 67 | 0.500 | 0.250 | 0.693 | 0.500 | 0.537 |
| Neutral | Format King Queen | 588 | 0.500 | 0.250 | 0.693 | 0.500 | 0.490 |
| Neutral | Format Tournaments | 115 | 0.500 | 0.250 | 0.693 | 0.500 | 0.504 |
| Neutral | Min prior games 0 | 272 | 0.500 | 0.250 | 0.693 | 0.500 | 0.504 |
| Neutral | Min prior games 1–19 | 257 | 0.500 | 0.250 | 0.693 | 0.500 | 0.420 |
| Neutral | Min prior games 20+ | 174 | 0.500 | 0.250 | 0.693 | 0.500 | 0.580 |
| Neutral | Side B pregame WSR 1450–1550 | 417 | 0.500 | 0.250 | 0.693 | 0.500 | 0.460 |
| Neutral | Side B pregame WSR <1450 | 125 | 0.500 | 0.250 | 0.693 | 0.500 | 0.688 |
| Neutral | Side B pregame WSR >1550 | 161 | 0.500 | 0.250 | 0.693 | 0.500 | 0.422 |
| Neutral | Target unknown | 703 | 0.500 | 0.250 | 0.693 | 0.500 | 0.492 |
| Neutral | Year 2025 | 484 | 0.500 | 0.250 | 0.693 | 0.500 | 0.450 |
| Neutral | Year 2026 | 219 | 0.500 | 0.250 | 0.693 | 0.500 | 0.584 |
| Neutral | P [0.45,0.55) | 703 | 0.500 | 0.250 | 0.693 | 0.500 | 0.492 |

## Paired Brier difference vs basic Elo, bootstrap by whole date

| Model | Dates | Difference | 2.5% | 97.5% |
|---|---|---|---|---|
| Current | 33 | -0.003 | -0.006 | 0.000 |
| Career | 33 | -0.003 | -0.006 | 0.001 |
| Team Elo | 33 | 0.000 | 0.000 | 0.000 |
| Neutral | 33 | 0.009 | -0.002 | 0.019 |

All date blocks are reused in this descriptive uncertainty calculation. Seasonal dependence can make the interval optimistic. Held-out predictions use no same-day scores; forecast bins and thresholds were fixed in advance of measuring these tables.
