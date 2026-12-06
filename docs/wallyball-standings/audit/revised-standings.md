# revised · volume, rankings and source audit

Run 3, WSR-1.1, cutoff 2026-12-05, 1210 eligible games, 103 rated players. Independent matrix solves and static likelihood optimization reproduce every published raw estimate and SD within 0.001 WSR. Maximum saved pregame probability difference 5.00e-16.

## Games played correlations

| Model | Group | Variable | N | Pearson | Spearman |
|---|---|---|---|---|---|
| Current | All | raw | 103 | 0.108 | 0.015 |
| Current | All | conservative | 103 | 0.266 | 0.188 |
| Current | All | rank | 58 | -0.186 | -0.147 |
| Current | All | sd | 103 | -0.940 | -0.980 |
| Current | All | gain | 103 | 0.108 | 0.015 |
| Current | All | win | 103 | 0.205 | 0.169 |
| Current | All | opponent | 103 | 0.326 | 0.331 |
| Current | All | teammate | 103 | 0.214 | 0.222 |
| Current | All | margin | 103 | 0.224 | 0.166 |
| Current | Established | raw | 58 | 0.158 | 0.101 |
| Current | Established | conservative | 58 | 0.193 | 0.147 |
| Current | Established | rank | 58 | -0.186 | -0.147 |
| Current | Established | sd | 58 | -0.915 | -0.937 |
| Current | Established | gain | 58 | 0.158 | 0.101 |
| Current | Established | win | 58 | 0.149 | 0.140 |
| Current | Established | opponent | 58 | 0.014 | 0.023 |
| Current | Established | teammate | 58 | -0.054 | -0.081 |
| Current | Established | margin | 58 | 0.108 | 0.105 |
| Current | Provisional | raw | 45 | 0.146 | 0.072 |
| Current | Provisional | conservative | 45 | 0.255 | 0.156 |
| Current | Provisional | rank | 0 | — | — |
| Current | Provisional | sd | 45 | -0.886 | -0.894 |
| Current | Provisional | gain | 45 | 0.146 | 0.072 |
| Current | Provisional | win | 45 | 0.256 | 0.184 |
| Current | Provisional | opponent | 45 | 0.396 | 0.346 |
| Current | Provisional | teammate | 45 | 0.307 | 0.199 |
| Current | Provisional | margin | 45 | 0.262 | 0.184 |
| Career | All | raw | 103 | 0.111 | 0.015 |
| Career | All | conservative | 103 | 0.274 | 0.218 |
| Career | All | rank | 79 | -0.214 | -0.195 |
| Career | All | sd | 103 | -0.961 | -0.992 |
| Career | All | gain | 103 | 0.111 | 0.015 |
| Career | All | win | 103 | 0.205 | 0.169 |
| Career | All | opponent | 103 | 0.326 | 0.331 |
| Career | All | teammate | 103 | 0.214 | 0.222 |
| Career | All | margin | 103 | 0.224 | 0.166 |
| Career | Established | raw | 79 | 0.131 | 0.089 |
| Career | Established | conservative | 79 | 0.225 | 0.195 |
| Career | Established | rank | 79 | -0.214 | -0.195 |
| Career | Established | sd | 79 | -0.971 | -0.987 |
| Career | Established | gain | 79 | 0.131 | 0.089 |
| Career | Established | win | 79 | 0.150 | 0.155 |
| Career | Established | opponent | 79 | 0.036 | 0.108 |
| Career | Established | teammate | 79 | 0.002 | 0.029 |
| Career | Established | margin | 79 | 0.159 | 0.143 |
| Career | Provisional | raw | 24 | 0.510 | 0.256 |
| Career | Provisional | conservative | 24 | 0.580 | 0.316 |
| Career | Provisional | rank | 0 | — | — |
| Career | Provisional | sd | 24 | -0.876 | -0.794 |
| Career | Provisional | gain | 24 | 0.510 | 0.256 |
| Career | Provisional | win | 24 | 0.442 | 0.289 |
| Career | Provisional | opponent | 24 | 0.177 | 0.156 |
| Career | Provisional | teammate | 24 | -0.235 | -0.354 |
| Career | Provisional | margin | 24 | 0.486 | 0.313 |

Rank 1 is best. Only officially ranked players enter the rank correlation. Net gain is raw WSR minus the same 1500 prior for everyone. Opposition and teammate ratings use the common pre-date Current estimates with the player excluded from their teammate average.

## Raw skill distributions

| Model | Group | Games | N | Mean | Min | Q1 | Median | Q3 | Max |
|---|---|---|---|---|---|---|---|---|---|
| Current | All | 1–9 | 4 | 1436.393 | 1354.692 | 1400.761 | 1425.591 | 1461.223 | 1539.698 |
| Current | All | 10–24 | 18 | 1483.211 | 1310.521 | 1448.456 | 1490.567 | 1511.822 | 1628.213 |
| Current | All | 25–49 | 14 | 1503.189 | 1289.693 | 1383.238 | 1504.999 | 1629.132 | 1720.121 |
| Current | All | 50–99 | 26 | 1489.279 | 1127.682 | 1292.589 | 1524.463 | 1596.674 | 2167.233 |
| Current | All | 100–199 | 41 | 1525.904 | 1225.313 | 1327.207 | 1457.522 | 1720.715 | 2144.761 |
| Current | All | 200+ | 0 | — | — | — | — | — | — |
| Current | Established | 1–9 | 0 | — | — | — | — | — | — |
| Current | Established | 10–24 | 0 | — | — | — | — | — | — |
| Current | Established | 25–49 | 0 | — | — | — | — | — | — |
| Current | Established | 50–99 | 17 | 1469.983 | 1127.682 | 1333.501 | 1521.058 | 1563.041 | 1910.990 |
| Current | Established | 100–199 | 41 | 1525.904 | 1225.313 | 1327.207 | 1457.522 | 1720.715 | 2144.761 |
| Current | Established | 200+ | 0 | — | — | — | — | — | — |
| Current | Provisional | 1–9 | 4 | 1436.393 | 1354.692 | 1400.761 | 1425.591 | 1461.223 | 1539.698 |
| Current | Provisional | 10–24 | 18 | 1483.211 | 1310.521 | 1448.456 | 1490.567 | 1511.822 | 1628.213 |
| Current | Provisional | 25–49 | 14 | 1503.189 | 1289.693 | 1383.238 | 1504.999 | 1629.132 | 1720.121 |
| Current | Provisional | 50–99 | 9 | 1525.726 | 1142.895 | 1276.215 | 1527.868 | 1624.346 | 2167.233 |
| Current | Provisional | 100–199 | 0 | — | — | — | — | — | — |
| Current | Provisional | 200+ | 0 | — | — | — | — | — | — |
| Career | All | 1–9 | 4 | 1432.601 | 1339.234 | 1390.888 | 1423.204 | 1464.917 | 1544.761 |
| Career | All | 10–24 | 18 | 1481.204 | 1316.093 | 1442.945 | 1489.596 | 1512.539 | 1631.029 |
| Career | All | 25–49 | 14 | 1505.817 | 1278.421 | 1395.972 | 1517.738 | 1628.320 | 1728.692 |
| Career | All | 50–99 | 26 | 1483.634 | 1135.935 | 1309.658 | 1503.653 | 1584.365 | 2143.892 |
| Career | All | 100–199 | 41 | 1523.220 | 1208.208 | 1320.504 | 1430.174 | 1689.909 | 2127.144 |
| Career | All | 200+ | 0 | — | — | — | — | — | — |
| Career | Established | 1–9 | 0 | — | — | — | — | — | — |
| Career | Established | 10–24 | 0 | — | — | — | — | — | — |
| Career | Established | 25–49 | 12 | 1471.181 | 1278.421 | 1375.690 | 1492.732 | 1582.897 | 1654.951 |
| Career | Established | 50–99 | 26 | 1483.634 | 1135.935 | 1309.658 | 1503.653 | 1584.365 | 2143.892 |
| Career | Established | 100–199 | 41 | 1523.220 | 1208.208 | 1320.504 | 1430.174 | 1689.909 | 2127.144 |
| Career | Established | 200+ | 0 | — | — | — | — | — | — |
| Career | Provisional | 1–9 | 4 | 1432.601 | 1339.234 | 1390.888 | 1423.204 | 1464.917 | 1544.761 |
| Career | Provisional | 10–24 | 18 | 1481.204 | 1316.093 | 1442.945 | 1489.596 | 1512.539 | 1631.029 |
| Career | Provisional | 25–49 | 2 | 1713.632 | 1698.572 | 1706.102 | 1713.632 | 1721.162 | 1728.692 |
| Career | Provisional | 50–99 | 0 | — | — | — | — | — | — |
| Career | Provisional | 100–199 | 0 | — | — | — | — | — | — |
| Career | Provisional | 200+ | 0 | — | — | — | — | — | — |

## Descriptive cross-sectional adjustment

| Model | Group | Players | WSR per doubling of games | Partial r | Residual RMS |
|---|---|---|---|---|---|
| Current | All | 103 | -23.863 | -0.195 | 124.780 |
| Current | Established | 58 | 6.855 | 0.039 | 64.506 |
| Current | Provisional | 45 | -22.257 | -0.163 | 109.805 |
| Career | All | 103 | -24.510 | -0.207 | 119.852 |
| Career | Established | 79 | -8.191 | -0.077 | 72.989 |
| Career | Provisional | 24 | -3.223 | -0.028 | 57.382 |

OLS controls for win fraction, average margin, mean pre-date teammate and opponent strengths and tournament share. These are summaries of shared games; selection into tournaments, latent skill, eligibility and missing coverage confound comparisons. Coefficients are descriptive rather than causal.

## First 20 official positions

| Model | Rank | Player | ID | Raw | Rank score | SD | Games | W–L | Win % | Margin | Opp WSR | Mate WSR | Pregame P | Opponents | Teammates | Dates | Formats | Recent evidence |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Current | 1 | Dave Kelly | 4166 | 2144.761 | 1974.264 | 170.496 | 133 | 95–38 | 71.429 | 3.669 | 1514.811 | 1463.451 | 0.578 | 57 | 53 | 22 | King Queen, Tournaments | 20.536 |
| Current | 2 | Matthew Fodera | 4171 | 2128.350 | 1961.804 | 166.546 | 159 | 111–48 | 69.811 | 3.138 | 1504.662 | 1452.748 | 0.549 | 66 | 56 | 29 | King Queen, Tournaments | 58.950 |
| Current | 3 | Jesse Long | 4101 | 1985.205 | 1816.214 | 168.991 | 149 | 100–49 | 67.114 | 2.725 | 1502.801 | 1471.241 | 0.570 | 63 | 47 | 27 | King Queen, Tournaments | 71.498 |
| Current | 4 | Chris Runde | 4040 | 1954.437 | 1778.553 | 175.884 | 134 | 88–46 | 65.672 | 2.709 | 1526.462 | 1514.077 | 0.578 | 52 | 44 | 26 | King Queen | 25.388 |
| Current | 5 | Michael Hensley | 6299 | 1910.990 | 1722.854 | 188.136 | 75 | 52–23 | 69.333 | 3.200 | 1500.449 | 1468.323 | 0.513 | 32 | 32 | 15 | King Queen | 38.351 |
| Current | 6 | Andrea Denis | 4213 | 1891.253 | 1710.037 | 181.217 | 104 | 74–30 | 71.154 | 3.087 | 1485.572 | 1519.165 | 0.599 | 45 | 32 | 21 | King Queen | -1.310 |
| Current | 7 | Chris Allport | 1 | 1822.650 | 1660.497 | 162.153 | 188 | 112–76 | 59.574 | 2 | 1507.741 | 1483.676 | 0.550 | 67 | 62 | 33 | King Queen, Tournaments | 33.750 |
| Current | 8 | Megan Camargo | 5268 | 1816.129 | 1650.115 | 166.014 | 167 | 109–58 | 65.269 | 2.431 | 1505.354 | 1512.790 | 0.589 | 64 | 49 | 31 | King Queen, Tournaments | 38.173 |
| Current | 9 | Steve Woll | 4132 | 1792.568 | 1620.051 | 172.517 | 129 | 78–51 | 60.465 | 1.597 | 1486.724 | 1471.780 | 0.560 | 52 | 42 | 26 | King Queen | -64.842 |
| Current | 10 | Brett Wagner | 4172 | 1738.601 | 1571.986 | 166.615 | 145 | 81–64 | 55.862 | 1.193 | 1496.476 | 1510.285 | 0.532 | 53 | 49 | 28 | King Queen | 33.919 |
| Current | 11 | Devin June | 4095 | 1750.812 | 1571.269 | 179.543 | 84 | 40–44 | 47.619 | -0.488 | 1496.255 | 1421.843 | 0.438 | 40 | 28 | 16 | King Queen | 67.515 |
| Current | 12 | Nick Sienkiewicz | 4173 | 1731.050 | 1564.716 | 166.334 | 155 | 94–61 | 60.645 | 1.935 | 1530.541 | 1523.418 | 0.558 | 56 | 50 | 30 | King Queen | -0.042 |
| Current | 13 | Ali June | 4156 | 1720.715 | 1554.405 | 166.311 | 145 | 85–60 | 58.621 | 1.648 | 1516.006 | 1520.627 | 0.531 | 52 | 41 | 28 | King Queen | -43.524 |
| Current | 14 | Dale Halpin | 4056 | 1673.931 | 1502.601 | 171.330 | 133 | 63–70 | 47.368 | -0.707 | 1507.883 | 1458.894 | 0.436 | 57 | 47 | 25 | King Queen, Tournaments | 14.060 |
| Current | 15 | Thomas Oery | 6268 | 1656.497 | 1456.682 | 199.815 | 80 | 53–27 | 66.250 | 3.763 | 1518.902 | 1521.690 | 0.567 | 41 | 32 | 16 | King Queen | -40.679 |
| Current | 16 | Terry Schneff | 4133 | 1612.345 | 1436.803 | 175.541 | 128 | 68–60 | 53.125 | 0.453 | 1487.728 | 1482.776 | 0.508 | 54 | 52 | 21 | King Queen, Tournaments | -19.767 |
| Current | 17 | Kevin Nicholson | 4165 | 1573.537 | 1405.413 | 168.124 | 145 | 80–65 | 55.172 | 0.428 | 1468.371 | 1457.107 | 0.541 | 59 | 49 | 29 | King Queen | -21.225 |
| Current | 18 | Jonathan Zink | 4182 | 1571.027 | 1387.888 | 183.139 | 90 | 51–39 | 56.667 | 0.800 | 1514.055 | 1524.134 | 0.483 | 44 | 35 | 17 | King Queen | 57.287 |
| Current | 19 | Nick McConnell | 4148 | 1553.741 | 1381.002 | 172.739 | 135 | 68–67 | 50.370 | -0.452 | 1530.222 | 1530.880 | 0.517 | 50 | 46 | 27 | King Queen | -50.557 |
| Current | 20 | Laura Savage | 4153 | 1563.041 | 1373.443 | 189.598 | 84 | 42–42 | 50 | -0.167 | 1545.215 | 1528.821 | 0.483 | 46 | 39 | 16 | King Queen, Tournaments | 65.069 |
| Career | 1 | Dave Kelly | 4166 | 2127.144 | 1990.722 | 136.423 | 133 | 95–38 | 71.429 | 3.669 | 1514.811 | 1463.451 | 0.578 | 57 | 53 | 22 | King Queen, Tournaments | 29.459 |
| Career | 2 | Dan Knapchuck | 4199 | 2143.892 | 1974.994 | 168.898 | 59 | 49–10 | 83.051 | 4.898 | 1494.148 | 1468.982 | 0.569 | 29 | 26 | 10 | King Queen, Tournaments | 167.613 |
| Career | 3 | Matthew Fodera | 4171 | 2056.267 | 1931.028 | 125.240 | 159 | 111–48 | 69.811 | 3.138 | 1504.662 | 1452.748 | 0.549 | 66 | 56 | 29 | King Queen, Tournaments | 116.583 |
| Career | 4 | Jesse Long | 4101 | 1952.214 | 1821.689 | 130.525 | 149 | 100–49 | 67.114 | 2.725 | 1502.801 | 1471.241 | 0.570 | 63 | 47 | 27 | King Queen, Tournaments | 160.766 |
| Career | 5 | Chris Runde | 4040 | 1952.176 | 1814.287 | 137.889 | 134 | 88–46 | 65.672 | 2.709 | 1526.462 | 1514.077 | 0.578 | 52 | 44 | 26 | King Queen | -29.459 |
| Career | 6 | Andrea Denis | 4213 | 1881.019 | 1734.318 | 146.701 | 104 | 74–30 | 71.154 | 3.087 | 1485.572 | 1519.165 | 0.599 | 45 | 32 | 21 | King Queen | 29.459 |
| Career | 7 | Michael Hensley | 6299 | 1889.058 | 1732.166 | 156.892 | 75 | 52–23 | 69.333 | 3.200 | 1500.449 | 1468.323 | 0.513 | 32 | 32 | 15 | King Queen | 90.681 |
| Career | 8 | Chris Allport | 1 | 1844.254 | 1726.421 | 117.833 | 188 | 112–76 | 59.574 | 2 | 1507.741 | 1483.676 | 0.550 | 67 | 62 | 33 | King Queen, Tournaments | 78.672 |
| Career | 9 | Megan Camargo | 5268 | 1819.427 | 1693.487 | 125.940 | 167 | 109–58 | 65.269 | 2.431 | 1505.354 | 1512.790 | 0.589 | 64 | 49 | 31 | King Queen, Tournaments | 78.672 |
| Career | 10 | Steve Woll | 4132 | 1811.485 | 1679.357 | 132.128 | 129 | 78–51 | 60.465 | 1.597 | 1486.724 | 1471.780 | 0.560 | 52 | 42 | 26 | King Queen | -159.891 |
| Career | 11 | Stephanie Tabone | 4160 | 1822.811 | 1653.958 | 168.854 | 64 | 49–15 | 76.562 | 4.391 | 1520.437 | 1551.794 | 0.567 | 38 | 23 | 13 | King Queen | 73.975 |
| Career | 12 | Nick Sienkiewicz | 4173 | 1737.994 | 1612.334 | 125.660 | 155 | 94–61 | 60.645 | 1.935 | 1530.541 | 1523.418 | 0.558 | 56 | 50 | 30 | King Queen | 25.369 |
| Career | 13 | Ali June | 4156 | 1719.193 | 1591.659 | 127.534 | 145 | 85–60 | 58.621 | 1.648 | 1516.006 | 1520.627 | 0.531 | 52 | 41 | 28 | King Queen | -157.284 |
| Career | 14 | Brett Wagner | 4172 | 1689.909 | 1562.598 | 127.310 | 145 | 81–64 | 55.862 | 1.193 | 1496.476 | 1510.285 | 0.532 | 53 | 49 | 28 | King Queen | 90.681 |
| Career | 15 | Devin June | 4095 | 1706.677 | 1556.474 | 150.203 | 84 | 40–44 | 47.619 | -0.488 | 1496.255 | 1421.843 | 0.438 | 40 | 28 | 16 | King Queen | 157.284 |
| Career | 16 | Thomas Oery | 6268 | 1701.411 | 1538.998 | 162.414 | 80 | 53–27 | 66.250 | 3.763 | 1518.902 | 1521.690 | 0.567 | 41 | 32 | 16 | King Queen | -116.583 |
| Career | 17 | Dale Halpin | 4056 | 1629.534 | 1498.367 | 131.167 | 133 | 63–70 | 47.368 | -0.707 | 1507.883 | 1458.894 | 0.436 | 57 | 47 | 25 | King Queen, Tournaments | 25.369 |
| Career | 18 | Terry Schneff | 4133 | 1609.815 | 1471.614 | 138.200 | 128 | 68–60 | 53.125 | 0.453 | 1487.728 | 1482.776 | 0.508 | 54 | 52 | 21 | King Queen, Tournaments | -116.583 |
| Career | 19 | Kevin Nicholson | 4165 | 1595.562 | 1467.190 | 128.372 | 145 | 80–65 | 55.172 | 0.428 | 1468.371 | 1457.107 | 0.541 | 59 | 49 | 29 | King Queen | -59.004 |
| Career | 20 | Mark Adams | 4128 | 1654.951 | 1457.537 | 197.414 | 35 | 18–17 | 51.429 | 1.771 | 1481.559 | 1489.522 | 0.534 | 19 | 18 | 7 | King Queen | -93.964 |

Recent evidence uses the complete dates spanning the last five appearances. Current values include indirect updates. Career values decompose the final score equation and are not chronological changes.

## Historical period evidence for those positions

| Model | Player | Year | WSR units |
|---|---|---|---|
| Current | Dave Kelly | 2025 | 340.051 |
| Current | Dave Kelly | 2026 | 304.709 |
| Current | Matthew Fodera | 2025 | 416.768 |
| Current | Matthew Fodera | 2026 | 211.582 |
| Current | Jesse Long | 2025 | 397.253 |
| Current | Jesse Long | 2026 | 87.953 |
| Current | Chris Runde | 2025 | 388.433 |
| Current | Chris Runde | 2026 | 66.004 |
| Current | Michael Hensley | 2025 | 83.360 |
| Current | Michael Hensley | 2026 | 327.630 |
| Current | Andrea Denis | 2025 | 172.191 |
| Current | Andrea Denis | 2026 | 219.063 |
| Current | Chris Allport | 2025 | 333.021 |
| Current | Chris Allport | 2026 | -10.371 |
| Current | Megan Camargo | 2025 | 280.945 |
| Current | Megan Camargo | 2026 | 35.184 |
| Current | Steve Woll | 2025 | 276.606 |
| Current | Steve Woll | 2026 | 15.962 |
| Current | Brett Wagner | 2025 | 71.098 |
| Current | Brett Wagner | 2026 | 167.503 |
| Current | Devin June | 2025 | -253.847 |
| Current | Devin June | 2026 | 504.659 |
| Current | Nick Sienkiewicz | 2025 | 353.765 |
| Current | Nick Sienkiewicz | 2026 | -122.715 |
| Current | Ali June | 2025 | 118.317 |
| Current | Ali June | 2026 | 102.399 |
| Current | Dale Halpin | 2025 | -134.847 |
| Current | Dale Halpin | 2026 | 308.778 |
| Current | Thomas Oery | 2025 | 308.878 |
| Current | Thomas Oery | 2026 | -152.380 |
| Current | Terry Schneff | 2025 | 26.715 |
| Current | Terry Schneff | 2026 | 85.630 |
| Current | Kevin Nicholson | 2025 | 2.022 |
| Current | Kevin Nicholson | 2026 | 71.515 |
| Current | Jonathan Zink | 2025 | -78.066 |
| Current | Jonathan Zink | 2026 | 149.093 |
| Current | Nick McConnell | 2025 | 35.929 |
| Current | Nick McConnell | 2026 | 17.812 |
| Current | Laura Savage | 2025 | 10.561 |
| Current | Laura Savage | 2026 | 52.480 |
| Career | Dave Kelly | 2025 | 179.052 |
| Career | Dave Kelly | 2026 | 448.092 |
| Career | Dan Knapchuck | 2025 | 643.892 |
| Career | Dan Knapchuck | 2026 | 0.000 |
| Career | Matthew Fodera | 2025 | -33.797 |
| Career | Matthew Fodera | 2026 | 590.065 |
| Career | Jesse Long | 2025 | 384.773 |
| Career | Jesse Long | 2026 | 67.441 |
| Career | Chris Runde | 2025 | 354.875 |
| Career | Chris Runde | 2026 | 97.301 |
| Career | Andrea Denis | 2025 | 63.564 |
| Career | Andrea Denis | 2026 | 317.455 |
| Career | Michael Hensley | 2025 | -16.825 |
| Career | Michael Hensley | 2026 | 405.883 |
| Career | Chris Allport | 2025 | 451.280 |
| Career | Chris Allport | 2026 | -107.025 |
| Career | Megan Camargo | 2025 | 264.257 |
| Career | Megan Camargo | 2026 | 55.169 |
| Career | Steve Woll | 2025 | 477.370 |
| Career | Steve Woll | 2026 | -165.886 |
| Career | Stephanie Tabone | 2025 | 322.811 |
| Career | Stephanie Tabone | 2026 | 0.000 |
| Career | Nick Sienkiewicz | 2025 | 342.579 |
| Career | Nick Sienkiewicz | 2026 | -104.585 |
| Career | Ali June | 2025 | 22.372 |
| Career | Ali June | 2026 | 196.821 |
| Career | Brett Wagner | 2025 | -150.066 |
| Career | Brett Wagner | 2026 | 339.975 |
| Career | Devin June | 2025 | -356.870 |
| Career | Devin June | 2026 | 563.547 |
| Career | Thomas Oery | 2025 | 399.152 |
| Career | Thomas Oery | 2026 | -197.741 |
| Career | Dale Halpin | 2025 | -362.789 |
| Career | Dale Halpin | 2026 | 492.322 |
| Career | Terry Schneff | 2025 | 59.829 |
| Career | Terry Schneff | 2026 | 49.986 |
| Career | Kevin Nicholson | 2025 | 32.472 |
| Career | Kevin Nicholson | 2026 | 63.090 |
| Career | Mark Adams | 2025 | 154.951 |
| Career | Mark Adams | 2026 | 0.000 |

## Matched descriptive examples from the leaders

| Model | Match | Player | G | Win % | Raw | SD | Rank | Expected | Opp WSR | Mate WSR |
|---|---|---|---|---|---|---|---|---|---|---|
| Current | Similar win % | Jesse Long | 149 | 67.114 | 1985.205 | 168.991 | 3 | 0.570 | 1502.801 | 1471.241 |
| Current | Similar win % | Thomas Oery | 80 | 66.250 | 1656.497 | 199.815 | 15 | 0.567 | 1518.902 | 1521.690 |
| Current | Similar WSR | Devin June | 84 | 47.619 | 1750.812 | 179.543 | 11 | 0.438 | 1496.255 | 1421.843 |
| Current | Similar WSR | Nick Sienkiewicz | 155 | 60.645 | 1731.050 | 166.334 | 12 | 0.558 | 1530.541 | 1523.418 |
| Career | Similar win % | Jesse Long | 149 | 67.114 | 1952.214 | 130.525 | 4 | 0.570 | 1502.801 | 1471.241 |
| Career | Similar win % | Thomas Oery | 80 | 66.250 | 1701.411 | 162.414 | 16 | 0.567 | 1518.902 | 1521.690 |
| Career | Similar WSR | Megan Camargo | 167 | 65.269 | 1819.427 | 125.940 | 9 | 0.589 | 1505.354 | 1512.790 |
| Career | Similar WSR | Stephanie Tabone | 64 | 76.562 | 1822.811 | 168.854 | 11 | 0.567 | 1520.437 | 1551.794 |

## Coverage (multiple reasons can apply)

| Format | Measure | Count |
|---|---|---|
| Historical imports | source rows: Aggregate archive without individual game assignments and scores | 1 |
| King Queen | eligible | 1095 |
| King Queen | source rows: Draw without recorded games | 575 |
| King Queen | excluded | 410 |
| King Queen | Development seed fixture | 360 |
| King Queen | Missing scores | 120 |
| King Queen | Inactive draw | 80 |
| King Queen | Substitute identity unverified | 35 |
| King Queen | source rows: Empty draw on another date | 28 |
| King Queen | Unverified outcome | 16 |
| Ladder | excluded | 160 |
| Ladder | Competition provenance needs review (test-labelled event) | 160 |
| Ladder | Missing or future game date | 120 |
| Ladder | Incomplete ladder game | 40 |
| Ladder | Missing scores | 40 |
| Ladder | Unlinked player | 10 |
| League Play | source rows: Unnumbered side score without a verified individual game or lineup | 1788 |
| Pickup | source rows: Draw without recorded games | 252 |
| Pickup | excluded | 20 |
| Pickup | Missing scores | 20 |
| Pickup | Inactive Pickup scramble | 14 |
| Pickup | Cancelled or draft session | 2 |
| Pickup | source rows: Original opponent slot unverified | 1 |
| Rotating Pairs | excluded | 420 |
| Rotating Pairs | Unlinked player | 420 |
| Rotating Pairs | Unknown participation | 414 |
| Rotating Pairs | source rows: Court without individual game scores | 14 |
| Rotating Pairs | Missing scores | 7 |
| Tournaments | eligible | 115 |
| Tournaments | excluded | 79 |
| Tournaments | Competition provenance needs review (test-labelled event) | 70 |
| Tournaments | source rows: Draw without recorded games | 64 |
| Tournaments | Missing scores | 60 |
| Tournaments | Duplicate round score | 4 |
| Tournaments | Substitute identity unverified | 4 |
| Tournaments | Unverified outcome | 1 |
| Unresolved events | source rows: Source event no longer identifiable | 154 |

## Largest identifiable exposure to excluded game slots

| Player | Excluded slots | All identifiable slots | Excluded fraction |
|---|---|---|---|
| Crissey Walton | 160 | 160 | 1.000 |
| Ellen Haney | 145 | 305 | 0.475 |
| Todd Wolfe | 118 | 286 | 0.413 |
| Traci Rubin | 117 | 219 | 0.534 |
| Mike Thornton | 117 | 267 | 0.438 |
| Mike Smith | 115 | 210 | 0.548 |
| Terry Schneff | 114 | 242 | 0.471 |
| Ali June | 113 | 258 | 0.438 |
| Kabir Ahmed | 113 | 217 | 0.521 |
| Hemory Phifer | 111 | 265 | 0.419 |
| Katrina Schultz | 111 | 272 | 0.408 |
| Alana Mariee | 108 | 108 | 1.000 |
| Florent Hoxha | 107 | 186 | 0.575 |
| Sean Daniels | 106 | 195 | 0.544 |
| Andrea Denis | 97 | 201 | 0.483 |
