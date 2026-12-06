# Wallyball Skill Rating implementation plan

The original owner specification is in [SPECIFICATION.md](SPECIFICATION.md). Sections and numbered criteria below refer to that file. Check a criterion only after its verification gate passes.

| Phase | Sections | Verification gate | Status |
|---|---|---|---|
| A. Inventory | 1–5, 52 | Debug SQL target, schema, counts and coverage by source | Verified in INVENTORY.md |
| B. Normalize | 4–10, 25–27, 48 | Source fixture tests including substitutions, zero scores, stable identities and exclusions | Development extraction and eligibility smoke tests passed. Format-specific fixture checks pending |
| C. Estimate | 11–24, 30–32, 51 | Deterministic scenarios A–T, independent uncertainty and histories | ModelChecks passes. Live calibration and additional adapter fixtures in progress |
| D. Persist | 28–29, 56–59 | Verified backup, additive migration and before/after checks | Verified. Seven additive tables, checksum backup and matching historical checksums |
| E. Publish | 33–35, 56–59 | Automatic invalidation, atomic publication, stale/failure and retry tests | First atomic publication verified on Development. Concurrency tests pending |
| F. Admin API | 36–48, 50, 60 | Permission, filtering, ranking, evidence and history integration tests | Implemented. HTTP checks pending |
| G. Admin interface | 36–48, 61–64 | Both models, coverage, detail, charts, eight viewport sizes and themes | Implemented. Production compilation passed. Chrome pending |
| H. Evaluate | 49–55, 64–66 | Development distributions, held-out predictions, bias review and regressions | Pending |
| I. Deliver | 67, Parts 25–26 | Builds, criterion audit, diff and local commit | Pending |

## Acceptance checklist

- [ ] 1. An administrator can open Overall Wallyball Standings.
- [ ] 2. The page provides separate Current Skill and All Time Career ratings.
- [ ] 3. Both ratings are genuinely calculated from competitive game evidence.
- [ ] 4. All Time Career is not merely the final value of the Current Skill rating.
- [ ] 5. Each player has one canonical cross league rating identity.
- [ ] 6. Only confirmed Wallyball games contribute.
- [ ] 7. King Queen, Regular League Play, Combined Leagues, Rotating Pairs, Ladder, Tournaments, and scored Pickup are evaluated through format specific adapters.
- [ ] 8. Formats without sufficient data are honestly reported as unsupported or partially covered.
- [ ] 9. Actual completed games are the authoritative source.
- [ ] 10. Weekly totals and season standings do not become duplicate rating events.
- [ ] 11. Opponent strength influences expected performance.
- [ ] 12. Teammate strength influences expected performance.
- [ ] 13. Actual scores and normalized margins influence rating evidence.
- [ ] 14. Score margins cannot create uncontrolled changes.
- [ ] 15. Absent players are never penalized for King Queen zeros.
- [ ] 16. Genuine completed games ending with zero points can be handled correctly.
- [ ] 17. Absent permanent players do not receive substitute rating credit.
- [ ] 18. Historical records are included only when sufficient authentic evidence exists.
- [ ] 19. Duplicate games are not counted twice.
- [ ] 20. Voided, cancelled, replaced, and unplayed games are excluded.
- [ ] 21. Provisional and unrated players are handled clearly.
- [ ] 22. Rating uncertainty is measured and communicated appropriately.
- [ ] 23. Current Skill responds to sustained recent performance.
- [ ] 24. All Time Career preserves historical performance significance.
- [ ] 25. Inactivity does not automatically erase career ratings.
- [ ] 26. Disconnected competition groups are not presented as perfectly comparable.
- [ ] 27. Ratings are reproducible.
- [ ] 28. Corrected historical results can be safely recalculated.
- [ ] 29. Normal score changes trigger appropriate rating refreshes.
- [ ] 30. Failed calculations preserve the last successful published ratings.
- [ ] 31. Stale calculations cannot overwrite newer results.
- [ ] 32. The page displays real source coverage and exclusion information.
- [ ] 33. Administrators can inspect individual rating evidence.
- [ ] 34. Player rating history is mathematically accurate.
- [ ] 35. The page supports player search and useful sorting.
- [ ] 36. The page looks good on desktop and mobile.
- [ ] 37. Backend APIs enforce administrator permissions.
- [ ] 38. Existing league standings remain unchanged.
- [ ] 39. Existing manual Top Player rankings remain unchanged.
- [ ] 40. Existing wizard and scramble behavior remains unchanged.
- [ ] 41. All required database changes are additive and safe.
- [ ] 42. The Development database is backed up before migrations.
- [ ] 43. Angular production compilation passes.
- [ ] 44. .NET Release build passes.
- [ ] 45. Relevant unit, integration, and regression tests pass.
- [ ] 46. The algorithm is evaluated against real Development data.
- [ ] 47. The resulting rating distribution and limitations are documented.
- [ ] 48. The changes are committed locally.
- [ ] 49. Nothing is pushed or deployed.
- [ ] 50. Production database and IIS remain untouched.
