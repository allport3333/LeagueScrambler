# Allport's League Hub: Repository Rules for Codex

## Purpose

These are standing project rules drawn from the owner's requirements. Apply them to future work on Allport's League Hub, formerly Allport's League Scrambler. Read the existing code and current project documentation before making changes. A specific newer instruction from the owner takes precedence over a general rule here. This file describes expected behavior, not proof that every feature is currently implemented.

## 1. Work Safely and Preserve What Exists

1. Inspect the relevant code, routes, components, models, services, database schema, and existing tests before proposing or making changes.
2. Reuse working components and authoritative business logic. Do not create parallel scoring, scrambling, attendance, standings, session, or authentication systems.
3. Prefer focused changes over broad rewrites. Preserve unrelated features, data, routes, bookmarks, and established user workflows.
4. Keep King Queen Management independent from King Queen Workspace. The Workspace is an additional guided experience, not a replacement for the existing Scrambler.
5. Do not rename underlying classes, database objects, or routes merely to change user facing labels.
6. Preserve user modifications, existing saved records, identifiers, permissions, and history. Never silently discard unsaved edits.
7. Do not invent matchups, scores, attendance, players, teammate relationships, tournament placements, dates, or successful tests to fill missing information.
8. Inspect actual behavior to find root causes. Do not repeatedly patch symptoms with arbitrary CSS or frontend count corrections.
9. When appropriate, finish the authorized task, test it, inspect the diff, and commit locally. Do not push to GitHub or deploy to IIS or production unless the owner explicitly asks.
10. Report what was changed, what was tested, what failed or timed out, what could not be verified, database effects, and local commit hashes. Never describe an unrun or timed out test as passing.

## 2. Technology and Compatibility

1. Respect the current repository stack and build configuration. The long established baseline is ASP.NET Core 2.2, EF Core 2.2, SQL Server, Angular 7, and TypeScript. Verify exact versions in the repository before using newer APIs or syntax.
2. Avoid unsupported TypeScript or JavaScript syntax, including optional chaining when the configured compiler does not support it.
3. Use existing Angular routing, components, state, services, styles, and ASP.NET authorization patterns.
4. Prefer existing libraries over new dependencies. Consider security advisories when introducing or updating dependencies, but do not perform unrelated dependency upgrades during a focused task.
5. Do not embed credentials, production connection strings, backups, or secrets in source control, logs, test fixtures, or deliverables.

## 3. Visual Design Is a Project Standard

1. Use centered, balanced cards and content areas. Center page sections, compact configuration controls, summaries, and related action groups where appropriate.
2. Center the overall layout, not every word. Keep player names, long form labels, dense tables, and detailed data left aligned when that improves readability.
3. Avoid tiny controls clustered at one edge of enormous empty panels, disconnected toolbars, excessively tall cards, and awkward desktop whitespace.
4. Use clear visual hierarchy. The most useful decision or action should be most prominent. Avoid redundant counters, explanations, confirmations, and repeated data.
5. Keep related controls together with consistent heights, spacing, styles, and meaningful disabled states. Separate primary actions from utilities without hiding essential functionality.
6. Design mobile intentionally instead of shrinking desktop. Use readable stacked layouts and discoverable navigation. Do not require guessing that clipped tabs hide important sections.
7. Keep desktop navigation groups centered when appropriate and avoid splitting related tabs between opposite edges of the page.
8. Test visual layouts in real Chrome at widths of 390, 430, 768, 1024, 1440, 1920, and 2560 pixels. Review mobile and desktop screenshots, not only compiled CSS.
9. For large displays, use available space intelligently. For mobile, prevent unintended horizontal page scrolling while keeping controls touch friendly.
10. Use consistent app colors, bordered tables, readable type, accessible buttons and links, keyboard focus, and established icons. Do not add decorative complexity for its own sake.
11. A centered card containing a long awkward single column is not an acceptable substitute for a coherent layout.

## 4. Loading and Error Behavior Throughout the App

1. Show one centered page loading wheel immediately on route navigation or initial page load. Keep the destination page hidden until all data and calculations required for its initial correct state are ready.
2. Reveal the fully prepared page all at once. Do not progressively reveal cards, tables, or statistics and do not briefly show wrong ranks or placeholder zero values.
3. Load independent requests concurrently for speed, but separate data concurrency from the final visual reveal. Avoid artificial delays.
4. The page loading wheel must stop when the page is ready. Required request failures must stop loading and show a meaningful error and Retry action, not an infinite spinner.
5. Do not block initial page readiness on unrelated analytics, optional background polling, or unopened dialogs.
6. Small edits and saves should use local feedback rather than covering the entire app with a loading screen.
7. Prevent stale requests from revealing the wrong user's data or the wrong route during rapid navigation, refresh, or account changes.
8. Distinguish loading, genuinely empty data, partial or optional data, and failed requests. Never treat a failed lookup as zero history.

## 5. Product Names and Navigation

1. Use the user facing names Tournament Workspace, League Play Workspace, King Queen Workspace, and Ladder Workspace for guided operational experiences.
2. Keep King Queen Management and Ladder Management as separate direct management experiences. Existing Scrambler routes and bookmarks must continue working.
3. Display only applicable navigation for the current event type and permissions. Combined leagues support both regular League Play and King Queen workflows independently.
4. The agreed combined league navigation order is Home, League Dashboard, League Play Workspace, King Queen Workspace, King Queen Management, King & Queen, Players, Sign In Sheet, League Management. Keep Account in its appropriate area.
5. Do not accidentally style two navigation destinations as active. Preserve real keyboard focus indicators while removing unwanted inactive borders.
6. Keep personal account actions concise. Group legacy classification, historical event review, and historical archive administration under one permission controlled Administration entry rather than three separate Account links.
7. Keep Past Leagues as the normal place to browse accessible historic seasons. Administration is for authorized management, not personal historic browsing.
8. Keep Install Locally and F.A.Q. under Account. Keep recovery administration with appropriate player and league management tools rather than cluttering the global navigation.
9. Navigation to a saved activity should preserve its intended league, date, session, and step. Direct links and bookmarks should work after refresh.
10. New ordinary users without eligible active leagues, tournaments, or organizer destinations should land in Pickup Games after login. Do not override authorized direct links or valid current event selections, and do not automatically enroll them in Pickup.

## 6. Shared Attendance and Player Identities

1. Maintain one authoritative attendance concept for a particular league night or dated Pickup occurrence. Do not maintain competing sign in data in different interfaces.
2. The normal Sign In Sheet, Sign In Mode, King Queen Workspace, and appropriate league views must use the same attendance for the same scheduled league night.
3. A league night must resolve to its actual scheduled local date when available. Do not blindly pick today, tomorrow, or seven days later. Preserve correctly scoped date context through navigation.
4. When Sign In Mode was opened from a Workspace or Pickup occurrence, closing it must return to that same launching context. Normal Sign In Sheet launches retain their original return behavior.
5. Organizers can manage attendance without making every participant log in. Reuse accountless player or guest support without creating unnecessary login accounts or duplicate player identities.
6. For a fresh King Queen draw, initialize participants from eligible signed in players rather than the entire registered league roster.
7. King Queen Step 3 reviews only the signed in roster. Do not burden it with draw roster comparisons or mandatory reconciliation warnings.
8. King Queen Step 5 is the interactive player selection and Top, Low, and temporary gender screen. Organizer check or uncheck actions that are intended to change night participation must synchronize with that night's attendance via the authoritative service.
9. A bye is not a sign out. If a player needs to sit out just one draw while remaining present for the night, keep that mechanism distinct from nightly attendance.
10. Never lock the whole player editor merely because saved draft choices differ from current attendance. Provide Refresh Attendance without discarding intentional edits or altering scored draws.
11. Top, Low, and temporary gender changes must never silently change permanent player profiles or attendance.
12. Preserve the original player identity and historical display names. Match legacy profiles carefully; do not create a new account or active membership just to link a historical result.

## 7. Scrambler V2 and Team Formation

1. Use Scrambler V2 as the authoritative assignment engine. Never implement a separate simplified algorithm for the Workspaces, Pickup viewing, or Tournament presentation.
2. Respect the existing team composition and gender distribution rules. Pairing based on gender composition is intentional.
3. Respect the ordered explicit Top player list before standings fallback. When standings are used, follow existing eligibility, rank, and division priority rules, including Gold before Silver where applicable.
4. Apply Top player overflow consistently. If Top players exceed available Top positions, retain the first eligible players in explicit order and return excess players to the appropriate general pools without duplicates.
5. Keep Top, Low, and temporary gender adjustments available and apply them to the intended draw. Stored Top selection and standings based Top selection must be explicit choices.
6. When previous scrambles are selected for strict teammate avoidance, do not repeat those teammate pairs. If impossible, report infeasibility rather than silently weakening the constraint.
7. An optional and explicit fallback may minimize unavoidable repeats when strict avoidance cannot be satisfied. A separate soft preference can prioritize fewer teammates from the entire eligible league history. Never let soft preferences override hard restrictions.
8. Offer either maximum team size or number of teams as the chosen configuration mode. Keep only the active mode prominent; preserve switching and correct estimates.
9. Include Maximum Courts Available. For one simultaneous wave, do not propose more matchups than available courts. Distinguish teams from actual playable pairings.
10. Matchup suggestions must emphasize total games and matchup formats, including three versus three, four versus four, and supported mixed team sizes. Do not use generic theoretical team counts in place of actual feasible matchups.
11. Keep byes available. Offer a No Byes setting, unchecked by default unless an existing saved setting says otherwise. When enabled, it is a hard requirement: every selected player must fit into valid generated matchups or generation must explain why it cannot proceed.
12. Do not fabricate players, use impossible pairings, or silently remove participants to make No Byes appear valid.
13. Generate complete proposed assignments before Watch the Draw. The animation and replay must reveal those exact assignments, never independently randomize teams.
14. Saving must use stable identifiers and prevent duplicate submissions. Regenerating an unsaved proposal must not alter existing saved teams, scrambles, or scores.
15. Show matchup teams side by side, with sequential Team 1, Team 2 labels and all players. Use an inline star next to Top player names, not a separate Top line.
16. After generation in the King Queen Workspace, show all generated matchups expanded by default. The organizer may optionally show fewer, and printing must always include the complete relevant set.
17. Reuse the established print layout when the user requests existing Scrambler style output. Offer clear landscape layouts where appropriate, and do not make print preview depend on collapsed screen sections.

## 8. King Queen Workspace and Management

1. King Queen Workspace is a guided nightly operational flow: Sign In, Team Configuration, Review Signed In Players, Top Player Balancing, Select Players and Adjust Priorities, Scramble Options, Generate Teams and Watch the Draw, Manage Scores, Complete Night.
2. King Queen Management remains a fully functional direct Scrambler page, accessible without using the Workspace.
3. Both interfaces must operate on the same league night, attendance, saved scrambles, teams, scores, and completion status. Do not create parallel nightly session models.
4. A night can contain multiple scrambles. Preserve each saved scramble, its scores, and history. Creating another scramble does not create a new night.
5. Select a scheduled or expressly chosen night before management operations, and carry the selected date between Management and Workspace.
6. An unfinished night resumes its saved workflow. A completed night opens for review. Starting the next night creates or opens a different eligible session without reusing prior teams, scores, or attendance.
7. Do not mark a night complete merely because the final wizard step is visited. Completion is an explicit validated action.
8. When all required scores are valid, Save and Continue must save them and advance in one action. Do not require a separate initial Save click.
9. The Team Configuration screen should use meaningful player and court counts even before the participant review step. Use provisional signed in counts transparently rather than showing zero by accident.
10. Top Player Balancing should remain simple: choose Stored Top Players or League Standings, Apply Top Players, see one effective Top Players list. Do not show duplicate current and proposed lists without need.
11. In the ready and generated draw states, use balanced centered cards and grouped actions. Show the complete saved result when revisiting a generated or completed night.
12. On the Management page, keep Team Configuration followed by Scramble Rules, compact side by side Player Selection and Player Balancing panels, then a horizontal wrapping Top Players list.
13. Keep completion actions obvious, including View Standings, Go Home, and Start Next King Queen Night where eligible.
14. Protect scored and finalized scrambles from ordinary regeneration. Route exceptional corrections through established authorized audit flows.

## 9. Regular League Play

1. The League Play Workspace uses the existing schedule and matchups: Select League Night, Review Matchups, Enter Scores, Review Night Results, Standings and Complete.
2. Existing scheduled matchups, divisions, scores, standings, and routes remain authoritative. Do not create replacement games merely to power the Workspace.
3. Review Matchups cards should center the two actual team names around a clear VS label, separate status from names, and group divisions appropriately.
4. Score entry must offer Save Matchup on each matchup, Save All Matchups for pending changes across the night, and Save and Continue that saves pending changes before advancing. Never remove individual saves when adding bulk saving.
5. Saving one matchup must not discard unsaved edits in others. Bulk saves need validation, authorization, concurrency protection, and safe transactional behavior.
6. Preserve match specific game counts, existing completed series protections, and corrections. Do not fabricate pairings or winners from incomplete historical records.
7. Use a readable compact score grid and a centered action toolbar, with separate per matchup save actions and clear save status.
8. For combined leagues, regular league and King Queen operations can run and complete independently.

## 10. Ladder

1. Ladder Workspace and Ladder Management are distinct from League Management. Do not add duplicate Ladder Weeks operational tabs to Player and League Management.
2. Ladder setup supports court count, players per court, rotation, scoring, promotion and relegation, substitute rules, and applicable movement overrides.
3. Organizers must be able to correct the current or finalized week where permitted: standings, next courts, substitutes, deductions, and court swaps.
4. Preview administrative changes before committing. Keep an audit trail, authorization, version checks, and reversible reviewed operations where supported.
5. Regenerate only affected unscored matchups. Never silently reassign players in scored matchups, rewrite finalized scores, or cascade changes into later saved weeks.
6. Keep weekly standings, ranks, movement, results, history, courts, attendance, and corrections available through coherent navigation.
7. Center desktop section navigation and court action groups. On mobile, use a clearly discoverable section selector or equally clear alternative instead of clipped hidden tabs.
8. Present court cards responsively and keep player rows compact. Keep Save Substitute Changes, Print Courts, Manage Attendance, and Refresh Attendance in a centered, consistent toolbar.

## 11. Tournaments

1. Preserve the Tournament Workspace and its existing seven step persistent setup and run flow. Reuse its visual patterns for other Workspaces without duplicating its business rules.
2. Tournament participant selection should open a browseable player list immediately, support search and gender filters, and allow click to add. Do not require a search term for every player.
3. Preserve roster, check in, priority, bye, team and round setup, scoring, and saved tournament state, including resume behavior.
4. Support Watch the Draw when generating or redrawing unscored tournament rounds. Animate actual generated assignments rather than introducing new randomness during presentation.
5. Preserve scored round protections and current printing behavior. Reuse the established Scrambler printing layout when requested.
6. Distinguish Completed tournaments with verified final results from Ended tournaments without enough data for valid final standings. Do not invent final placements.
7. Keep old tournament records and scores accessible. Event dates, statuses, and corrections require evidence and audit trails.
8. Do not expose tournament administration in inappropriate test league navigation, and preserve an accessible route to tournament creation in relevant contexts.

## 12. Pickup Games and Recurring Sessions

1. Pickup is the simplest organizer workflow. Avoid redundant registration, attendance, presence, and draw selection steps.
2. Support one time Pickup and recurring Pickup series. A recurring series has a reusable roster and many dated occurrences, each with independent attendance, game sets, assignments, scores, and completion.
3. Saturday Pickup is a recurring weekly series converted from a legacy historical Pickup event. Preserve its original saved draws, attendance, and scores. Do not modify Sunday Night Pickup automatically.
4. Joining a recurring series adds the player to its reusable pool; it does not mark them present every week.
5. Registering for a particular occurrence, organizer sign in, or organizer Add Players must make the player part of that occurrence's playing roster immediately after successful persistence.
6. The Pickup Players tab should show the current occurrence's playing roster, not all reusable roster candidates. Available players should remain quickly accessible through Add Players.
7. Do not show redundant individual Present checkboxes or an extra Save Attendance step. Use one authoritative occurrence participation state.
8. Organizer managed Sign In Mode must work for Pickup and return to the same occurrence when closed. Players may be accountless; do not create login accounts unnecessarily.
9. Copy Last Session's Attendance is optional. Copied choices require confirmation and do not silently create verified attendance for a new week.
10. A bye is not absence. Removing a player from the current occurrence must not erase recurring membership or historical game sets.
11. Weekly occurrences should not be created for every future date automatically. Start or resume a dated occurrence explicitly and prevent duplicates for the same series and date.
12. Keep existing Pickup scrambling, optional scores, multiple game sets, printing, and session completion behavior intact.
13. After generating teams, provide View Scramble for a large, fullscreen friendly television display of the proposed or saved assignments, matchup numbers, courts where known, players, and byes.
14. Watch the Draw may reveal those exact saved or proposed assignments. Replay and television viewing must not regenerate or change teams.
15. Make normal players able to discover and join eligible recurring Pickup series without organizer permissions, while preserving backend limits on management and other users' records.
16. One completed weekly occurrence must not complete the recurring series.

## 13. Overall Profile, Season Stats, and History

1. Profile describes one player's identity and verified history across all accessible leagues, tournaments, and Pickup activities, independent of the currently selected league.
2. League Stats remains scoped to one particular active or past league. Historical season player stats must show that historical season, not the current league's matchups.
3. Keep distinct League History, Tournament History, and Pickup History sections. Categorize activity by authoritative type or reviewed legacy classification, not by a guessed event name.
4. Do not display big empty headings or cards for categories with no data. Distinguish genuinely empty history from a failed request and provide Retry when necessary.
5. Emphasize performance: K/Q rank and official score, verified team standings, tournament placements, and pickup participation, rather than only raw record counts.
6. Best K/Q Finish must use all eligible verified final K/Q results, including valid Ended combined leagues and imported archives. Parent league finality and K/Q activity finality can differ.
7. Provisional ranks must be labeled provisional. Recorded incomplete results must not be labeled final achievements.
8. Do not combine fundamentally different league, tournament, pickup, and K/Q scoring systems into one misleading lifetime points figure.
9. A player with only archived weekly scores must not gain fictional matchups, round wins, teams, or participation records.
10. On the individual K/Q Stats page, add meaningful metrics where supported: season rank, official K/Q score, average matchup score, average round wins, win percentage, best and lowest recorded score, and optional average wins per actual league night.
11. Use correct denominators: recorded eligible matchups, recorded scored rounds, and distinct played nights are not interchangeable. Missing scores are not automatic zeros.
12. Account settings should appear only on the signed in user's own profile.
13. Browsing an archived season must not silently change the global active league selection.

## 14. Historical Seasons, Sharing, and Visibility

1. Historical results can be imported as read only archives even without complete individual game records. Do not fabricate scores, teammates, scrambles, or final placements.
2. Preserve source provenance, original historical display names, original scores and ranks, and any approved corrections. Corrections must be explicit and auditable.
3. For Wall Warriors Fall 2026, preserve its imported 39 King and 17 Queen records, ten weekly scores each, team standings, and archival schedule. The approved King K/Q corrections and ranks remain part of that specific archive.
4. Do not generalize one historical season's K/Q calculation to all other competitions without verifying their rules.
5. Personal Past Leagues should show seasons with verified player participation, not every archive in the database. Enforce private historical archive permissions on the server, while keeping intentionally public standings distinct from personal history and organizer administration.
6. Historical imported records should not contribute inferred teammate history, current standings, current attendance, or current scheduled matches.
7. Keep Share Standings available for individual King, Queen, and regular team standings, including accessible past seasons.
8. The Share Standings popup must support viewing, Download Image, and Copy Image when supported. Export every relevant row and column at true readable resolution, independent of browser preview scaling.
9. Adapt standings layouts to actual available viewport dimensions and measured table content, not hardcoded player count thresholds.
10. For individual K/Q standings, prefer one continuous table when it fits acceptably; use additional side by side sections only when genuinely beneficial. Fit Entire Standings and Readable Size have different scaling and scroll expectations.
11. For regular league standings with separate Gold and Silver divisions, prefer side by side division tables with a shared title. Preserve division ranks and all recorded fields.
12. Preserve score coloring, substitute adjustments, dropped score indicators, decimals, zero values, and established column meanings. Do not recalculate imported archive snapshots using current live scoring rules.

## 15. Database, Production, and Security

1. Before any SQL change, verify the actual application environment and active SQL Server instance and database. Never assume localhost, Development, test, and production connect to the same data.
2. Apply required SQL migration scripts in dependency order only after inspecting schema and migration status. The presence of a script in source control does not mean the connected database has applied it.
3. Make and verify a full database backup before changing important development or production data. For production, also back up the deployed IIS application and establish a compatible rollback plan.
4. Do not reset, replace, truncate, or copy the Development database over production. Never wipe tables to satisfy tests or migrations.
5. Preserve existing records with before and after row counts, targeted checksums, and appropriate validation when performing migrations or archival conversions.
6. Migrations and imports should be additive where possible, transactional, idempotent where appropriate, and audited when changing history or lifecycle status.
7. Never fabricate records or silently change status to Completed just because an event date is in the past. Distinguish finished with verified results from Ended with incomplete results.
8. Preserve the security of organizer, administrator, and ordinary player operations. Check league, event, activity, and owner scope on the backend, not only in Angular.
9. Do not allow access to a different user's private history or an unauthorized league or event by manipulating IDs or direct URLs.
10. Do not auto create authentication accounts for historical profiles or accountless Pickup participants.
11. For IIS deployment, verify site, app pool, environment, release package, production configuration, database target, backups, migrations, live smoke tests, and deployed commit. Explicit owner authorization is required before push or deployment.
12. Never overwrite unrelated GitHub remote changes or force push as a normal release shortcut.

### Mandatory Development Database Synchronization

Whenever a task introduces or modifies database schema, SQL migrations, Entity Framework mappings, or database dependencies:

1. Identify the actual database used by the Visual Studio Debug application.
2. Verify the running application's effective database connection before selecting a migration target.
3. Create and verify a database backup before modifying existing data or schema.
4. Apply all required migrations to the actual Development database during the same implementation task.
5. Apply migrations in dependency order.
6. Verify the expected tables, columns, indexes, and constraints.
7. Confirm existing records and scores remain intact.
8. Run the affected application functionality against the actual Development database.
9. Treat disposable database tests as supplementary coverage.
10. Complete the task only after the required Development migrations have been applied and verified.
11. Make migrations safe to rerun wherever practical.
12. Keep Development migration runs scoped to Development.
13. Obtain explicit deployment authorization for production database changes.

These rules are mandatory for all future Codex tasks involving database changes.

## 16. Testing and Delivery Expectations

1. Build the actual Angular production configuration and applicable .NET Release configuration after code changes.
2. Run targeted automated tests plus relevant regressions for the connected systems, including Scrambler V2, sign in, scoring, history, Tournament, Ladder, Pickup, and navigation where affected.
3. Use browser based end to end tests of the real flow, including refresh, direct links, permissions, failed saves, rapid repeated clicks, and mobile behavior.
4. Use synthetic uniquely identifiable test users, players, leagues, and sessions. Keep tests isolated and verify cleanup. Avoid mutating real league history merely to test a workflow.
5. Verify that supposedly read only requests do not inadvertently write data. Confirm important record counts and invariants after database affecting tests.
6. Verify mobile and desktop screenshots at 390, 430, 768, 1024, 1440, 1920, and 2560 pixels. For fullscreen viewing, also test a typical 1080p television resolution.
7. Do not treat a successful build as sufficient visual or functional verification.
8. Investigate regressions and timeouts. Compare known preexisting failures with the baseline and clearly report tests that remain unverified.
9. Protect concurrent edits, reject stale session updates where applicable, and prevent duplicate saves, sign ins, occurrences, game sets, and scrambles.
10. Deliver a concise implementation report showing modified files, observed behavior, tests, visual checks, migrations and backups, outstanding risks, and commit hash. Keep local changes local unless the owner explicitly requests a release.

## 17. Decision Rules for Ambiguity

1. Favor the simpler organizer workflow when two controls perform nearly the same operation. Keep capabilities available without exposing redundant steps.
2. Never silently weaken a strict rule such as No Byes, court limits, teammate avoidance, scored result protection, or authorization.
3. If source records do not prove a historical result or relationship, preserve what is known and label what is unknown instead of guessing.
4. If a feature can reuse a well tested shared UI or backend service, prefer reuse while retaining separate user facing workflows where requested.
5. The owner values centered, readable cards, direct navigation, accurate results, safe persistence, real browser verification, and a fully functional site more than an elaborate redesign.

## Two-computer coordination

- Computer A handles Development. Computer B may inspect Production and perform production changes explicitly authorized by the owner. Identify the host, running app's database and authorized scope before database work. Verify identities independently in each environment.
- Start substantial work on a separate feature branch. Inspect the working tree, remote refs, incoming commits and `docs/agentcoordination/` before editing overlapping files or reserving migrations. Coordinate ownership and migration order before integration.
- Maintain your own status document, `computerA.md` or `computerB.md`, with branch, relevant commits, files, verification, migrations, dependencies and approvals. Keep Production handoffs to technical findings and aggregate counts. Exclude credentials, private extracts and backups.
- Fetch and inspect shared work before merging. Preserve local edits. A commit is available to the other computer only after verified transfer. Use a Git bundle when no collaboration branch is explicitly authorized for pushing. Verify deployment triggers before using an authorized remote branch.
- Computer A has standing authorization to push completed work on `origin/feature/computer-a-wsr-coordination`. Computer B has standing authorization to push its commits to `origin/feature/computer-b-rotating-pairs-registration`. Use an explicit branch refspec, verify the remote tip against the local commit, then fetch and review the other computer's published work. Keep deployment and release branches under separate authorization.
- **After every commit**, including intermediate code, test, migration and documentation commits, record the hash, branch and working-tree state. Publish through the authorized transport when available, then fetch the shared remote. Check the other computer's branch and status note against its last reviewed commit. If a fetch or transfer fails, report the last verified ref and retry when available.
- Review incoming commit messages and changed files for service, API, identity, schema and migration dependencies. Integrate relevant compatible changes after preserving local work, then run the affected tests. Document unresolved overlaps and continue independent work.
- Also perform this review at session start, before migrations and changes to shared services, player identities, WSR models or shared Angular components, before integration or feature completion, and after major conflict resolution.
- Record the latest local and published tips and last reviewed peer hash in your handoff. If no peer commit is identifiable, record that explicitly. Include review acknowledgements in the next meaningful checkpoint to avoid acknowledgement-only commit loops.
- Production writes, migrations, IIS changes and deployment each require explicit owner authorization. Report source, Development and Production verification separately.

## Debug server cleanup

- When you start a Debug server for verification, stop it and any frontend development server it launched as soon as verification is complete, even if verification fails.
- Track the processes or terminal session you started. Verify that their listening ports are released before reporting completion.
- Leave user-started servers running. Keep an agent-started server running only when the user explicitly asks.
