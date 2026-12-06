# Development inventory

The Visual Studio Project profile uses Development, port 5001 and EF SQL Server compatibility level 130. A successful read of the Pickup discovery endpoint opened a connection from the port's Debug executable (PID 64604) to BeastAllport, LeagueScramblerDev. The latest recorded EF migration is 20260113020825_AddLeagueDivisionAndPlayersLeagueDivision. Later features use versioned SQL scripts under tools. The live schema includes PickupGameSet.IsActive and PickupSeriesPlayer.HiddenFromDefaultSignIn.

The project targets .NET 10 with EF Core SQL Server 10.0.15, Angular 22.3.0 and TypeScript 6.0.3. Existing services use DataContext, ASP.NET role authorization and ILogger. There is no configured Hangfire worker. Administration already distinguishes global Admin from assigned league Manager. Tests include Angular Vitest and functional Node/Playwright scripts with isolated SQL fixtures.

| Source | Development inventory before implementation | Participation and classification evidence |
|---|---|---|
| King Queen, historical Pickup and tournaments | 2,785 team rows, 4,526 assignments and 3,156 individual side scores shared across these formats | Saved scramble numbers and team IDs establish sides. Check reviewed legacy event type, historical team order, active state, actual game date, opposing round outcomes and substitute flags. PlayerScore and byes never establish a game. |
| Tournaments | 19 round records | Scope by league and scramble, inspect void and verified order. Legacy tournaments can predate TournamentRound. |
| League Play | 500 schedule entries, 1,788 individual side scores, all lacking explicit game number | Use reciprocal sides. Membership and night sign-in cannot prove who took the floor during a particular game. Combined leagues contribute two independent sources. |
| Rotating Pairs | 41 revisions across two leagues | Read latest compressed season once per league. Use saved court positions, six-game rotation, actual scores, per-game attendance, and identified replacements. Awards and permanent pair standings can differ from play. |
| Ladder | 160 games | Saved seat IDs must resolve through the week's slots to actual playing IDs. A named-only substitute cannot inherit the registered player's identity. |
| Dated Pickup | 6 Wallyball sessions, 10 saved game sets, zero sets with recorded scores | Saved board embeds permanent PlayerId or guest. Use individual games in active boards. Legacy series can explicitly identify their source league and sport. |
| Fall 2026 Wall Warriors | 1 immutable season document | Includes linked identities, weekly K/Q scores, team standings and schedule. These do not identify actual scored opposing sides. |
| People | 369 permanent player rows | Only stable Player.Id and previously verified links establish identity. |

EventFacility.Sport is authoritative event metadata. All five existing EventFacility rows have NULL Sport. Existing event assignment permits setting it. HistoricalActivityClassification determines activity type, not sport. An event name, format, local facility offering Wallyball, or standings total is insufficient. Missing sport must appear as an issue. The import tooling also records source manifest digests; verifying an import requires its actual source provenance.

Counts in this inventory describe stored records. The extraction report counts individual games and records specific reasons for exclusions.

The owner subsequently confirmed that the existing events were Wallyball. This is an explicit review of the current Development inventory. Capture those event IDs once. Do not extend this decision to newly created leagues or override explicit contrary metadata.

After applying that review in a read-only extraction, 897 individual games had eligible evidence across 128 identities (728 King Queen, 129 tournament, 40 ladder). The adapter discovered 1,435 King Queen, 194 tournament, 160 ladder, 420 rotating pairs and 20 Pickup game slots. It reported 1,788 unnumbered League Play side scores separately because their individual game pairings and lineups cannot be verified. Three missing event IDs own 154 orphaned draw team rows. These remain inspectable issues. Combined seasons are dimensions of the underlying games and are never counted again.


The first-pass count above includes synthetic data. After excluding marked Development seeds and holding test-labelled competitions for provenance review, the final publication contains 703 games across 100 permanent players. The final counts and reasons are in [VALIDATION.md](VALIDATION.md).
