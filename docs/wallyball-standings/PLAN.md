# Wallyball Skill Rating implementation plan

The original owner specification is in [SPECIFICATION.md](SPECIFICATION.md). The production initialization and automatic refresh specification is preserved in [UPDATES.md](UPDATES.md). Sections and numbered criteria below refer to the original unless marked supplemental. Check a criterion only after its verification gate passes.

| Phase | Sections | Verification gate | Status |
|---|---|---|---|
| A. Inventory | 1â€“5, 52 | Debug SQL target, schema, counts and coverage by source | Verified in INVENTORY.md |
| B. Normalize | 4â€“10, 25â€“27, 48 | Source fixture tests including substitutions, zero scores, stable identities and exclusions | Verified against Development and isolated SQL fixtures for all source families. See VALIDATION.md and PipelineChecks.cs |
| C. Estimate | 11â€“24, 30â€“32, 51 | Deterministic scenarios Aâ€“T, independent uncertainty and histories | Verified deterministic models, uncertainty, lifetime cutoff fits and 240-player scale. Two real chronological holdouts evaluated |
| D. Persist | 28â€“29, 56â€“59 | Verified backup, additive migration and before/after checks | Verified migrations 001 and 002, both full backups, indexes, 25 tracked source tables and 19 matching historical table checksums |
| E. Publish | 33â€“35, 56â€“59 | Automatic invalidation, atomic publication, stale/failure and retry tests | Verified initial publication, coalescing, stale rejection, SQL failure, retry and restart |
| F. Admin API | 36â€“48, 50, 60 | Permission, filtering, ranking, evidence and history integration tests | Verified in authenticated Chrome, including rejection of anonymous users and nonadministrator roles |
| G. Admin interface | 36â€“48, 61â€“64 | Both models, coverage, detail, charts, eight viewport sizes and themes | Verified production compilation, both tabs, detail, coverage and Chrome screenshots in two themes at eight widths |
| H. Evaluate | 49â€“55, 64â€“66 | Development distributions, held-out predictions, bias review and regressions | Verified. Two holdouts, comparison with neutral forecasts, observed limits and connected-feature regressions are in DELIVERY.md |
| I. Deliver | 67, Parts 25â€“26 | Builds, criterion audit, diff and local commit | Verification and delivery recorded in DELIVERY.md. See local Git history for the release commit |

## Acceptance checklist

- [x] 1. An administrator can open Overall Wallyball Standings.
- [x] 2. The page provides separate Current Skill and All Time Career ratings.
- [x] 3. Both ratings are genuinely calculated from competitive game evidence.
- [x] 4. All Time Career is not merely the final value of the Current Skill rating.
- [x] 5. Each player has one canonical cross league rating identity.
- [x] 6. Only confirmed Wallyball games contribute.
- [x] 7. King Queen, Regular League Play, Combined Leagues, Rotating Pairs, Ladder, Tournaments, and scored Pickup are evaluated through format specific adapters.
- [x] 8. Formats without sufficient data are honestly reported as unsupported or partially covered.
- [x] 9. Actual completed games are the authoritative source.
- [x] 10. Weekly totals and season standings do not become duplicate rating events.
- [x] 11. Opponent strength influences expected performance.
- [x] 12. Teammate strength influences expected performance.
- [x] 13. Actual scores and normalized margins influence rating evidence.
- [x] 14. Score margins cannot create uncontrolled changes.
- [x] 15. Absent players are never penalized for King Queen zeros.
- [x] 16. Genuine completed games ending with zero points can be handled correctly.
- [x] 17. Absent permanent players do not receive substitute rating credit.
- [x] 18. Historical records are included only when sufficient authentic evidence exists.
- [x] 19. Duplicate games are not counted twice.
- [x] 20. Voided, cancelled, replaced, and unplayed games are excluded.
- [x] 21. Provisional and unrated players are handled clearly.
- [x] 22. Rating uncertainty is measured and communicated appropriately.
- [x] 23. Current Skill responds to sustained recent performance.
- [x] 24. All Time Career preserves historical performance significance.
- [x] 25. Inactivity does not automatically erase career ratings.
- [x] 26. Disconnected competition groups are not presented as perfectly comparable.
- [x] 27. Ratings are reproducible.
- [x] 28. Corrected historical results can be safely recalculated.
- [x] 29. Normal score changes trigger appropriate rating refreshes.
- [x] 30. Failed calculations preserve the last successful published ratings.
- [x] 31. Stale calculations cannot overwrite newer results.
- [x] 32. The page displays real source coverage and exclusion information.
- [x] 33. Administrators can inspect individual rating evidence.
- [x] 34. Player rating history is mathematically accurate.
- [x] 35. The page supports player search and useful sorting.
- [x] 36. The page looks good on desktop and mobile.
- [x] 37. Backend APIs enforce administrator permissions.
- [x] 38. Existing league standings remain unchanged.
- [x] 39. Existing manual Top Player rankings remain unchanged.
- [x] 40. Existing wizard and scramble behavior remains unchanged.
- [x] 41. All required database changes are additive and safe.
- [x] 42. The Development database is backed up before migrations.
- [x] 43. Angular production compilation passes.
- [x] 44. .NET Release build passes.
- [x] 45. Relevant unit, integration, and regression tests pass.
- [x] 46. The algorithm is evaluated against real Development data.
- [x] 47. The resulting rating distribution and limitations are documented.
- [x] 48. The changes are committed locally.
- [x] 49. Nothing is pushed or deployed.
- [x] 50. Production database and IIS remain untouched.


## Original criterion audit evidence

| Criteria | Evidence |
|---|---|
| 1–4 | Fresh-install Chrome test, published model histories and independent dynamic/static calculations. |
| 5–10 | Permanent ID joins in the source adapters, per-format normalization, sport decisions, actual Development coverage and excluded archive/side rows. |
| 11–14 | ModelChecks verifies favorites, upsets, strong teammates and bounded normalized margin. MODEL.md defines the two estimators. |
| 15–20 | SQL fixtures verify absence versus genuine 21–0, substitutes and corrections, split-pair attribution, inactive Pickup and voided tournaments. Unit checks cover duplicate and conflicting source identities. |
| 21–27 | Publication projections, uncertainty tests, date cutoffs, disconnected pools, repeated assignments and deterministic reverse ordering. |
| 28–31 | Live authorized score correction, SQL change tracking, concurrent-source and concurrent-worker tests, SQL constraint failure, atomic publication and restart. |
| 32–37 | Administrator HTTP/browser tests, real issue counts, dated histories, two-mode detail, search, responsive screenshots and denied requests across roles. |
| 38–42 | Both Development backups, original source table checksums, existing scoring/wizard/Top Player regressions and locally verified migration reruns. |
| 43–48 | Release compilation, 72 Angular tests, model/source/pipeline suites, Chrome tests, Development distribution, holdouts and versioned local delivery. |
| 49–50 | Verification was confined to the local checkout, verified Development SQL, synthetic catalogs and loopback browser hosts. |

## Supplemental acceptance tests

| # | Scenario | Status and evidence |
|---:|---|---|
| 1 | Save King Queen scores | Verified. A normal scoring API correction updated both model values and a live browser. The database fixture verifies a newly completed game. |
| 2 | Edit a score | Verified. The original source ID retained one contribution with the revised score. |
| 3 | Consecutive saves | Verified. Three separate committed writes produced one completed publication with the last score. |
| 4 | Delete or void | Verified for scored Pickup, King Queen and voided tournament evidence. |
| 5 | Restore | Verified. Restoration across worker restart restored the original contributions once. |
| 6 | Historical correction | Verified. Full deterministic replay reads earlier corrected games from their authoritative source. |
| 7 | Substitute correction | Verified ordinary and split replacements against actual player IDs. |
| 8 | Historical import | Verified latest committed Rotating Pairs season revisions enter automatically. The real Wall Warriors aggregate archive remains a coverage issue. |
| 9 | Unplayed new profile | Verified no new rating run and a searchable live Unrated profile. |
| 10 | Unrelated profile setting | Verified that an account edit did not change publication. |
| 11 | Change during calculation | Verified with a second SQL connection. The stale run could not become authoritative. |
| 12 | Failed background job | Verified with an actual SQL write constraint failure. Prior results survived, and retry succeeded. |
| 13 | Read during calculation | Verified through the status and standings endpoints while the worker was fitting. Browser reads use the previous published run. |
| 14 | Open page refresh | Verified in Chrome on concurrently open leaderboard and detail pages. |
| 15 | Restart with pending work | Verified by restarting the owned application host after a committed change. |
| 16 | Administrator restrictions | Verified HTTP 401/403 for unauthorized access. Ordinary players cannot initialize and league managers cannot request recalculation. |

## Source and mathematics scenario coverage

A–H and N–T are covered by ModelChecks, the actual published distributions and forward-validation report. I–M are covered by the source and SQL pipeline checks. Tests of improvement and decline compare the direction and magnitude of independently fitted estimates over the same verified history. Career charts use actual cutoff refits. The source footprint, equations, projection keys, database safeguards, operation and real-data limitations are maintained in INVENTORY.md, MODEL.md, DELIVERY.md and VALIDATION.md.
