# CODEX MASTER IMPLEMENTATION SPECIFICATION
# Allport's League Hub
# Universal Wallyball Skill Rating and Overall Wallyball Standings

## 1. PRIMARY OBJECTIVE

Build a comprehensive, persistent, database wide Wallyball skill rating system within Allport's League Hub.

The administrator page must be called:

**Overall Wallyball Standings**

The underlying rating system should be called:

**Wallyball Skill Rating (WSR)**

This system must evaluate individual competitive ability using actual verified Wallyball results across all supported competition formats and historical seasons.

The goal is to establish meaningful rankings based on:

1. Games won and lost.
2. Strength of opposing players.
3. Strength of teammates.
4. Actual points scored and allowed.
5. Victory or defeat margins.
6. Performance relative to expectations.
7. Historical consistency.
8. Recent performance.
9. Quality and diversity of competition.
10. Reliability and completeness of recorded results.

It must not simply add together standings points, league positions, weekly totals, or lifetime game counts.

A player who participates in more leagues should not automatically receive a higher skill rating than someone who participates less frequently.

The system must estimate individual playing ability using team results and available competitive evidence.

**We require TWO distinct, independently calculated rating models.**

### Rating A: Current Skill Rating

Represents the player's estimated competitive ability today.

It must consider the player's complete verified playing history while responding to improvement, decline, and recent performances.

### Rating B: All Time Career Rating

Represents the strength of the player's demonstrated competitive performance across their entire available career.

It must evaluate the complete available record without automatically prioritizing recent results or rewarding participation volume.

These are not simply two different date filters or visual representations of the same rating.

Both ratings require their own mathematical definition, uncertainty measurement, history, and ranking.

The system must preserve all existing League Hub functionality.

**Do not change existing manual Top Player selections, existing league standings, saved scrambles, team balancing, or competition scoring.**

Read AGENTS.md and inspect the current local repository before beginning implementation.

Use the actual Development environment.

Perform appropriate tests, inspect the interface, and commit verified changes locally.

Do not push, deploy, modify IIS, or change production data.

---

# PART 1: INVESTIGATE THE APPLICATION

## 2. Inspect the actual repository

Before implementing anything, thoroughly inspect the local checkout.

Determine:

1. The actual ASP.NET Core version.
2. The actual Angular and TypeScript versions.
3. Entity Framework configuration.
4. SQL Server configuration.
5. Authentication and administrator authorization.
6. Existing service and controller conventions.
7. Current database schema.
8. The latest migration.
9. Existing background job infrastructure, including Hangfire if configured.
10. Existing logging infrastructure.
11. Existing unit, integration, and Playwright tests.
12. Existing administrative navigation.
13. Existing player identity and historical player linking systems.
14. Existing score saving, editing, deletion, and correction workflows.
15. Current historical import functionality.

Do not assume the repository is identical to a previously reviewed GitHub branch.

The latest local Development checkout is authoritative.

Do not introduce dependencies or language features unsupported by the project.

Read AGENTS.md completely and follow its instructions.

## 3. Investigate every Wallyball competition format

The rating system must be designed to work across all supported forms of Wallyball competition.

Investigate each source carefully.

### 3.1 King Queen

Inspect the actual implementation and relevant structures, including where present:

1. KingQueenTeam.
2. KingQueenPlayer.
3. KingQueenRoundScores.
4. Saved King Queen scrambles.
5. Nightly sessions.
6. Team assignments.
7. Individual round results.
8. Attendance.
9. Substitutes.
10. Weekly standings.
11. Historical King Queen imports.

Determine whether individual completed games can be reconstructed from authentic saved data.

### 3.2 Regular League Team Play

Inspect relevant structures, including where present:

1. LeagueTeam.
2. LeagueTeamPlayer.
3. LeagueTeamScore.
4. LeagueSchedule.
5. Saved matchup records.
6. Individual games within matchups.
7. Team rosters.
8. Actual participation.
9. Substitute handling.
10. Historical completed seasons.

Do not assume every registered team member played in every recorded matchup.

### 3.3 Combined Leagues

Some leagues support multiple competition formats during the same season.

Identify regular team games and King Queen sessions independently.

Include each actual verified game once.

Do not combine or duplicate records merely because they share a league or season.

### 3.4 Rotating Pairs

This is an important source that must not be overlooked.

Inspect:

1. Permanent pairs.
2. Individual linked players.
3. Court assignments.
4. Six game rotations.
5. Actual game scores.
6. Verified attendance.
7. Substitutes.
8. Split pair substitutions.
9. Historical imports.
10. Official standings adjustments.

A permanent pair's official league points must remain separate from individual skill rating credit.

Only the actual participants should receive rating updates.

### 3.5 Ladder

Inspect:

1. Court assignments.
2. Recorded matchups.
3. Team composition.
4. Actual completed scores.
5. Promotion and relegation.
6. Historical results.
7. Player substitutions.

Only verified game outcomes count.

A promotion or relegation is not itself an additional competitive game.

### 3.6 Tournaments

Inspect:

1. Tournament events.
2. Saved team assignments.
3. Individual games.
4. Opposing teams.
5. Completed scores.
6. Round status.
7. Voided rounds.
8. Replaced or regenerated rounds.
9. Historical tournament results.

Tournament placement is a separate career achievement, not an automatic rating bonus.

### 3.7 Pickup Games

Inspect both recurring and one time Pickup.

Determine whether the current implementation stores:

1. Actual saved games.
2. Scores.
3. Actual participating players.
4. Team assignments.
5. Game completion.
6. Permanent player identities.
7. Temporary guests.
8. Active and inactive scrambles.
9. Deleted or superseded game sets.
10. Historical scored results.

A team draw or attendance record is not enough to establish a rating result.

Pickup should contribute only when a genuine completed scored Wallyball game can be verified.

Do not add unrelated Pickup scoring functionality to manufacture rating inputs.

---

# PART 2: VERIFY SPORT CLASSIFICATION

## 4. Include Wallyball only

The rating is specifically for Wallyball.

League Hub may contain other sports or event types.

Do not accidentally include:

1. Volleyball.
2. Pickleball.
3. Basketball.
4. Other unrelated sports.
5. Pickup events that are not Wallyball.

Use authoritative sport classification wherever available.

Older historical records may not have an explicit sport identifier.

Do not blindly assume an event is Wallyball based solely on its name, league format, or existence in the database.

Use existing historical classification information when reliable.

Ambiguous events should be flagged for administrative review.

If the existing administrative classification workflow supports confirming an event's sport, reuse it.

Do not silently modify original event classifications.

Only include confirmed Wallyball game results.

---

# PART 3: SOURCE DATA COVERAGE AND ELIGIBILITY

## 5. Produce a complete source coverage report

Before calculating any ratings, establish which historical records are usable.

For each competition format, calculate:

1. Total events discovered.
2. Total game records discovered.
3. Games with both scores available.
4. Games with verified opponents.
5. Games with verified participants.
6. Games with valid sport classification.
7. Games eligible for rating.
8. Games excluded.
9. Exclusion reasons.
10. Distinct eligible players.
11. Date range of eligible games.

Present this information in the administration interface.

Use actual database counts, not estimates or placeholder numbers.

Do not confuse an excluded rating record with an invalid original league result.

A historical standing may be completely legitimate while lacking sufficient detail for individual skill calculations.

## 6. Requirements for an eligible game

A competitive result should establish:

1. Confirmed Wallyball classification.
2. Stable source game identity.
3. Actual game date.
4. Two opposing sides.
5. Actual participant identities.
6. Both final scores.
7. Completed game status.
8. Result validity.
9. Source competition and event.
10. Sufficient participation evidence.
11. No conflicting replacement or duplicate record.

Each real game must appear as one rating event.

A game involving six players does not become six separate matches.

It is one event that updates the individual rating states of its six participants.

## 7. Handle missing information conservatively

Never invent:

1. Opponents.
2. Teammates.
3. Scores.
4. Game participation.
5. Substitute identities.
6. Event dates.
7. Game outcomes.
8. Sport classifications.

When information is insufficient, exclude the record from rating calculations.

Preserve the original source information.

Record a meaningful exclusion reason.

The priority is accuracy, not maximizing the number of games included.

---

# PART 4: KING QUEEN ZERO SCORES

## 8. Distinguish absence from actual performance

King Queen zero values require special treatment.

A zero may mean:

1. The player was absent.
2. The player did not participate.
3. The round was never completed.
4. The result was not entered.
5. A placeholder was saved.
6. The player legitimately participated and scored zero.

Do not interpret all zero values as losses.

A player who misses a King Queen night must not lose rating points merely because their recorded weekly score is zero.

They must not receive a rated game, win, or loss.

A legitimate completed game ending 21 to 0 may count if actual participation and completion are verified.

If a zero is ambiguous, exclude the game from individual rating calculations.

Do not modify the original King Queen record.

Do not change existing weekly standings.

The rating extraction layer must understand the format specific meaning of zero values.

---

# PART 5: SUBSTITUTES AND ATTENDANCE

## 9. Attribute results to actual participants

A player must receive rating evidence only for games they actually played.

This requirement applies to every format.

Particularly important cases include:

1. King Queen substitutes.
2. Rotating Pairs permanent partners.
3. Split pair substitutions.
4. Regular League Team Play substitutes.
5. Tournament substitutions.

Example:

A Rotating Pairs team has two permanent members.

One permanent member is absent.

A substitute plays and the pair earns official league points.

The absent permanent member must not receive a skill rating update for that game.

The verified substitute may receive the rating update if their identity and participation are known.

Existing official standings remain unchanged.

Do not assume league scoring adjustments such as half points represent actual individual performance.

Use actual game participation, not accounting adjustments.

When actual participation is unavailable, a completed scorecard can use the resolved registered pair members as inferred rating evidence. The saved historical assignment takes precedence over a later roster change. Known absences, identified substitutions, and conflicting records take precedence over inference. Keep inferred games distinguishable from recorded lineups and verified attendance in WSR coverage.

If the actual participant cannot be identified reliably, exclude the affected game from individual rating calculations.

---

# PART 6: PLAYER IDENTITY

## 10. One canonical rating identity per person

A player may compete across multiple leagues and seasons.

The system must associate all eligible games with the same canonical player identity.

Inspect:

1. Player records.
2. League memberships.
3. Historical player associations.
4. Imported player identities.
5. Existing profile linking.
6. Guest records.
7. Duplicate profile handling.
8. Substitute identities.

Do not create independent universal ratings for each league membership.

Do not match people solely by name.

Two different players can have identical names.

One player can have different historical display names.

Use established player linking relationships.

If identity is ambiguous, exclude the affected record or mark the unresolved identity for administrative review.

Do not automatically merge profiles to improve rating coverage.

Respect existing permanent player identity rules.

---

# PART 7: TWO INDEPENDENT RATING MODELS

## 11. Current Skill Rating

This answers:

**How strong is this player estimated to be today?**

Use the complete verified historical record as the foundation.

Recent games should provide meaningful evidence of the player's present playing ability.

A player who has improved significantly should see their rating reflect that improvement.

A player whose performance has consistently declined should also see that reflected.

Requirements:

1. Start new players at a neutral internal baseline of 1500.
2. Use actual verified game outcomes.
3. Evaluate expected versus actual performance.
4. Account for teammate strength.
5. Account for opponent strength.
6. Account for scoring margins.
7. Maintain rating uncertainty.
8. Adapt to sustained recent performance changes.
9. Preserve older results as prior evidence.
10. Handle inactivity without automatically treating absence as defeat.
11. Allow ratings to become less certain after long inactivity.
12. Avoid uncontrolled rating changes.

A player should never receive a loss merely because they have not played recently.

Inactivity can increase uncertainty and affect current leaderboard eligibility.

After returning, their rating may adjust faster because new performance evidence is more informative.

## 12. All Time Career Rating

This answers:

**How strong has this player's demonstrated competitive performance been across their complete recorded career?**

The All Time Career model must use the entire eligible game history.

Unlike Current Skill, older games must not become less valuable solely because they occurred several years ago.

A historically dominant player should retain appropriate recognition for that performance even if they have stopped playing.

The model should consider:

1. Lifetime performance relative to expectations.
2. Historical opponent strength.
3. Historical teammate strength.
4. Competitive game results.
5. Scoring margins.
6. Reliability of the evidence.
7. Diversity of competition.
8. Sustained consistency.
9. Total eligible career history.

However, it must not simply reward accumulating more games.

### Critical mathematical distinction

Do not implement All Time Career Rating by merely displaying the final value of a conventional chronological Elo calculation.

Ordinary sequential Elo primarily represents the latest estimated skill state, not a neutral summary of demonstrated lifetime performance.

Instead, implement a genuinely career oriented estimate.

A reasonable design is a static latent skill model fitted to all eligible historical games, with appropriate regularization and uncertainty estimation.

Current Skill may use a dynamic time evolving skill model.

All Time Career may use a static career wide skill model.

Both can share game normalization and probability model components while fitting their own rating parameters.

If another approach is better supported by the actual data and project constraints, explain and validate it.

Do not average Current Skill ratings over time and call the result a career rating without demonstrating that this method accurately meets the stated goal.

### Separate career achievements

Keep these separate from All Time Career Rating:

1. Peak Current Skill Rating.
2. Most Career Wins.
3. Highest Career Win Percentage.
4. Total Points Scored.
5. Total Games Played.
6. Tournament Championships.
7. League Championships.

These are valid career statistics but are not substitutes for a skill estimate.

---

# PART 8: RATING MATHEMATICS

## 13. Use a coherent and documented model

The rating system should be inspired by established competitive rating principles.

Relevant approaches include:

1. Elo.
2. Glicko.
3. TrueSkill.
4. DUPR.
5. Bradley Terry style competitive outcome models.

Do not falsely claim to implement a proprietary algorithm exactly.

Choose an internally consistent mathematical approach.

Avoid combining unrelated formulas without verifying that their assumptions are compatible.

Use team based expected performance as the foundation.

### Suggested initial expected outcome model

For a team game, calculate each team's estimated strength from the participating players.

A simple initial baseline is the average participating rating.

For Team A, an Elo style expected win probability is:

ExpectedA = 1 / (1 + 10 ^ ((RatingB - RatingA) / 400))

ExpectedB = 1 - ExpectedA

Actual results are:

Win = 1

Loss = 0

A genuine supported tie = 0.5

These formulas are useful as a transparent baseline.

However, the final implementation must also address uncertainty, team sizes, scoring information, and the distinct current and career objectives.

Do not treat this simple expected win formula as a complete rating system by itself.

## 14. Wins and losses remain the primary evidence

Winning should ordinarily be the strongest result signal.

The system must distinguish:

1. A favorite winning as expected.
2. An underdog winning unexpectedly.
3. A favorite losing unexpectedly.
4. An underdog losing as expected.

A player should generally gain more rating evidence from an unexpected win than from an otherwise equivalent expected win.

A loss against stronger opposition should generally be less damaging than a loss against weaker opposition.

Do not use fixed win bonuses that ignore team strength.

## 15. Score margins must matter

The actual points scored are an important part of the rating model.

A 21 to 20 victory should not provide identical evidence to a 21 to 5 victory against similarly rated teams.

Use a score aware calculation.

However:

1. The margin influence must be bounded.
2. It must account for scoring targets.
3. It must account for games extending beyond the target score.
4. It must not reward score manipulation.
5. It must not overwhelm the outcome signal without compelling statistical justification.
6. It must remain consistent between teams.

A simple initial candidate is a normalized and capped margin adjustment.

For example:

MarginMultiplier = 1 + 0.35 × min(1, AbsoluteScoreDifference / ScoringTarget)

This is an experimental starting candidate, not a mandated final formula.

If using this approach, test its limitations.

A multiplier applied only to a win or loss based Elo update cannot independently distinguish a close loss that exceeded expected scoring performance.

If that distinction is desired, use a properly specified score likelihood or expected point share component.

**For the first release, winning and losing should remain the dominant signal.**

Do not implement the claim that a player gains skill points after losing unless the chosen mathematical model genuinely supports and validates that behavior.

Show how margin affects actual rating updates in tests.

## 16. Different scoring targets

Wallyball games may use different scoring rules.

Examples:

Game to 11.

Game to 15.

Game to 21.

Win by two.

Unusual historical final scores.

Normalize score evidence appropriately.

Do not assume every game has the same target.

Do not hardcode a target score for ambiguous imported records.

The model must treat comparable performances reasonably across different scoring systems.

## 17. Team composition

Estimate a team's competitive strength using the ratings of its actual participants.

Do not create a completely separate permanent team rating that prevents individual skill estimation.

Account for:

1. Three person teams.
2. Four person teams.
3. Two person teams.
4. Other valid configurations.
5. Different teammate abilities.
6. Uncertainty in each player's skill estimate.

Do not automatically award extra rating points to a player merely because their team contained more players.

If teams of unequal size are allowed, define and validate how the model handles them.

## 18. Consistent updates

Every participant's rating adjustment must be calculated using a consistent pregame state.

Do not update the winning team and then calculate the losing team's expectations using already modified opponent ratings.

Games that belong to the same simultaneous round should use a common rating snapshot when possible.

Do not allow arbitrary database row ordering to change results.

Do not introduce random rating adjustments.

## 19. Guard against repeated match correlation

Many Wallyball formats contain several games with similar team configurations during a single night.

These results provide useful evidence, but they are not necessarily statistically independent.

The model must consider:

1. Repeated teammates.
2. Repeated opponents.
3. Several games during one session.
4. Multiple games within one matchup.
5. Similar team assignments across consecutive rounds.

Do not artificially multiply confidence simply because one competition format produces more database rows.

Preserve every actual completed game as a distinct result while using calibrated evidence weighting or uncertainty handling where necessary.

Any session weighting must be documented and evaluated.

Do not arbitrarily make a King Queen game worth less than a Regular League game without evidence.

---

# PART 9: UNCERTAINTY AND PLAYER CONFIDENCE

## 20. Every rating requires a reliability measure

A numerical rating alone is not sufficient.

Someone with three successful games should not be treated as equally established as someone with hundreds of verified games against diverse opponents.

Track actual model uncertainty where supported.

Relevant evidence includes:

1. Number of games.
2. Number of distinct competition dates.
3. Number of different opponents.
4. Number of different teammates.
5. Strength of competition.
6. Opponent uncertainty.
7. Connectedness of competition groups.
8. Recency for Current Skill.
9. Historical data reliability.

Do not fabricate a statistical confidence percentage.

If using a simple confidence label, define exactly what it means.

Suggested labels:

Unrated.

Provisional.

Established.

Limited Comparison.

Inactive.

These statuses must be derived from actual rules.

## 21. Provisional players

A player with no eligible games is Unrated.

A player with limited verified history is Provisional.

Use the following initial eligibility proposal:

At least 20 eligible games.

At least 3 distinct playing dates.

Sufficient opponent diversity.

Acceptable model uncertainty.

These values should be configurable and reviewed against the real Development data.

Do not allow provisional players to occupy official numbered rankings merely because they won their first few games.

Show them separately or clearly label them.

A highly rated provisional player may have a promising estimate, but the system must not imply their rank is firmly established.

## 22. Disconnected competition pools

This is an important requirement.

Some leagues may have no meaningful player overlap.

If one group of players has never competed against another group, their relative skill cannot be established with the same confidence as players competing within one connected network.

Detect disconnected or weakly connected competition groups.

Avoid presenting all ratings as equally certain across disconnected populations.

Potential solutions include:

1. Using a shared prior while retaining pool comparison uncertainty.
2. Reporting connected competition groups.
3. Clearly marking limited cross group comparability.
4. Restricting definitive rank claims where appropriate.

Do not invent cross league strength relationships.

If the algorithm's ratings are not calibrated between isolated groups, surface that limitation.

---

# PART 10: CURRENT ACTIVITY AND CAREER ELIGIBILITY

## 23. Current leaderboard activity rules

Use a configurable active participation window.

**Initial default: 24 months.**

This is a leaderboard eligibility rule, not a rule for deleting old games or discarding older rating evidence.

A player who has not competed within 24 months may be classified as Inactive for the Current Skill leaderboard.

Their rating history remains available.

Their All Time Career Rating remains available.

Their Current Skill estimate can remain stored with greater uncertainty.

Also track recent activity within 90 days as a useful separate statistic or badge.

Do not confuse the 90 day recent activity indicator with the 24 month active leaderboard eligibility rule.

## 24. All Time eligibility

All Time Career rankings should include eligible established players regardless of how recently they played.

A retired player can remain ranked.

Inactivity does not erase their career.

The rating should only change if:

1. Previously missing authentic games are added.
2. Historical results are corrected.
3. Player identities are corrected.
4. Sport classifications change.
5. The algorithm is recalibrated or versioned.
6. Other legitimate source evidence changes.

Current date alone should not cause a lifetime performance estimate to drift.

---

# PART 11: NORMALIZED RATING EVENT PIPELINE

## 25. Create a shared competitive result representation

Build a backend read model that converts eligible games from different competition formats into one consistent input structure.

Suggested conceptual fields:

1. SourceType.
2. SourceGameId.
3. SourceEventId.
4. SourceLeagueId.
5. SourceSeasonId.
6. SourceSessionId.
7. Sport.
8. PlayedAt.
9. TeamAPlayerIds.
10. TeamBPlayerIds.
11. TeamAScore.
12. TeamBScore.
13. ScoringTarget.
14. GameStatus.
15. VerificationStatus.
16. EligibilityStatus.
17. ExclusionReason.
18. SourceVersion.
19. SourceIdentity.

These are conceptual names.

Adapt them to the actual project conventions.

Do not replace existing score tables with this representation.

Use a normalized read model or materialized projection.

## 26. Create independent source adapters

Each supported competition format should have a focused extraction adapter.

The adapters are responsible for:

1. Finding genuine source games.
2. Identifying actual participants.
3. Resolving team assignments.
4. Reading the final scores.
5. Confirming game completion.
6. Confirming Wallyball classification.
7. Applying format specific eligibility rules.
8. Assigning stable source identities.
9. Returning meaningful exclusion reasons.

Do not build one enormous SQL query with assumptions about every format.

Keep extraction logic separate from rating mathematics.

## 27. Prevent duplicates

The same physical game may appear through multiple source records.

Examples:

1. Two team score entries for one matchup.
2. A tournament result and a derived round summary.
3. An imported historical record duplicated by a later import.
4. Multiple saves of one matchup.
5. An old preview followed by a finalized game.

Ensure each actual game contributes once.

Use stable source identities and authoritative relationships.

Do not rely only on matching scores and dates to determine duplicates.

Do not count inactive previews, voided results, or superseded records.

---

# PART 12: DATABASE AND PERSISTENCE

## 28. Database architecture

Use separate rating persistence models rather than modifying existing league standings.

Suggested conceptual entities:

### PlayerRating

Stores the current published rating state.

Fields may include:

1. PlayerId.
2. RatingType.
3. RatingValue.
4. RatingUncertainty.
5. ConservativeRankingValue.
6. EligibleGamesPlayed.
7. GamesWon.
8. GamesLost.
9. GamesTied.
10. PointsFor.
11. PointsAgainst.
12. LastEligibleGameAt.
13. LastCalculatedAt.
14. IsProvisional.
15. IsActive.
16. ComparisonGroupId.
17. AlgorithmVersion.
18. CalculationRunId.

### PlayerRatingHistory

Stores rating progression and meaningful explanations.

Fields may include:

1. PlayerId.
2. RatingType.
3. RatingPeriod.
4. PreviousRating.
5. NewRating.
6. RatingChange.
7. PreviousUncertainty.
8. NewUncertainty.
9. CalculationRunId.
10. AssociatedSourceGameIds.

If the All Time Career model is fitted jointly across all historical matches rather than updated sequentially, do not fabricate individual game changes.

Use legitimate historical cutoff snapshots, period based attribution, or validated explanations appropriate to that model.

### RatingCalculationRun

Tracks computation and publication.

Fields may include:

1. RunId.
2. AlgorithmVersion.
3. SourceFingerprint.
4. StartedAt.
5. CompletedAt.
6. Status.
7. GamesProcessed.
8. GamesExcluded.
9. PlayersProcessed.
10. ErrorCount.
11. TriggerSource.
12. ErrorSummary.

### RatingDataIssue

Represents exclusions and quality problems.

Fields may include:

1. SourceType.
2. SourceRecordId.
3. IssueType.
4. Explanation.
5. ResolutionStatus.
6. CalculationRunId.

### RatingConfiguration

If appropriate, store validated rating configuration and its version.

Avoid exposing unrestricted algorithm changes through the UI.

## 29. Migration safety

Follow AGENTS.md.

Inspect the actual current schema and migration history.

Before modifying the Development schema:

1. Verify the exact SQL Server instance used by Visual Studio Debug.
2. Verify the actual Development database.
3. Create and verify a full database backup.
4. Create additive migrations.
5. Avoid destructive changes.
6. Preserve historical records.
7. Apply migrations only to the verified Development database.
8. Confirm application connectivity afterward.

Do not assume the next migration number.

Do not modify already applied migrations.

Do not change production or IIS.

---

# PART 13: CALCULATION ENGINE

## 30. Deterministic calculations

Identical source data, algorithm configuration, and calculation cutoff must produce identical results.

Requirements:

1. Consistent source normalization.
2. Deterministic game ordering.
3. Consistent simultaneous round handling.
4. No random updates.
5. Versioned mathematical parameters.
6. Reproducible outputs.
7. Stable source fingerprints.
8. Safe historical replay.

Treat games with the same timestamp carefully.

Do not use arbitrary SQL row order.

## 31. Current rating processing

Current Skill calculations must be based on a documented dynamic skill model.

Use chronological game evidence.

Account for current skill changes and rating uncertainty.

A player who improves during recent sessions should see their current estimate adapt.

A long absence can increase uncertainty without automatically subtracting skill points.

## 32. Career rating processing

All Time Career calculations must use a documented lifetime evidence model.

Do not make career performance an accidental duplicate of the latest current rating.

If using a static all history latent skill model, make its estimation reproducible and stable.

Preserve the lifetime relevance of older games.

Explain how uncertainty and disconnected competition groups are handled.

## 33. Recalculation after score changes

Ratings should update automatically after relevant score changes.

Sources of changes include:

1. New completed games.
2. Edited game scores.
3. Deleted or voided games.
4. Restored game results.
5. Historical imports.
6. Player identity corrections.
7. Sport classification corrections.
8. Substitute corrections.
9. Matchup participation changes.

Use an event driven invalidation mechanism or equivalent application infrastructure.

Do not recalculate the entire database inside the synchronous score saving request.

Use existing background job infrastructure when suitable.

The frontend should not require manual recalculation after every normal game save.

## 34. Prevent stale calculations

A recalculation may begin while an administrator changes a score.

Do not allow an older calculation to overwrite results based on newer source data.

Maintain a source revision or fingerprint.

Ensure the published result corresponds to the correct source state.

If changes occur during processing, mark the result stale and schedule a fresh calculation.

Publish complete validated snapshots atomically.

A failed calculation must not corrupt the previous successful leaderboard.

## 35. Manual recalculation

Provide an administrator action called:

**Recalculate Ratings**

This should be useful after major imports or corrections.

Requirements:

1. Prevent duplicate jobs.
2. Show calculation status.
3. Show success or failure.
4. Preserve prior published results during processing.
5. Show the last successful calculation date.
6. Show when source changes are pending.
7. Log failures.
8. Support safe retry.

Do not show success until backend processing actually completes.

---

# PART 14: ADMINISTRATOR PAGE

## 36. Overall Wallyball Standings

Create the page:

**Overall Wallyball Standings**

It must operate independently of the active league.

It must show ratings across the complete eligible Wallyball database.

Place the link within the existing Administration navigation.

Do not expose it to ordinary players or nonadministrator league managers.

Backend API authorization is mandatory.

## 37. Primary rating selection

The primary page must support two prominent modes:

**Current Skill**

**All Time Career**

Current Skill should be the default.

Switching modes must update the rankings, rating values, uncertainty displays, activity eligibility, and appropriate statistical context.

The modes must use their respective actual calculated data.

Do not simply change a label or apply a date filter.

## 38. Summary area

At the top of the page, show relevant information such as:

1. Number of rated players.
2. Number of established players.
3. Number of provisional players.
4. Eligible games.
5. Excluded games.
6. Last successful calculation.
7. Calculation freshness.
8. Current algorithm version.

Keep the layout compact.

Avoid large empty statistic cards.

## 39. Main rankings table

Provide a clear bordered table.

Suggested columns:

1. Rank.
2. Player.
3. Skill Rating.
4. Rating Reliability.
5. Verified Games.
6. Win Percentage.
7. Average Scoring Margin.
8. Last Played.
9. Rating Trend.

Allow additional statistics in the detail view rather than making the main table excessively wide.

Show actual rating values.

If the official ranking uses a conservative confidence adjusted value, explain this clearly.

Do not make the underlying skill estimate and conservative ranking value appear interchangeable.

## 40. Filters and search

Provide:

1. Player name search.
2. Established players.
3. Provisional players.
4. Active players.
5. Inactive players.
6. All rated players.
7. Competition format breakdown.
8. Date range or season evidence filters where useful.

A filter affecting displayed participation statistics must not silently change the universal rating calculation.

If an administrator filters to King Queen games, the displayed universal rating should remain clearly identified as a universal rating.

Format specific statistics can change according to the filter.

Do not present a partial source subset as an independently valid universal rating.

## 41. Sorting and official ranks

Allow sorting by rating, win percentage, games played, and other relevant columns.

However, sorting the table by another statistic must not recalculate the player's official skill ranking.

If the page is sorted by Games Played, the Rank column must continue representing the appropriate official rating position.

Provide a clear distinction between table sorting and ranking methodology.

## 42. Provisional players

Display provisional players separately or clearly identify them.

They must remain searchable.

They should not automatically occupy official numbered ranks above established players because of a small sample.

Show the reason for their provisional classification.

## 43. Inactive players

Inactive players should remain accessible.

On the Current Skill view, allow showing or hiding inactive players.

On the All Time Career view, inactivity should not automatically remove someone from eligibility.

---

# PART 15: PLAYER RATING DETAILS

## 44. Player detail screen

Clicking a player must open an administrator only rating detail view.

Show:

1. Player name.
2. Current Skill Rating.
3. Current rank.
4. All Time Career Rating.
5. Career rank.
6. Rating uncertainty.
7. Reliability status.
8. Eligible games.
9. Wins.
10. Losses.
11. Win percentage.
12. Points scored.
13. Points allowed.
14. Average point margin.
15. Last competitive game.
16. Peak Current Skill Rating.
17. Historical performance.

Use real source data.

Never display fabricated statistics.

## 45. Performance by format

Show relevant sections for:

1. King Queen.
2. Regular League Play.
3. Rotating Pairs.
4. Ladder.
5. Tournaments.
6. Pickup.

For each supported format, show actual verified statistics:

1. Games.
2. Wins.
3. Losses.
4. Win percentage.
5. Points scored.
6. Points allowed.
7. Average point margin.
8. Relevant participating events.

Do not show meaningless empty sections.

Do not invent separate format rating values if the system only calculates universal ratings.

## 46. Rating history charts

Provide a useful chart displaying rating history.

Allow switching between Current Skill and All Time Career history.

Explain the differences between historical snapshots for the two models.

A static career model can produce different historical cutoff estimates than a dynamic current rating model.

Do not fabricate per game chronological career rating changes when the mathematical model does not actually calculate them.

Display actual supported historical snapshots.

Include date labels and useful tooltips.

Use existing chart libraries when possible.

## 47. Explain rating changes

Administrators should be able to inspect actual competitive evidence.

For each rated game or rating period, show relevant details:

1. Date.
2. Event.
3. Competition format.
4. Teammates.
5. Opponents.
6. Final score.
7. Win or loss.
8. Expected performance.
9. Actual result.
10. Rating impact where defined.
11. Source record.

For Current Skill, show legitimate rating transitions.

For All Time Career, where estimation is jointly fitted, provide a mathematically honest explanation such as model contribution diagnostics or historical cutoff comparisons.

Do not falsely assign precise causal rating points to an individual game if the model does not support that attribution.

Never claim a player's personal scoring contribution was observed when only team scoring was recorded.

---

# PART 16: DATA COVERAGE ADMINISTRATION

## 48. Rating Data Coverage

Include a collapsible or dedicated administrator section called:

**Rating Data Coverage**

Report data coverage by competition format.

Include:

1. Source games discovered.
2. Verified eligible games.
3. Excluded games.
4. Missing opponents.
5. Missing scores.
6. Unknown participation.
7. Ambiguous King Queen zeros.
8. Unlinked player identities.
9. Voided tournament rounds.
10. Inactive Pickup scrambles.
11. Non Wallyball results.
12. Duplicate results.
13. Ambiguous historical imports.

Provide enough information to inspect the relevant source record.

Reuse existing editing and classification workflows rather than duplicating them.

Do not hide exclusions to make the rankings look complete.

---

# PART 17: FUTURE TOP PLAYER INTEGRATION

## 49. Preserve existing ranking systems

The application already supports:

1. Manually configured Top Players.
2. Top Players based on league standings.

Both must remain unchanged.

Do not automatically replace either with Wallyball Skill Rating.

Do not modify saved Top Player lists.

Do not change historical scrambles.

Do not change Scrambler Algorithm V2.

Do not modify the King Queen balancing rules.

## 50. Architect for future integration

The new backend rating service should allow authorized future consumers to retrieve a player's Current Skill Rating.

Eventually, an administrator may choose:

1. Stored Top Players.
2. Current League Standings.
3. Overall Wallyball Skill Rating.

However, **do not implement this third wizard option in the initial release**.

We should evaluate the quality of the rankings before using them to generate or balance teams.

Document how the future integration would work.

Keep this initial feature focused on accurate ratings and administrator visibility.

---

# PART 18: MATHEMATICAL VALIDATION

## 51. Create deterministic rating scenarios

Implement tests for each of the following.

### Scenario A: Equal teams

Two equally rated teams compete.

The winner should generally gain rating.

The loser should generally lose rating.

A larger normalized winning margin should provide different bounded evidence.

### Scenario B: Strong favorite wins

A much stronger team defeats a weaker team.

The expected victory should provide relatively limited new rating evidence.

### Scenario C: Underdog victory

A significantly weaker team defeats a stronger team.

The result should provide meaningful positive evidence.

### Scenario D: Strong teammate

A weaker player participates with a much stronger teammate.

Verify that team expectation accounts for the stronger teammate.

### Scenario E: Rotating teams

A player competes successfully with multiple teammates.

Verify that the model learns from the resulting different team configurations.

### Scenario F: Low participation

A player wins three games.

They may have an interesting provisional estimate but must not become definitively ranked first.

### Scenario G: Participation volume

One player plays 300 ordinary games.

Another plays 100 strong games.

More games must not automatically result in a higher rating.

### Scenario H: Score margins

Compare 21 to 20 with 21 to 5.

Verify that normalized margin affects rating evidence without unbounded changes.

### Scenario I: King Queen absence

Record a zero associated with nonparticipation.

Verify:

No rated game.

No loss.

No rating change.

### Scenario J: Genuine zero score

Record a verified completed game ending 21 to 0.

Verify that it is correctly handled.

### Scenario K: Substitution

A permanent Rotating Pairs member is absent.

Their official team receives points.

Verify the absent player does not receive rating credit.

### Scenario L: Historical correction

Calculate ratings.

Correct an old saved game through the authorized workflow.

Recalculate.

Verify that historical results are updated without duplicate contributions.

### Scenario M: Pickup deletion

Include a valid scored Pickup game.

Deactivate the scramble.

Verify its game is excluded.

Restore the original game.

Verify it contributes once.

### Scenario N: Current versus Career

Create a player who was historically strong but has declined recently.

Current Skill should adapt more strongly to recent evidence.

All Time Career should continue reflecting their long term performance.

### Scenario O: Recent improvement

Create a player who historically performed moderately but improved substantially.

Current Skill should respond appropriately.

Career Rating should move according to the entire lifetime evidence model.

### Scenario P: Inactivity

Create a player with no games for several years.

Verify their current status and uncertainty.

Verify their All Time Career Rating remains valid.

### Scenario Q: Disconnected leagues

Create two groups with no shared competitive results.

Verify that the system does not falsely report high confidence in the ordering of the two groups.

### Scenario R: Repeated opposition

Have the same six players repeatedly play each other.

Verify the model does not become unrealistically confident about individual skill merely from repeated identical team combinations.

### Scenario S: Simultaneous games

Verify that processing order does not arbitrarily alter outcomes when games belong to the same rating period.

### Scenario T: Recalculation consistency

Run the algorithm twice with identical inputs.

Verify identical published ratings.

---

# PART 19: REAL DATABASE VALIDATION

## 52. Test against actual Development data

Use the verified local Development database.

Do not modify historical scores to manufacture test results.

Evaluate real data from available:

1. King Queen seasons.
2. Regular League Play.
3. Combined Leagues.
4. Rotating Pairs.
5. Ladder.
6. Tournaments.
7. Pickup.
8. Historical imported seasons.

Pay special attention to the historical Wall Warriors records and existing Fall 2026 competition data.

Verify player identity associations.

Check known substitute situations.

Check cross league participation.

Check historical results that only contain aggregate statistics.

## 53. Rating distribution report

Produce a report containing:

1. Total eligible players.
2. Established players.
3. Provisional players.
4. Unrated players.
5. Current rating minimum.
6. Current rating maximum.
7. Current rating median.
8. Career rating minimum.
9. Career rating maximum.
10. Career rating median.
11. Rating distribution by games played.
12. Rating distribution by competition format.
13. Historical game coverage.
14. Excluded game counts.
15. Examples of calculated rating explanations.

Use this report to identify unexpected behavior.

## 54. Statistical validation

Where enough verified historical data exists, perform chronological predictive validation.

Train or fit the model using only evidence available before a prediction cutoff.

Evaluate subsequent games.

Useful measures include:

1. Win probability calibration.
2. Brier score.
3. Log loss.
4. Score prediction error.
5. Rating stability.
6. Predictive performance by competition format.
7. Provisional versus established predictive performance.

Do not allow future games to leak into earlier predictions.

For static career ratings, refit the model using only data available at each validation cutoff.

Compare candidate model parameters.

Do not tune the model simply to make familiar players rank where expected.

## 55. Review potential biases and distortions

Investigate whether:

1. King Queen creates too much rating movement.
2. Rotating Pairs creates overconfidence.
3. Team Play favors permanent strong teams.
4. Tournament results receive disproportionate influence.
5. Different scoring targets affect ratings unfairly.
6. Players with many games have artificially high ratings.
7. New players can reach unrealistic ratings too quickly.
8. Older players are unfairly disadvantaged.
9. Inactive players retain inappropriate current confidence.
10. Disconnected competition pools appear more comparable than the evidence supports.

Document observed limitations.

---

# PART 20: PERFORMANCE AND RELIABILITY

## 56. Server side calculation

Calculate ratings on the backend.

Do not replay all historical games in Angular.

Persist published rating snapshots.

The leaderboard should load from efficient database queries.

Use appropriate indexing.

Avoid unnecessary repeated queries.

Test with hundreds of players and thousands of games.

## 57. Atomic publication

A calculation must not publish half updated standings.

Use a safe staging and publication strategy.

Validate the new result before making it authoritative.

The previous successful result should remain available during processing.

If processing fails, preserve the previous successful calculation.

## 58. Freshness

Display whether the published ratings are:

1. Current.
2. Recalculation pending.
3. Calculating.
4. Stale.
5. Failed.

Do not present stale ratings as fully current.

Retain a source revision or equivalent fingerprint.

A stale calculation must not overwrite a newer calculation.

## 59. Algorithm versioning

Maintain an algorithm version.

If mathematical parameters change, support a full recalculation.

Never silently mix incompatible rating models or versions.

Maintain sufficient metadata to reproduce prior calculation results.

---

# PART 21: ADMINISTRATOR SECURITY

## 60. Restrict the entire feature

The page and associated backend APIs must be accessible only to the correct administrator role.

This includes:

1. Leaderboard.
2. Player rating details.
3. Rating histories.
4. Source coverage.
5. Calculation status.
6. Recalculation actions.
7. Rating configuration where applicable.

Do not rely only on Angular route hiding.

Do not expose the ratings to ordinary players through direct API calls.

Do not grant access merely because someone manages an individual league.

Use the existing authorization system.

Validate all API parameters.

Use safe database queries.

Do not expose unrelated account details in player rating views.

---

# PART 22: FRONTEND DESIGN

## 61. Overall presentation

The new page must look like a polished, integrated part of Allport's League Hub.

Follow existing design patterns.

Preferences:

1. Centered content.
2. Readable tables with borders.
3. Compact controls.
4. Consistent typography.
5. Clear ranking values.
6. Good desktop spacing.
7. Useful mobile layouts.
8. Minimal clutter.
9. Clear loading states.
10. Actionable errors.

Do not create enormous empty cards.

Do not scatter controls across wide unused space.

Do not truncate essential ranking information.

## 62. Desktop layout

Make good use of larger monitors.

The leaderboard should have comfortable width.

Do not make a tiny table in the middle of an unnecessarily large empty page.

Keep columns aligned.

Maintain readable player names and scores.

## 63. Mobile layout

Use responsive rows or horizontal table scrolling where appropriate.

Keep the important information accessible:

1. Rank.
2. Player name.
3. Rating.
4. Provisional or established status.
5. Current versus All Time selection.

Avoid clipped names and inaccessible controls.

## 64. Visual verification

Inspect the application in Chrome at:

1. 390 pixels.
2. 430 pixels.
3. 768 pixels.
4. 1024 pixels.
5. 1366 × 768.
6. 1440 pixels.
7. 1920 × 1080.
8. 2560 pixels.

Check light and dark themes if both are supported.

Use Playwright or existing browser testing infrastructure.

Inspect screenshots and fix layout issues.

Do not rely only on successful compilation as proof that the page looks correct.

---

# PART 23: BUILD AND REGRESSION TESTING

## 65. Required build verification

Run:

1. Angular production compilation.
2. .NET Release build.
3. Relevant existing automated tests.
4. New rating calculation unit tests.
5. Source normalization tests.
6. Database integration tests.
7. Admin authorization tests.
8. Browser interaction tests.

Use the project's actual build commands.

## 66. Existing feature regressions

Verify the implementation does not disrupt:

1. King Queen scoring.
2. Regular League scoring.
3. Combined Leagues.
4. Rotating Pairs.
5. Ladder.
6. Tournament scoring.
7. Pickup game management.
8. Historical imports.
9. Player Profiles.
10. Authentication.
11. Administration.
12. Manual Top Player selection.
13. Standings based Top Player selection.
14. Scrambler Algorithm V2.
15. Existing wizard navigation.
16. Score correction workflows.

Do not change unrelated functionality.

---

# PART 24: IMPLEMENTATION ORDER

## 67. Recommended sequence

### Phase A: Inspection

Read AGENTS.md.

Inspect repository architecture.

Inspect database schema.

Identify all score sources.

Verify Development database.

Produce source coverage findings.

### Phase B: Normalization

Create source adapters.

Implement eligibility rules.

Implement player identity resolution.

Implement duplicate prevention.

Test game extraction thoroughly.

### Phase C: Mathematical models

Implement the Current Skill model.

Implement the independent All Time Career model.

Implement uncertainty handling.

Implement score margin interpretation.

Implement provisional classification.

Test mathematical behavior.

### Phase D: Persistence

Create rating entities.

Create migrations.

Back up and verify Development.

Apply migrations to Development.

Implement snapshot publication.

### Phase E: Calculation workflow

Implement recalculation.

Implement freshness detection.

Implement safe publication.

Implement automatic invalidation following source changes.

Implement calculation status.

### Phase F: Administrator API

Create secured leaderboard endpoints.

Create player detail endpoints.

Create rating history endpoints.

Create data coverage endpoints.

Create recalculation management endpoints.

### Phase G: Angular UI

Create Overall Wallyball Standings.

Create Current and All Time modes.

Create sorting and filtering.

Create rating detail views.

Create history charts.

Create coverage reporting.

### Phase H: Validation

Run tests.

Evaluate actual Development data.

Review rating distribution.

Inspect source exclusions.

Evaluate model behavior.

Review desktop and mobile layouts.

### Phase I: Final verification

Inspect changes.

Verify database safety.

Confirm existing features work.

Commit locally.

Do not push or deploy.

---

# PART 25: ACCEPTANCE CRITERIA

The implementation is complete only when all applicable criteria are satisfied.

1. An administrator can open Overall Wallyball Standings.

2. The page provides separate Current Skill and All Time Career ratings.

3. Both ratings are genuinely calculated from competitive game evidence.

4. All Time Career is not merely the final value of the Current Skill rating.

5. Each player has one canonical cross league rating identity.

6. Only confirmed Wallyball games contribute.

7. King Queen, Regular League Play, Combined Leagues, Rotating Pairs, Ladder, Tournaments, and scored Pickup are evaluated through format specific adapters.

8. Formats without sufficient data are honestly reported as unsupported or partially covered.

9. Actual completed games are the authoritative source.

10. Weekly totals and season standings do not become duplicate rating events.

11. Opponent strength influences expected performance.

12. Teammate strength influences expected performance.

13. Actual scores and normalized margins influence rating evidence.

14. Score margins cannot create uncontrolled changes.

15. Absent players are never penalized for King Queen zeros.

16. Genuine completed games ending with zero points can be handled correctly.

17. Absent permanent players do not receive substitute rating credit.

18. Historical records are included only when sufficient authentic evidence exists.

19. Duplicate games are not counted twice.

20. Voided, cancelled, replaced, and unplayed games are excluded.

21. Provisional and unrated players are handled clearly.

22. Rating uncertainty is measured and communicated appropriately.

23. Current Skill responds to sustained recent performance.

24. All Time Career preserves historical performance significance.

25. Inactivity does not automatically erase career ratings.

26. Disconnected competition groups are not presented as perfectly comparable.

27. Ratings are reproducible.

28. Corrected historical results can be safely recalculated.

29. Normal score changes trigger appropriate rating refreshes.

30. Failed calculations preserve the last successful published ratings.

31. Stale calculations cannot overwrite newer results.

32. The page displays real source coverage and exclusion information.

33. Administrators can inspect individual rating evidence.

34. Player rating history is mathematically accurate.

35. The page supports player search and useful sorting.

36. The page looks good on desktop and mobile.

37. Backend APIs enforce administrator permissions.

38. Existing league standings remain unchanged.

39. Existing manual Top Player rankings remain unchanged.

40. Existing wizard and scramble behavior remains unchanged.

41. All required database changes are additive and safe.

42. The Development database is backed up before migrations.

43. Angular production compilation passes.

44. .NET Release build passes.

45. Relevant unit, integration, and regression tests pass.

46. The algorithm is evaluated against real Development data.

47. The resulting rating distribution and limitations are documented.

48. The changes are committed locally.

49. Nothing is pushed or deployed.

50. Production database and IIS remain untouched.

---

# PART 26: REQUIRED FINAL CODEX REPORT

When implementation is finished, provide a thorough report.

## Architecture

Identify new and modified:

1. Backend services.
2. Controllers.
3. Rating models.
4. Source adapters.
5. Database entities.
6. Angular components.
7. Angular routes.
8. Supporting tests.

## Mathematics

Explain:

1. Current Skill formula and estimation approach.
2. All Time Career formula and estimation approach.
3. Team strength model.
4. Expected outcome calculation.
5. Score margin treatment.
6. Uncertainty calculation.
7. Provisional thresholds.
8. Active player thresholds.
9. Disconnected group handling.
10. Algorithm version.

## Database

Report:

1. New tables.
2. New migrations.
3. Indexes.
4. Relationships.
5. Development backup and migration verification.

## Source coverage

Report actual counts for:

1. King Queen.
2. Regular League Play.
3. Combined Leagues.
4. Rotating Pairs.
5. Ladder.
6. Tournaments.
7. Pickup.
8. Historical imports.

Explain exclusion reasons.

## Rating results

Provide:

1. Number of rated players.
2. Established players.
3. Provisional players.
4. Unrated players.
5. Rating distributions.
6. Example game calculations.
7. Current versus Career differences.
8. Any unexpected ranking behavior.

## Validation

Explain tests performed.

Provide actual results.

Do not claim tests passed if they were not executed.

If predictive calibration could not be performed because of limited data, explain that clearly.

## User interface

Describe the administrator leaderboard, detail views, filters, and history charts.

Confirm visual inspection.

## Safety

Confirm:

1. Existing scoring unchanged.
2. Historical data preserved.
3. Existing top player rankings unchanged.
4. Existing scramble behavior unchanged.
5. Production untouched.
6. No push or deployment.

Provide the local commit hash.

List any remaining limitations or work that could not be verified.

---

# FINAL INSTRUCTIONS TO CODEX

This is a substantial new feature and should be implemented carefully.

The purpose is to create a long term, statistically meaningful Wallyball skill ranking system for Allport's League Hub.

Do not implement a superficial leaderboard that simply rewards wins, points, or participation volume.

Do not fabricate historical games.

Do not combine unrelated sports.

Do not invent player identities or opponent relationships.

Do not confuse league standing adjustments with actual individual participation.

Do not create confidence percentages without a defensible method.

Do not silently mix incompatible rating models.

Do not call the final chronological Current Skill rating an All Time Career Rating.

Do not replace existing Top Player selections or scramble balancing behavior.

Build the most reliable system supported by the existing data.

When historical data is incomplete, preserve it and transparently explain its limitations.

When mathematical assumptions are uncertain, use documented, testable choices rather than arbitrary hidden constants.

The final result should allow an administrator to answer two important questions with confidence appropriate to the available evidence:

**Who is currently the strongest Wallyball player?**

**Who has demonstrated the strongest Wallyball performance across their entire recorded career?**

Both answers should come from actual competitive results.

Read AGENTS.md, inspect the local repository, complete the implementation, validate against the actual Development database, run tests, visually inspect the interface, and commit verified work locally.

Do not push, deploy, or modify production.

Provide a complete and transparent final implementation report.
