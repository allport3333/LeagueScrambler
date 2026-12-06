# original · volume, rankings and source audit

Run 2, WSR-1.0, cutoff 2026-12-05, 703 eligible games, 100 rated players. Independent matrix solves and static likelihood optimization reproduce every published raw estimate and SD within 0.001 WSR. Maximum saved pregame probability difference 3.33e-16.

## Games played correlations

| Model | Group | Variable | N | Pearson | Spearman |
|---|---|---|---|---|---|
| Current | All | raw | 100 | 0.202 | 0.152 |
| Current | All | conservative | 100 | 0.360 | 0.323 |
| Current | All | rank | 29 | -0.114 | -0.114 |
| Current | All | sd | 100 | -0.941 | -0.962 |
| Current | All | gain | 100 | 0.202 | 0.152 |
| Current | All | win | 100 | 0.255 | 0.266 |
| Current | All | opponent | 100 | 0.232 | 0.236 |
| Current | All | teammate | 100 | 0.010 | 0.088 |
| Current | All | margin | 100 | 0.220 | 0.202 |
| Current | Established | raw | 29 | 0.085 | 0.093 |
| Current | Established | conservative | 29 | 0.112 | 0.114 |
| Current | Established | rank | 29 | -0.114 | -0.114 |
| Current | Established | sd | 29 | -0.904 | -0.859 |
| Current | Established | gain | 29 | 0.085 | 0.093 |
| Current | Established | win | 29 | 0.104 | 0.133 |
| Current | Established | opponent | 29 | -0.061 | -0.040 |
| Current | Established | teammate | 29 | -0.214 | -0.206 |
| Current | Established | margin | 29 | 0.060 | 0.065 |
| Current | Provisional | raw | 71 | 0.071 | 0.073 |
| Current | Provisional | conservative | 71 | 0.244 | 0.245 |
| Current | Provisional | rank | 0 | — | — |
| Current | Provisional | sd | 71 | -0.928 | -0.915 |
| Current | Provisional | gain | 71 | 0.071 | 0.073 |
| Current | Provisional | win | 71 | 0.188 | 0.217 |
| Current | Provisional | opponent | 71 | 0.403 | 0.421 |
| Current | Provisional | teammate | 71 | 0.131 | 0.235 |
| Current | Provisional | margin | 71 | 0.152 | 0.143 |
| Career | All | raw | 100 | 0.201 | 0.149 |
| Career | All | conservative | 100 | 0.360 | 0.318 |
| Career | All | rank | 63 | -0.256 | -0.249 |
| Career | All | sd | 100 | -0.971 | -0.984 |
| Career | All | gain | 100 | 0.201 | 0.149 |
| Career | All | win | 100 | 0.255 | 0.266 |
| Career | All | opponent | 100 | 0.232 | 0.236 |
| Career | All | teammate | 100 | 0.010 | 0.088 |
| Career | All | margin | 100 | 0.220 | 0.202 |
| Career | Established | raw | 63 | 0.189 | 0.162 |
| Career | Established | conservative | 63 | 0.265 | 0.249 |
| Career | Established | rank | 63 | -0.256 | -0.249 |
| Career | Established | sd | 63 | -0.972 | -0.976 |
| Career | Established | gain | 63 | 0.189 | 0.162 |
| Career | Established | win | 63 | 0.216 | 0.257 |
| Career | Established | opponent | 63 | -0.263 | -0.179 |
| Career | Established | teammate | 63 | -0.150 | -0.126 |
| Career | Established | margin | 63 | 0.181 | 0.237 |
| Career | Provisional | raw | 37 | 0.380 | 0.217 |
| Career | Provisional | conservative | 37 | 0.439 | 0.286 |
| Career | Provisional | rank | 0 | — | — |
| Career | Provisional | sd | 37 | -0.864 | -0.797 |
| Career | Provisional | gain | 37 | 0.380 | 0.217 |
| Career | Provisional | win | 37 | 0.354 | 0.278 |
| Career | Provisional | opponent | 37 | 0.281 | 0.094 |
| Career | Provisional | teammate | 37 | -0.307 | -0.203 |
| Career | Provisional | margin | 37 | 0.277 | 0.182 |

Rank 1 is best. Only officially ranked players enter the rank correlation. Net gain is raw WSR minus the same 1500 prior for everyone. Opposition and teammate ratings use the common pre-date Current estimates with the player excluded from their teammate average.

## Raw skill distributions

| Model | Group | Games | N | Mean | Min | Q1 | Median | Q3 | Max |
|---|---|---|---|---|---|---|---|---|---|
| Current | All | 1–9 | 4 | 1398.145 | 1293.564 | 1311.121 | 1376.837 | 1463.861 | 1545.342 |
| Current | All | 10–24 | 31 | 1472.927 | 1239.135 | 1418.762 | 1485.070 | 1516.518 | 1641.710 |
| Current | All | 25–49 | 15 | 1536.497 | 1264.039 | 1374.358 | 1534.083 | 1680.752 | 1934.297 |
| Current | All | 50–99 | 44 | 1505.297 | 1195.453 | 1367.546 | 1491.378 | 1611.360 | 1927.999 |
| Current | All | 100–199 | 6 | 1623.681 | 1293.708 | 1399.602 | 1661.980 | 1777.520 | 1996.240 |
| Current | All | 200+ | 0 | — | — | — | — | — | — |
| Current | Established | 1–9 | 0 | — | — | — | — | — | — |
| Current | Established | 10–24 | 0 | — | — | — | — | — | — |
| Current | Established | 25–49 | 0 | — | — | — | — | — | — |
| Current | Established | 50–99 | 23 | 1537.301 | 1277.262 | 1365.844 | 1501.508 | 1658.615 | 1927.999 |
| Current | Established | 100–199 | 6 | 1623.681 | 1293.708 | 1399.602 | 1661.980 | 1777.520 | 1996.240 |
| Current | Established | 200+ | 0 | — | — | — | — | — | — |
| Current | Provisional | 1–9 | 4 | 1398.145 | 1293.564 | 1311.121 | 1376.837 | 1463.861 | 1545.342 |
| Current | Provisional | 10–24 | 31 | 1472.927 | 1239.135 | 1418.762 | 1485.070 | 1516.518 | 1641.710 |
| Current | Provisional | 25–49 | 15 | 1536.497 | 1264.039 | 1374.358 | 1534.083 | 1680.752 | 1934.297 |
| Current | Provisional | 50–99 | 21 | 1470.245 | 1195.453 | 1371.459 | 1479.217 | 1572.332 | 1798.411 |
| Current | Provisional | 100–199 | 0 | — | — | — | — | — | — |
| Current | Provisional | 200+ | 0 | — | — | — | — | — | — |
| Career | All | 1–9 | 4 | 1397.267 | 1294.876 | 1308.392 | 1375.629 | 1464.504 | 1542.933 |
| Career | All | 10–24 | 31 | 1473.181 | 1263.465 | 1426.421 | 1484.789 | 1517.509 | 1657.060 |
| Career | All | 25–49 | 15 | 1529.285 | 1246.853 | 1364.417 | 1529.279 | 1677.780 | 1905.068 |
| Career | All | 50–99 | 44 | 1502.080 | 1207.881 | 1351.778 | 1486.892 | 1595.891 | 1909.607 |
| Career | All | 100–199 | 6 | 1618.585 | 1310.829 | 1407.960 | 1677.386 | 1763.144 | 1936.026 |
| Career | All | 200+ | 0 | — | — | — | — | — | — |
| Career | Established | 1–9 | 0 | — | — | — | — | — | — |
| Career | Established | 10–24 | 0 | — | — | — | — | — | — |
| Career | Established | 25–49 | 13 | 1502.689 | 1246.853 | 1362.712 | 1469.302 | 1618.832 | 1905.068 |
| Career | Established | 50–99 | 44 | 1502.080 | 1207.881 | 1351.778 | 1486.892 | 1595.891 | 1909.607 |
| Career | Established | 100–199 | 6 | 1618.585 | 1310.829 | 1407.960 | 1677.386 | 1763.144 | 1936.026 |
| Career | Established | 200+ | 0 | — | — | — | — | — | — |
| Career | Provisional | 1–9 | 4 | 1397.267 | 1294.876 | 1308.392 | 1375.629 | 1464.504 | 1542.933 |
| Career | Provisional | 10–24 | 31 | 1473.181 | 1263.465 | 1426.421 | 1484.789 | 1517.509 | 1657.060 |
| Career | Provisional | 25–49 | 2 | 1702.153 | 1675.455 | 1688.804 | 1702.153 | 1715.502 | 1728.851 |
| Career | Provisional | 50–99 | 0 | — | — | — | — | — | — |
| Career | Provisional | 100–199 | 0 | — | — | — | — | — | — |
| Career | Provisional | 200+ | 0 | — | — | — | — | — | — |

## Descriptive cross-sectional adjustment

| Model | Group | Players | WSR per doubling of games | Partial r | Residual RMS |
|---|---|---|---|---|---|
| Current | All | 100 | -6.128 | -0.059 | 102.318 |
| Current | Established | 29 | -24.047 | -0.108 | 48.310 |
| Current | Provisional | 71 | -10.442 | -0.104 | 81.501 |
| Career | All | 100 | -6.783 | -0.068 | 97.839 |
| Career | Established | 63 | 0.263 | 0.002 | 54.071 |
| Career | Provisional | 37 | 4.665 | 0.046 | 52.317 |

OLS controls for win fraction, average margin, mean pre-date teammate and opponent strengths and tournament share. These are summaries of shared games; selection into tournaments, latent skill, eligibility and missing coverage confound comparisons. Coefficients are descriptive rather than causal.

## First 20 official positions

| Model | Rank | Player | ID | Raw | Rank score | SD | Games | W–L | Win % | Margin | Opp WSR | Mate WSR | Pregame P | Opponents | Teammates | Dates | Formats | Recent evidence |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Current | 1 | Matthew Fodera | 4171 | 1996.240 | 1812.395 | 183.845 | 104 | 73–31 | 70.192 | 3.481 | 1514.929 | 1475.113 | 0.527 | 50 | 42 | 19 | King Queen, Tournaments | 71.293 |
| Current | 2 | Jesse Long | 4101 | 1927.999 | 1737.314 | 190.686 | 84 | 58–26 | 69.048 | 2.619 | 1504.621 | 1477.091 | 0.556 | 48 | 35 | 15 | King Queen, Tournaments | 111.439 |
| Current | 3 | Dave Kelly | 4166 | 1849.682 | 1655.790 | 193.893 | 83 | 59–24 | 71.084 | 3.301 | 1491.771 | 1481.685 | 0.579 | 47 | 39 | 13 | King Queen, Tournaments | 49.052 |
| Current | 4 | Andrea Denis | 4213 | 1833.820 | 1635.399 | 198.421 | 60 | 42–18 | 70 | 2.900 | 1491.634 | 1490.520 | 0.548 | 34 | 20 | 12 | King Queen | 24.354 |
| Current | 5 | Chris Runde | 4040 | 1826.849 | 1632.861 | 193.988 | 79 | 49–30 | 62.025 | 2.114 | 1508.304 | 1509.230 | 0.572 | 38 | 33 | 16 | King Queen | -4.320 |
| Current | 6 | Megan Camargo | 5268 | 1806.297 | 1629.586 | 176.711 | 112 | 72–40 | 64.286 | 2.188 | 1518.799 | 1489.297 | 0.531 | 53 | 43 | 21 | King Queen, Tournaments | 53.321 |
| Current | 7 | Kevin Nicholson | 4165 | 1711.176 | 1524.780 | 186.397 | 85 | 56–29 | 65.882 | 1.353 | 1472.538 | 1473.098 | 0.554 | 43 | 29 | 17 | King Queen | -52.444 |
| Current | 8 | Chris Allport | 1 | 1691.188 | 1510.933 | 180.255 | 113 | 63–50 | 55.752 | 1.708 | 1498.261 | 1474.518 | 0.499 | 60 | 52 | 19 | King Queen, Tournaments | 52.642 |
| Current | 9 | Ali June | 4156 | 1669.365 | 1472.172 | 197.192 | 65 | 34–31 | 52.308 | 1.600 | 1520.808 | 1495.702 | 0.479 | 33 | 28 | 13 | King Queen | 71.265 |
| Current | 10 | Dale Halpin | 4056 | 1647.865 | 1456.973 | 190.892 | 84 | 42–42 | 50 | -0.679 | 1504.825 | 1474.477 | 0.453 | 44 | 35 | 15 | King Queen, Tournaments | 19.955 |
| Current | 11 | Danielle Nagle | 9 | 1632.772 | 1454.875 | 177.896 | 116 | 70–46 | 60.345 | 1.543 | 1475.882 | 1491.956 | 0.587 | 53 | 45 | 21 | King Queen, Tournaments | -70.350 |
| Current | 12 | Brett Wagner | 4172 | 1639.222 | 1451.508 | 187.715 | 90 | 47–43 | 52.222 | 0.844 | 1505.978 | 1503.699 | 0.501 | 43 | 37 | 18 | King Queen | 89.603 |
| Current | 13 | Terry Schneff | 4133 | 1594.821 | 1398.200 | 196.621 | 88 | 44–44 | 50 | 0.318 | 1519.771 | 1493.143 | 0.471 | 47 | 44 | 13 | King Queen, Tournaments | -48.327 |
| Current | 14 | Nick Sienkiewicz | 4173 | 1575.957 | 1386.313 | 189.645 | 85 | 44–41 | 51.765 | 0.212 | 1542.351 | 1499.909 | 0.486 | 37 | 32 | 17 | King Queen | 14.021 |
| Current | 15 | Steve Michon | 6281 | 1552.888 | 1357.676 | 195.211 | 79 | 36–43 | 45.570 | -0.241 | 1500.196 | 1499.572 | 0.481 | 38 | 34 | 14 | King Queen, Tournaments | 32.967 |
| Current | 16 | Ron Bozymowski | 1024 | 1501.508 | 1313.815 | 187.693 | 94 | 49–45 | 52.128 | -0.606 | 1512.491 | 1500.060 | 0.504 | 54 | 37 | 18 | King Queen, Tournaments | 14.457 |
| Current | 17 | Hemory Phifer | 1023 | 1486.271 | 1295.764 | 190.507 | 80 | 44–36 | 55 | 0.613 | 1496.815 | 1531.919 | 0.566 | 40 | 29 | 16 | King Queen | -96.700 |
| Current | 18 | Katrina Schultz | 4139 | 1477.178 | 1281.942 | 195.236 | 86 | 43–43 | 50 | 0.674 | 1500.631 | 1508.160 | 0.491 | 51 | 41 | 16 | King Queen, Tournaments | 30.622 |
| Current | 19 | Ryan Kegley | 4164 | 1462.691 | 1270.988 | 191.702 | 95 | 52–43 | 54.737 | 1.421 | 1487.782 | 1505.094 | 0.520 | 44 | 37 | 19 | King Queen | -33.228 |
| Current | 20 | Rae Quimby | 4206 | 1440.154 | 1249.857 | 190.298 | 85 | 39–46 | 45.882 | -0.741 | 1515.828 | 1532.648 | 0.480 | 41 | 33 | 17 | King Queen | 10.325 |
| Career | 1 | Matthew Fodera | 4171 | 1936.026 | 1791.084 | 144.942 | 104 | 73–31 | 70.192 | 3.481 | 1514.929 | 1475.113 | 0.527 | 50 | 42 | 19 | King Queen, Tournaments | 107.619 |
| Career | 2 | Jesse Long | 4101 | 1909.607 | 1757.149 | 152.458 | 84 | 58–26 | 69.048 | 2.619 | 1504.621 | 1477.091 | 0.556 | 48 | 35 | 15 | King Queen, Tournaments | 187.103 |
| Career | 3 | Dan Knapchuck | 4199 | 1905.068 | 1714.222 | 190.846 | 34 | 27–7 | 79.412 | 4.353 | 1510.152 | 1498.770 | 0.524 | 18 | 17 | 5 | King Queen, Tournaments | 161.215 |
| Career | 4 | Dave Kelly | 4166 | 1856.990 | 1699.336 | 157.655 | 83 | 59–24 | 71.084 | 3.301 | 1491.771 | 1481.685 | 0.579 | 47 | 39 | 13 | King Queen, Tournaments | 59.953 |
| Career | 5 | Chris Runde | 4040 | 1848.134 | 1691.157 | 156.977 | 79 | 49–30 | 62.025 | 2.114 | 1508.304 | 1509.230 | 0.572 | 38 | 33 | 16 | King Queen | -59.953 |
| Career | 6 | Andrea Denis | 4213 | 1819.585 | 1653.576 | 166.009 | 60 | 42–18 | 70 | 2.900 | 1491.634 | 1490.520 | 0.548 | 34 | 20 | 12 | King Queen | 59.953 |
| Career | 7 | Megan Camargo | 5268 | 1789.627 | 1651.398 | 138.229 | 112 | 72–40 | 64.286 | 2.188 | 1518.799 | 1489.297 | 0.531 | 53 | 43 | 21 | King Queen, Tournaments | 126.186 |
| Career | 8 | Steve Woll | 4132 | 1815.686 | 1646.181 | 169.504 | 59 | 38–21 | 64.407 | 2.254 | 1509.333 | 1470.790 | 0.552 | 31 | 28 | 12 | King Queen | -131.468 |
| Career | 9 | Kevin Nicholson | 4165 | 1721.044 | 1569.372 | 151.672 | 85 | 56–29 | 65.882 | 1.353 | 1472.538 | 1473.098 | 0.554 | 43 | 29 | 17 | King Queen | -94.639 |
| Career | 10 | Chris Allport | 1 | 1683.694 | 1541.401 | 142.294 | 113 | 63–50 | 55.752 | 1.708 | 1498.261 | 1474.518 | 0.499 | 60 | 52 | 19 | King Queen, Tournaments | 126.186 |
| Career | 11 | Danielle Nagle | 9 | 1671.079 | 1534.662 | 136.417 | 116 | 70–46 | 60.345 | 1.543 | 1475.882 | 1491.956 | 0.587 | 53 | 45 | 21 | King Queen, Tournaments | -187.103 |
| Career | 12 | Michael Hensley | 6299 | 1688.396 | 1506.536 | 181.860 | 40 | 27–13 | 67.500 | 4.075 | 1493.192 | 1484.071 | 0.529 | 21 | 18 | 8 | King Queen | 117.099 |
| Career | 13 | Ali June | 4156 | 1652.261 | 1489.136 | 163.125 | 65 | 34–31 | 52.308 | 1.600 | 1520.808 | 1495.702 | 0.479 | 33 | 28 | 13 | King Queen | 125.556 |
| Career | 14 | Stephanie Tabone | 4160 | 1680.105 | 1480.260 | 199.845 | 30 | 20–10 | 66.667 | 3.100 | 1495.888 | 1544.598 | 0.554 | 20 | 10 | 6 | King Queen | 96.034 |
| Career | 15 | Brett Wagner | 4172 | 1611.679 | 1462.199 | 149.480 | 90 | 47–43 | 52.222 | 0.844 | 1505.978 | 1503.699 | 0.501 | 43 | 37 | 18 | King Queen | 117.099 |
| Career | 16 | Justin Cook | 4044 | 1621.106 | 1459.295 | 161.812 | 84 | 45–39 | 53.571 | 0.333 | 1507.783 | 1528.007 | 0.505 | 44 | 37 | 15 | King Queen, Tournaments | -44.568 |
| Career | 17 | Mike Smith | 4054 | 1628.750 | 1457.275 | 171.474 | 60 | 38–22 | 63.333 | 2.200 | 1503.101 | 1504.231 | 0.506 | 30 | 25 | 12 | King Queen | 131.468 |
| Career | 18 | Dale Halpin | 4056 | 1601.249 | 1450.836 | 150.412 | 84 | 42–42 | 50 | -0.679 | 1504.825 | 1474.477 | 0.453 | 44 | 35 | 15 | King Queen, Tournaments | 39.533 |
| Career | 19 | Terry Schneff | 4133 | 1594.105 | 1434.502 | 159.603 | 88 | 44–44 | 50 | 0.318 | 1519.771 | 1493.143 | 0.471 | 47 | 44 | 13 | King Queen, Tournaments | -107.619 |
| Career | 20 | James Knapchuck | 6278 | 1618.832 | 1430.261 | 188.572 | 39 | 18–21 | 46.154 | -1.923 | 1542.149 | 1496.910 | 0.454 | 27 | 23 | 6 | King Queen, Tournaments | -29.640 |

Recent evidence uses the complete dates spanning the last five appearances. Current values include indirect updates. Career values decompose the final score equation and are not chronological changes.

## Historical period evidence for those positions

| Model | Player | Year | WSR units |
|---|---|---|---|
| Current | Matthew Fodera | 2025 | 217.618 |
| Current | Matthew Fodera | 2026 | 278.622 |
| Current | Jesse Long | 2025 | 338.714 |
| Current | Jesse Long | 2026 | 89.285 |
| Current | Dave Kelly | 2025 | 311.036 |
| Current | Dave Kelly | 2026 | 38.647 |
| Current | Andrea Denis | 2025 | 112.386 |
| Current | Andrea Denis | 2026 | 221.433 |
| Current | Chris Runde | 2025 | 172.943 |
| Current | Chris Runde | 2026 | 153.906 |
| Current | Megan Camargo | 2025 | 238.245 |
| Current | Megan Camargo | 2026 | 68.052 |
| Current | Kevin Nicholson | 2025 | 49.778 |
| Current | Kevin Nicholson | 2026 | 161.399 |
| Current | Chris Allport | 2025 | 74.540 |
| Current | Chris Allport | 2026 | 116.648 |
| Current | Ali June | 2025 | 27.172 |
| Current | Ali June | 2026 | 142.192 |
| Current | Dale Halpin | 2025 | -78.862 |
| Current | Dale Halpin | 2026 | 226.726 |
| Current | Danielle Nagle | 2025 | 123.836 |
| Current | Danielle Nagle | 2026 | 8.936 |
| Current | Brett Wagner | 2025 | 27.403 |
| Current | Brett Wagner | 2026 | 111.820 |
| Current | Terry Schneff | 2025 | 36.327 |
| Current | Terry Schneff | 2026 | 58.494 |
| Current | Nick Sienkiewicz | 2025 | 144.895 |
| Current | Nick Sienkiewicz | 2026 | -68.938 |
| Current | Steve Michon | 2025 | -88.781 |
| Current | Steve Michon | 2026 | 141.668 |
| Current | Ron Bozymowski | 2025 | 96.319 |
| Current | Ron Bozymowski | 2026 | -94.811 |
| Current | Hemory Phifer | 2025 | 55.990 |
| Current | Hemory Phifer | 2026 | -69.719 |
| Current | Katrina Schultz | 2025 | -92.464 |
| Current | Katrina Schultz | 2026 | 69.642 |
| Current | Ryan Kegley | 2025 | -68.250 |
| Current | Ryan Kegley | 2026 | 30.941 |
| Current | Rae Quimby | 2025 | -182.333 |
| Current | Rae Quimby | 2026 | 122.488 |
| Career | Matthew Fodera | 2025 | -129.392 |
| Career | Matthew Fodera | 2026 | 565.418 |
| Career | Jesse Long | 2025 | 380.687 |
| Career | Jesse Long | 2026 | 28.921 |
| Career | Dan Knapchuck | 2025 | 405.068 |
| Career | Dan Knapchuck | 2026 | 0.000 |
| Career | Dave Kelly | 2025 | 291.999 |
| Career | Dave Kelly | 2026 | 64.992 |
| Career | Chris Runde | 2025 | 237.276 |
| Career | Chris Runde | 2026 | 110.858 |
| Career | Andrea Denis | 2025 | 17.967 |
| Career | Andrea Denis | 2026 | 301.619 |
| Career | Megan Camargo | 2025 | 127.544 |
| Career | Megan Camargo | 2026 | 162.083 |
| Career | Steve Woll | 2025 | 370.800 |
| Career | Steve Woll | 2026 | -55.114 |
| Career | Kevin Nicholson | 2025 | -38.254 |
| Career | Kevin Nicholson | 2026 | 259.298 |
| Career | Chris Allport | 2025 | 6.617 |
| Career | Chris Allport | 2026 | 177.077 |
| Career | Danielle Nagle | 2025 | 192.351 |
| Career | Danielle Nagle | 2026 | -21.272 |
| Career | Michael Hensley | 2025 | 14.428 |
| Career | Michael Hensley | 2026 | 173.968 |
| Career | Ali June | 2025 | 0.931 |
| Career | Ali June | 2026 | 151.329 |
| Career | Stephanie Tabone | 2025 | 180.105 |
| Career | Stephanie Tabone | 2026 | 0.000 |
| Career | Brett Wagner | 2025 | -45.953 |
| Career | Brett Wagner | 2026 | 157.632 |
| Career | Justin Cook | 2025 | 277.382 |
| Career | Justin Cook | 2026 | -156.276 |
| Career | Mike Smith | 2025 | -30.435 |
| Career | Mike Smith | 2026 | 159.184 |
| Career | Dale Halpin | 2025 | -178.919 |
| Career | Dale Halpin | 2026 | 280.168 |
| Career | Terry Schneff | 2025 | 94.115 |
| Career | Terry Schneff | 2026 | -0.010 |
| Career | James Knapchuck | 2025 | 118.832 |
| Career | James Knapchuck | 2026 | 0.000 |

## Matched descriptive examples from the leaders

| Model | Match | Player | G | Win % | Raw | SD | Rank | Expected | Opp WSR | Mate WSR |
|---|---|---|---|---|---|---|---|---|---|---|
| Current | Similar win % | Chris Allport | 113 | 55.752 | 1691.188 | 180.255 | 8 | 0.499 | 1498.261 | 1474.518 |
| Current | Similar win % | Ryan Kegley | 95 | 54.737 | 1462.691 | 191.702 | 19 | 0.520 | 1487.782 | 1505.094 |
| Current | Similar WSR | Dale Halpin | 84 | 50 | 1647.865 | 190.892 | 10 | 0.453 | 1504.825 | 1474.477 |
| Current | Similar WSR | Danielle Nagle | 116 | 60.345 | 1632.772 | 177.896 | 11 | 0.587 | 1475.882 | 1491.956 |
| Career | Similar win % | Matthew Fodera | 104 | 70.192 | 1936.026 | 144.942 | 1 | 0.527 | 1514.929 | 1475.113 |
| Career | Similar win % | Michael Hensley | 40 | 67.500 | 1688.396 | 181.860 | 12 | 0.529 | 1493.192 | 1484.071 |
| Career | Similar WSR | Danielle Nagle | 116 | 60.345 | 1671.079 | 136.417 | 11 | 0.587 | 1475.882 | 1491.956 |
| Career | Similar WSR | Stephanie Tabone | 30 | 66.667 | 1680.105 | 199.845 | 14 | 0.554 | 1495.888 | 1544.598 |

## Coverage (multiple reasons can apply)

| Format | Measure | Count |
|---|---|---|
| Historical imports | source rows: Aggregate archive without individual game assignments and scores | 1 |
| King Queen | excluded | 847 |
| King Queen | eligible | 588 |
| King Queen | Substitute identity unverified | 585 |
| King Queen | source rows: Draw without recorded games | 575 |
| King Queen | Development seed fixture | 360 |
| King Queen | Missing scores | 120 |
| King Queen | Inactive draw | 80 |
| King Queen | source rows: Original opponent slot unverified | 56 |
| King Queen | Unverified outcome | 15 |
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
| Ellen Haney | 215 | 295 | 0.729 |
| Ali June | 183 | 248 | 0.738 |
| Todd Wolfe | 182 | 276 | 0.659 |
| Katrina Schultz | 176 | 262 | 0.672 |
| Hemory Phifer | 175 | 255 | 0.686 |
| Crissey Walton | 160 | 160 | 1.000 |
| Kabir Ahmed | 153 | 207 | 0.739 |
| Terry Schneff | 144 | 232 | 0.621 |
| Mike Thornton | 142 | 257 | 0.553 |
| Traci Rubin | 142 | 209 | 0.679 |
| Mike Smith | 140 | 200 | 0.700 |
| Brett Wagner | 140 | 230 | 0.609 |
| Sean Daniels | 140 | 185 | 0.757 |
| Andrea Denis | 136 | 196 | 0.694 |
| Danielle Nagle | 128 | 244 | 0.525 |
