# Computer A handoff

**December 6, 2026.** BeastAllport, verified Visual Studio Debug catalog `LeagueScramblerDev`. Branch `feature/computer-a-wsr-coordination`. The last previously published A commit was `6a6a07e`. Use `git log -1 --format=%H -- docs/agentcoordination/computerA.md` to identify this checkpoint.

- Reviewed and incorporated Computer B's branch through `13de642` by fast-forward before the audit. Its Rotating Pairs source-policy changes are included. No conflicting migration was found.
- Completed the King Queen designation audit, generation-time recording in Management and the nightly wizard, and administrator inspection from WSR game evidence. WSR mathematics remain at 1.2. [Results and reproduction](../wallyball-standings/audit/TOP-PLAYER-DESIGNATIONS.md)
- Migration `tools/pickup/024-KingQueenPriorityHistory.sql` was applied after a verified full backup on A. B should run the normal backup and deployment procedure on its own target when authorized. The single historical reconstruction on A depends on matching local workflow versions and is no guarantee about B's data. No Production investigation or deployment by A.
- Angular production compilation, 77 Angular tests, .NET Release, WSR model and isolated SQL checks, standings Chrome and the combined nightly wizard Chrome tests passed. The Scrambler V2 timer test passed with Node's interpreter and failed at its real-time yield assertion with default Node. The separate tournament deletion browser test has stale theme and round navigation expectations. The reviewed event-owned FK allowlist now handles the priority and facility links. All Development tournament test fixtures were cleaned up.
- Development's 64 MB data file cap interrupted rating republication during test runs. Increased the Development cap to 128 MB. Publication 29 succeeded with the identical source and skill fingerprints and identical player documents for both models as audited publication 19. Team, player association and score checksums match the pre-test baseline.
- Publish to the authorized A collaboration branch and verify its remote hash. For Production-specific historical evidence B can run the read-only inventory with a separately verified catalog and report aggregates. No Production operations are required by this change.

## Completed and verified on A

Development publication 18 included a reviewed profile with 35 Current Skill snapshots across 33 personal playing dates and two model-only dates. The history chart passed the Angular production build, .NET Release build, 77 Angular tests, WSR model and isolated SQL checks, and the Chrome standings regression. The seasonal fixture has 30 games over six playing dates. Chrome coverage includes eight widths from 390 to 2560 pixels, both themes, peak markers, calendar gaps, and a live historical correction.

| Commit | Change and affected area | Verification |
|---|---|---|
| `3dd8d6d` | Peak Current Skill on the WSR player detail page, standings API and rating history | Compared the peak with the published Development snapshots. Tested dated reliability, score corrections and the responsive detail view. |
| `a3e54ed` | Gender and sort-specific positions in the WSR standings API and Angular table | SQL fixtures covered both models, eligibility, ties, search and pagination. Chrome covered the gender and sort controls. Angular production build, 72 Angular tests and .NET Release build passed. |
| `937c4e6` | Rotating Pairs WSR adapter in `Services/Wallyball/RotatingSources.cs`, coverage audit and regression tests | Development replay, SQL integration tests, league-format checks and the isolated Chrome scorecard workflow passed. An explicitly absent player with no replacement leaves a vacant seat in the rated game. |

At Development publication 18, WSR 1.2 examined all ten scored Rotating Pairs dates. There were 413 completed games and seven incomplete score slots. Every scored court lacked a complete verified individual lineup. Including eligible Rotating Pairs evidence changed zero ratings and zero ranks across 103 rated players in both models. The audit was read-only and required no migration. [Date-by-date coverage and replay method](../wallyball-standings/ROTATING-PAIRS-COVERAGE.md)

## Prior coverage questions and Computer B's findings

B's published handoff reports 12 eligible games out of 462 scored in Production. The 420 imported games lacked verified individual attendance, and 30 other scored games lacked a complete identified lineup. See B's branch for the scored attendance workflow and the original verification. A has no Production access.

1. Identify the Production publication, algorithm version and cutoff for the reported six games and 4–2 record. Compare the published game-to-player links with the six dated source games, team assignments, scores and substitutes. Use identities verified on B.
2. Check whether links for historical scorecards resolve through the saved seats or reviewed imported roster. Report how many scored games still lack canonical identities and how many separately lack verified attendance. Pair-level standings and membership alone cannot establish an individual appearance.
3. Compare source coverage with the published run and its freshness. Record aggregate counts, overlapping exclusion reasons, and any application issue in B's own status file. Note whether findings describe B Development or Production. Any proposed Production write needs separate authorization.

Before either agent changes the Rotating Pairs adapter, imported identity mapping or associated schema, compare the other agent's transferred work and agree on who will integrate overlapping edits. No migration numbers are reserved by A.
