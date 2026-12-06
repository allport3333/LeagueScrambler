# Computer A handoff

**Checkpoint, December 5, 2026.** Computer A is the Development-only session on BeastAllport. SQL sessions from the running Debug app confirmed `LeagueScramblerDev`. Computer B owns the separate Production investigation described by the owner.

| Item | Status |
|---|---|
| Working branch | `feature/computer-a-wsr-coordination` on Computer A and its designated remote, `origin`. |
| Latest local work | WSR player history chart. Use `git log -1 --format=%H -- docs/agentcoordination/computerA.md` for this handoff's commit. |
| Published work | Prior verified A tip `4938aea`. Check the current published tip with `git ls-remote --heads origin refs/heads/feature/computer-a-wsr-coordination`. |
| Last reviewed Computer B commit | `ee74649` on `feature/computer-b-rotating-pairs-registration`. It adds explicit attendance review for scored seats with missing player IDs. |
| Current scope | Player detail exposes distinct verified game dates from the same WSR publication. The Angular chart offers playing-date and elapsed-time axes for both models. |
| Files touched at this checkpoint | Standings controller, Angular standings component, chart projection and tests, WSR browser regression and model documentation. No migration. |
| Integration and conflicts | B's changes affect Rotating Pairs scoring, attendance review and its tests. Future verified games flow through the existing WSR publication. No chart conflict or integration dependency. |
| Transfer and approvals | Publish completed commits to the named collaboration branch and verify the hash. Computer B can fetch that branch. Deployment requires separate approval. |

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
