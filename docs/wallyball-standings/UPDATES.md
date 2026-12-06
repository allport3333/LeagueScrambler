# Production Rating Calculation and Automatic Updates

## 1. Initial Production Calculation

The production application must be able to perform the initial historical Wallyball rating calculation entirely through the administrator interface.

Do not require Visual Studio, Codex, manual SQL execution, or access to the production server desktop.

After deployment and database migration, an administrator must be able to navigate to **Administration → Overall Wallyball Standings** and click **Calculate Initial Ratings**.

The application must then:

1. Read all eligible historical Wallyball game results from the production database.
2. Calculate Current Skill and All Time Career ratings for every eligible player.
3. Save the calculated ratings and historical rating information.
4. Display progress and calculation status in the administrator interface.
5. Publish the complete rankings only after successful calculation.
6. Handle failures safely without corrupting existing data.

The calculation must run asynchronously on the server, independently of the administrator's browser session.

Use existing background job infrastructure, such as Hangfire, if available and appropriately configured.

The calculation must be secure, recoverable, and restricted to administrators.

## 2. Automatically Update Ratings Whenever Relevant Data Changes

**This is a mandatory requirement. The ratings must stay synchronized with the application's actual player and game data without requiring administrators to manually recalculate them.**

Whenever a relevant player or competitive result is saved, edited, deleted, restored, or corrected, the system must automatically determine whether the change affects Wallyball ratings.

Relevant changes include:

1. Saving new King Queen game results.
2. Editing or correcting King Queen scores.
3. Saving Regular League Play results.
4. Editing or correcting Regular League Play scores.
5. Saving or changing Rotating Pairs results.
6. Saving or changing Ladder results.
7. Saving or correcting tournament games.
8. Saving or changing scored Pickup games.
9. Voiding, deleting, restoring, or replacing previously rated results.
10. Finalizing previously incomplete games.
11. Changing actual game participants or team assignments.
12. Adding, removing, or correcting substitutes.
13. Importing historical league or tournament results.
14. Correcting historical player identity associations.
15. Merging or linking duplicate player profiles through existing authorized workflows.
16. Correcting a competition's Wallyball sport classification.
17. Any other change that affects which player participated, who they played against, who won, or the final score.

Changes to unrelated player information, such as an email address, profile picture, or display preference, must not trigger unnecessary rating recalculations.

Adding a player to a roster or signing them in without an actual completed game must not count as a new rating result.

## 3. Automatic Recalculation Workflow

When an eligible change is successfully saved:

1. Complete the original save transaction normally.
2. Reliably record that the rating data has changed.
3. Mark the published rating snapshot as needing recalculation.
4. Schedule or enqueue a background rating update.
5. Process the affected rating data.
6. Recalculate both Current Skill and All Time Career as necessary.
7. Validate the resulting ratings.
8. Atomically publish the updated standings.
9. Update the administrator interface with the latest calculation status.

Do not make users wait for the entire rating calculation before their game score save completes.

Do not perform a complete historical rating calculation synchronously inside an ordinary score saving API request.

Use a reliable transactional outbox, persisted revision mechanism, or equivalent existing infrastructure so a successful score save cannot silently lose its required rating update.

## 4. Handle Multiple Saves Efficiently

Administrators may save numerous games during one King Queen night or complete an entire league matchup at once.

Do not start a separate full database recalculation for every individual score.

Combine closely related changes into an efficient calculation job.

Requirements:

1. Coalesce rapid successive updates.
2. Prevent duplicate concurrent recalculation jobs.
3. Detect changes occurring while a calculation is running.
4. Ensure new changes are not lost.
5. Avoid unnecessary repeated full historical calculations.
6. Retry failed jobs safely.
7. Ensure saving several games in quick succession ultimately produces ratings based on all successfully saved results.

Initially, a full deterministic historical recalculation is acceptable if performance is reasonable.

Incremental recalculation may be used when it can be proven correct.

Because opponent and teammate ratings are interconnected, changing one historical game may affect many subsequent rating calculations.

Do not assume that updating only the directly involved players is always mathematically correct.

## 5. Automatically Refresh the Administrator Standings

The Overall Wallyball Standings page must reflect saved changes without requiring administrators to click Recalculate Ratings.

When the page is open:

1. Display the latest published ratings.
2. Indicate when newer results are waiting to be processed.
3. Show when recalculation is running.
4. Automatically refresh the leaderboard after a successful calculation.
5. Update Current Skill and All Time Career standings.
6. Update player detail views and rating histories.
7. Show the last successful calculation time.
8. Display an actionable error if automatic recalculation fails.

Use existing application notification or polling infrastructure as appropriate.

Do not require a browser refresh to see completed rating updates.

**The expected behavior is that after I save a completed Wallyball game, its effect on the rankings appears automatically once the background calculation finishes.**

## 6. Preserve Data Integrity

The system must ensure:

1. A game is never counted twice.
2. An edited score replaces the previous result instead of adding a second rating event.
3. Deleting or voiding a game removes its rating influence.
4. Restoring a game restores its influence exactly once.
5. Changing a player's participation correctly attributes the game to the actual participants.
6. Historical corrections update all affected ratings.
7. Failed recalculations preserve the previous successful standings.
8. Older jobs cannot overwrite calculations using newer data.
9. Repeated processing of the same change is safe.
10. Current Skill and All Time Career remain consistent with the same authoritative source data.

All calculations must remain deterministic and tied to an identifiable source revision and algorithm version.

## 7. Manual Recalculation Remains Available

Keep the administrator action:

**Recalculate Ratings**

This is intended primarily for:

1. Initial production setup.
2. Major historical imports.
3. Algorithm version changes.
4. Troubleshooting.
5. Recovery from unusual data inconsistencies.

It must not be required for ordinary game score updates.

## 8. Acceptance Tests

Verify the following end to end scenarios:

1. Save a completed King Queen game. Both rating models refresh automatically.
2. Edit that game's score. Its prior contribution is replaced correctly.
3. Save several games consecutively. The system processes all changes without duplicate calculations.
4. Delete or void a previously rated game. Its influence is removed.
5. Restore the game. Its influence returns exactly once.
6. Correct a historical game. All mathematically affected ratings update.
7. Change the verified substitute in a game. The correct players receive rating attribution.
8. Import a historical season. Eligible games enter the calculations automatically.
9. Create a player profile without games. No unnecessary rating calculation occurs.
10. Change an unrelated profile setting. No unnecessary rating calculation occurs.
11. Save a game while a calculation is running. The later change is not lost.
12. Simulate a failed background job. Previously published ratings remain intact.
13. Open the admin leaderboard during recalculation. It remains usable and shows the correct status.
14. Finish a recalculation while the leaderboard is open. The displayed rankings refresh automatically.
15. Restart the application while a calculation is pending. The system can recover and complete the work.
16. Verify no ordinary player can trigger the initial calculation or manual recalculation.

## Final Requirement

**The Wallyball Skill Rating system must be continuously maintained by the production application itself.**

After the initial historical calculation, every successfully saved change that materially affects verified Wallyball game results or player participation must automatically trigger the appropriate rating refresh.

Both Current Skill and All Time Career ratings must stay synchronized with the authoritative production data.

The system must require no ongoing involvement from Codex, Visual Studio, the development computer, or manual administrator intervention during normal operation.
