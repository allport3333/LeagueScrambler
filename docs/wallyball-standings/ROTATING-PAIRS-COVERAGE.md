# Rotating Pairs coverage

## Registered-pair participation

WSR sources 2 reads scored courts from the latest season revision. It preserves game-specific replacements and the saved rotation. A scorecard's reviewed attendance supplies presence or absence for the specific games it covers. Dated sign-ins can corroborate the scheduled player. Whenever attendance is unavailable, a player can be inferred from the dated assignment, linked historical roster, or unchanged registered pair. Explicit absences and substitutions take precedence. The coverage report and rated game list identify the evidence source. Ratings inference leaves official attendance, pair results, and standings unchanged.

A documented vacancy leaves that seat empty. An absence with an unidentified replacement, a missing Player ID, a conflicting recorded lineup, or an ambiguous historical membership keeps the affected game out of WSR. Overlapping appearances require evidence that distinguishes the courts. A stronger saved court lineup can resolve an overlap with a registration-based inference. A later correction changes the input under the same game identifier, and the background worker republishes both rating models.

## Earlier Development audit

The following audit records the behavior before registered-pair inference was introduced.

**Development has 413 completed Rotating Pairs game scores and zero games with verified individual lineups.** Every scored date reached the adapter. The limiting evidence is who played each game.

## Database and scope

The Visual Studio app's SQL sessions confirmed the local Development catalog `BeastAllport / LeagueScramblerDev`. Published run 18 uses WSR 1.2 and a December 5, 2026 cutoff. Its 1,210 rated games consist of 1,095 King Queen and 115 tournament games. None of the retained WSR runs 1–18 contains a published Rotating Pairs game.

The check used the latest season for each league, inspected earlier revisions for attendance and substitutions, and checked the legacy schedule, sign-in, team score, King Queen and historical archive sources. A season revision replaces the previous version of the same season. Counting all versions would repeat the games.

## Date-by-date reconciliation

League 521 is Fall 2026 Rotating Pairs Wallyball (Import Review), revision 39. Each of the ten Recorded dates has seven court scorecards with six positions per court. Each consecutive pair of games uses one of the three team combinations defined by the four saved pair positions. All 413 recorded results are ordinary games with two scores, one winner and a winning score at the saved target. Sixty-four courts have all six scores. Six courts have a partial scorecard.

| 2026 date | Week status | Courts | Complete game scores | Missing score slots on recorded courts | WSR eligible | Chris/Erika pair W–L from scores |
|---|---|---:|---:|---:|---:|---|
| Sep 16 | Recorded | 7 | 42 | 0 | 0 | 2–4 |
| Sep 23 | Recorded | 7 | 42 | 0 | 0 | 4–2 |
| Sep 30 | Recorded | 7 | 40 | 2 | 0 | 5–1 |
| Oct 7 | Recorded | 7 | 42 | 0 | 0 | 3–3 |
| Oct 14 | Recorded | 7 | 40 | 2 | 0 | 5–1 |
| Oct 21 | Recorded | 7 | 42 | 0 | 0 | 4–2 |
| Oct 28 | Recorded | 7 | 42 | 0 | 0 | 2–4 |
| Nov 4 | Recorded | 7 | 42 | 0 | 0 | 5–1 |
| Nov 11 | Recorded | 7 | 39 | 3 | 0 | 2–4 |
| Nov 18 | Recorded | 7 | 42 | 0 | 0 | 4–2 |
| Dec 2 | Published | 7 | 0 | — | 0 | No scores |
| Dec 9 | Draft playoff | 7 | 0 | — | 0 | No scores |
| **Total** | | **84** | **413** | **7** | **0** | **36–24** |

The 14 December courts have no individual scores. WSR reports these as court-level issues and excludes them from the 420 recorded game slots. November 25 has no saved week. League 446 (`Rotate`, revision 2) has one December 1 draft week without courts or games. The older “TS Rotating Pairs Winter 2025” entry (29) uses the legacy combined format, with one team, no team score rows, no King Queen teams and no rotating season revisions. The HistoricalSeason archive contains Wall Warriors, with no additional Rotating Pairs season.

## Exclusions and individual identities

These combinations are mutually exclusive and reconcile to the coverage count.

| Evidence issues reported together | Completed games | Incomplete slots |
|---|---:|---:|
| Unlinked player and unknown participation | 408 | 0 |
| Unlinked player | 5 | 0 |
| Unlinked player, unknown participation and missing scores | 0 | 6 |
| Unlinked player and missing scores | 0 | 1 |
| **Total excluded** | **413** | **7** |

Every recorded court lacks at least one canonical player identity. Across the 28 historical pairs, 6 have both member identities linked, 9 have one, and 13 have neither. These are 21 linked seats representing 20 distinct players. None of the 39 league revisions contains an individual court attendance decision or a dated replacement. On a court with zero linked identities, the adapter reports missing player links even though appearances are also unverifiable. Both leagues have confirmed Wallyball classification. Week status, sport, duplicate detection and score targets excluded none of the 413 completed results.

Chris Allport is permanent player 1. His current pair membership was saved at revision 27. On the original historical roster, pair 8's first position remains unlinked; Erika's position is linked. That pair has 60 completed results. Three separate dates match a six-game, four-win summary. There is no evidence identifying any one of those rotations as Chris's personal 4–2. The published player documents and game-to-player links credit him with zero Rotating Pairs games. A profile showing six cannot be reconciled to this Development publication. Establishing individual credit requires reliable dated lineup evidence for both sides, including any substitutions. The existing court scorecard's **Player Attendance / Subs** controls support reviewing individual games.

## Replay, correction and regression tests

The audit read the publication's own cutoff and parameters, replayed both models against the complete source evidence, and replayed them again after omitting Rotating Pairs. All 103 rated players in each model matched their published game counts, estimates and official ranks (rating tolerance 0.0000001). No rating or rank changed when Rotating Pairs was omitted. Chris remained at Current Skill 1822.650054 (pool rank 7) and All Time Career 1844.254442 (pool rank 8). Both fits were run in memory. No database publication, attendance, score or standing needed rewriting.

The audit also found an independent extraction bug. When a manager explicitly recorded an absence with no replacement, the WSR adapter inserted player ID zero and rejected the whole game. The Rotating Pairs participation rules leave that seat empty. WSR now uses the remaining verified participants for that game. Unknown attendance and unresolved identities still exclude a game. Development has no such absence records, so this correction has zero effect on these rankings.

The SQL integration fixture exercises all six game positions, multiple dates, distinct team combinations, a named substitute, an explicitly empty seat, a split substitute, an incomplete score, and a historical scorecard with and without verified attendance. Including a verified six-game, four-win rotation changes both model estimates in the fixture. Official standings are compared before and after extraction. To repeat the Development comparison with a configured local Development connection, run:

```powershell
dotnet run --project tests/wallyball -c Release -- --rotating-coverage 1
```
