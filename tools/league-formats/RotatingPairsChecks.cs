using Allport_s_League_Scrambler.Services;
using static Allport_s_League_Scrambler.Services.RotatingPairsSeason;

internal static class RotatingPairsChecks
{
    internal static void Run()
    {
        void Check(bool ok, string why)
        {
            if (!ok) throw new Exception(why);
        }
        void Reject(Action change)
        {
            try { change(); }
            catch (ArgumentException) { return; }
            throw new Exception("Expected validation failure");
        }
        var season = new RotatingPairsSeason();
        var roster = Enumerable.Range(1, 56).ToDictionary(p => p, p => p % 2 == 1);
        void Apply(PairsCommand cmd) => RotatingPairsOperations.Apply(season, cmd, roster);
        for (int p = 1; p <= 28; p++) Apply(new() { Action = "pair", Pair = new(0, "Pair " + p, p * 2 - 1, p * 2, true) });
        Reject(() => Apply(new() { Action = "pair", Pair = new(0, "Conflict", 1, 4, true) }));
        Apply(new() { Action = "settings", Settings = season.Settings with { Courts = 7, Starts = "2027-01-04", Ends = "2027-02-22", Substitutes = true } });
        Apply(new() { Action = "calendar", PlayDay = "Monday" });
        Check(season.Weeks.Count == 8 && season.Weeks.Count(w => w.Purpose == "Seeding") == 4, "Weekly calendar");
        var week = season.Weeks[0];
        void Act(string action) => Apply(new() { Action = action, Date = week.Date });
        Apply(new() { Action = "availability", Date = week.Date, Availability = new() { [25] = ["20:30"], [26] = ["20:30"], [27] = ["20:30"], [28] = ["20:30"] } });
        Act("suggest");
        Check(week.Courts.Count == 7 && week.Courts.Single(c => c.Slot == "20:30").Seats.All(s => s.PairId >= 25), "Time slot restriction");
        var leftDraft = week.Courts[0]; var rightDraft = week.Courts[1];
        var leftOrder = leftDraft.Seats.Select(seat => seat.PairId).ToArray();
        var rightOrder = rightDraft.Seats.Select(seat => seat.PairId).ToArray();
        var untouched = week.Courts.Skip(2).ToArray();
        void Draft(params PairsCommand.DraftCourt[] changes) => Apply(new() { Action = "schedule-draft", Date = week.Date,
            SchedulingStep = 5, Assignments = changes });
        Draft(new PairsCommand.DraftCourt(leftDraft.Number, leftDraft.Slot, [leftOrder[0], 0, leftOrder[2], leftOrder[3]]));
        Check(week.Courts.Single(c => c.Number == leftDraft.Number && c.Slot == leftDraft.Slot).DraftPositions[1] == 0,
            "Opening position B shifted the saved rotation order");
        Reject(() => Act("publish"));
        Draft(new(leftDraft.Number, leftDraft.Slot, [leftOrder[0], rightOrder[1], leftOrder[2], leftOrder[3]]),
            new(rightDraft.Number, rightDraft.Slot, [rightOrder[0], leftOrder[1], rightOrder[2], rightOrder[3]]));
        Check(untouched.All(week.Courts.Contains) && week.SchedulingStep == 5 && week.Step == 1,
            "Scheduling progress or a two-court swap disturbed the league night");
        var savedDraft = System.Text.Json.JsonSerializer.Serialize(week.Courts);
        Reject(() => Draft(new PairsCommand.DraftCourt(leftDraft.Number,leftDraft.Slot,rightOrder)));
        Check(savedDraft == System.Text.Json.JsonSerializer.Serialize(week.Courts), "Invalid swap damaged the draft");
        Draft(new(leftDraft.Number,leftDraft.Slot,leftOrder),new(rightDraft.Number,rightDraft.Slot,rightOrder));
        week.Courts = week.Courts.OrderBy(c => c.Slot).ThenBy(c => c.Number).ToList();
        Act("publish");
        var court = week.Courts[0];
        var ids = court.Seats.Select(s => s.PairId).ToArray();
        var rotations = Rotations(ids);
        Check(rotations.Length == 3 && ids.All(id => rotations.SelectMany(r => (r.Left.Contains(id) ? r.Left : r.Right).Except([id])).Distinct().Count() == 3), "Partnership coverage");
        Game[] sample = [new(21, 9), new(21, 12), new(20, 21), new(16, 21), new(8, 21), new(14, 21)];
        void Scores(Court c, Game[] games, string reason = null) => Apply(new() { Action = "scores", Date = week.Date, Reason = reason, Scores = [new(c.Number, c.Slot, games)] });
        Scores(court, [new(0, null), null, null, null, null, null]);
        Check(season.Standings().All(s => s.Games == 0), "Partial results were credited");
        Reject(() => Act("complete"));
        Scores(court, sample, "Complete verified scorecard");
        var expected = new[] { (100, 2, 4), (126, 6, 0), (99, 2, 4), (85, 2, 4) };
        foreach (var row in season.Standings().Where(s => ids.Contains(s.Id)))
            Check((row.Points, row.Wins, row.Losses) == expected[Array.IndexOf(ids, row.Id)] && row.Games == 6, "Supplied scorecard");
        var memberA = court.Seats[0].First.Value;
        var memberB = court.Seats[0].Second.Value;
        var untouchedStandings = System.Text.Json.JsonSerializer.Serialize(season.Standings());
        void Attendance(Dictionary<int,int[]> updates, string reason) => Apply(new() { Action = "scores", Date = week.Date, Confirm = true,
            Reason = reason, Scores = [new(court.Number, court.Slot, sample, updates)] });
        Check(RotatingPairsStore.Played(season, memberA) == 6, "Ordinary attendance default");
        Attendance(new(){[memberB]=[5,6]}, null);
        Check(RotatingPairsStore.Played(season, memberB) == 4, "Partial absence");
        Attendance(new(){[memberA]=[1,2,3,4,5,6],[memberB]=[1,2,3,4,5,6]}, "Both regular members subbed out");
        Check(RotatingPairsStore.Played(season, memberA) == 0 && RotatingPairsStore.Played(season, memberB) == 0, "Full court absence");
        Attendance(new(){[memberA]=[],[memberB]=[]}, "Confirmed participation correction");
        Reject(() => Attendance(new(){[9999]=[]}, "Nonmember"));
        Reject(() => Attendance(new(){[memberA]=[7]}, "Invalid game"));
        Check(untouchedStandings == System.Text.Json.JsonSerializer.Serialize(season.Standings()) && !court.Replacements.Any(),
            "Attendance changed standings or created substitute identities");
        var correction = sample.ToArray();
        correction[0] = new(21, 0);
        Scores(court, correction);
        Check(season.Standings().Single(r => r.Id == ids[2]).Points == 90, "Losing credits correction");
        Check(season.Standings().Single(r => r.Id == ids[0]).Points == 100, "Unrelated credits changed");
        correction[0] = new(null, null, "Forfeit", ids.ToDictionary(id => id, id => new Credit(id == ids[0] ? 12 : 9, id == ids[0])));
        Scores(court, correction);
        Check(season.Standings().Single(r => r.Id == ids[0]).Points == 91, "Awarded credit");
        Reject(() => Apply(new() { Action = "assignment", Date = week.Date, Court = court.Number, Slot = court.Slot, Ids = ids.Reverse().ToArray() }));
        var second = week.Courts[1];
        var original = second.Seats[0].First.Value;
        Apply(new() { Action = "substitute", Date = week.Date, Court = second.Number, Slot = second.Slot, Replacement = new(original, null, 2, 6, "") });
        Check(RotatingPairsOperations.Participants(second, 1).Contains(original) && !RotatingPairsOperations.Participants(second, 2).Contains(original), "Mid-session absence");
        var filling = second.Seats[2].First.Value;
        var missing = second.Seats[0].Second.Value;
        var fill = new Replacement(missing, filling, 2, 2, "Approved six-player court", Split: true);
        void Move(Replacement move) => Apply(new()
        {
            Action = "substitute",
            Date = week.Date,
            Court = second.Number,
            Slot = second.Slot,
            Reason = fill.Reason,
            Replacement = move
        });
        Reject(() => Move(fill with { Split = false }));
        Reject(() => Move(fill with { FromGame = 3, ThroughGame = 3 }));
        Move(fill);
        var six = RotatingPairsOperations.Participants(second, 2);
        Check(six.Length == 6 && six.Distinct().Count() == 6 && six.Contains(filling) && !six.Contains(missing), "Six-player split participation");
        Check(RotatingPairsOperations.Participants(second, 3).Length == 7, "Split expired after its approved game");
        foreach (var c in week.Courts.Skip(1)) Scores(c, sample);
        var adjusted = sample.ToArray();
        var pairIds = second.Seats.Select(x => x.PairId).ToArray();
        adjusted[1] = new Game(21, 12, "Award", pairIds.ToDictionary(id => id,
            id => new Credit(id == pairIds[0] ? 0 : 21, id != pairIds[0])));
        Scores(second, adjusted, "Verified raw score and six-player split credits");
        Check(second.Games[1].Right == 12 && Credits(second.Games[1], Rotations(pairIds)[0])[pairIds[2]].Points == 21,
            "Raw scores and the split pair's awarded points remain independent");
        Check(RotatingPairsStore.Played(season, filling) == 6, "Split player should receive one personal game per recorded game");
        Act("complete");
        var gold = Enumerable.Range(1, 12).ToArray();
        void Split(string date, int[] ids) => Apply(new() { Action = "division", Date = date, Ids = ids, Confirm = true });
        Reject(() => Split("2027-02-01", gold));
        foreach (var w in season.Weeks.Skip(1).Take(3))
        {
            week = w;
            Act("suggest");
            Act("publish");
            foreach (var c in week.Courts) Scores(c, sample);
            Act("complete");
        }
        var historical = new RotatingPairsSeason();
        var replay = new Week { Date="2027-01-04", Purpose="Seeding", Status="Recorded", Courts=[new Court {
            SourceSheet="fixture", Seats=court.Seats, Games=[.. sample] }] };
        historical.Weeks.Add(replay);
        Check(historical.CompletedSeedingDates().Length==1,"Historical detailed scores should count toward seeding.");
        replay.Courts[0].Games[5]=null;
        Check(historical.CompletedSeedingDates().Length==0,"Incomplete history was treated as a completed seeding week.");
        foreach(var seat in court.Seats) replay.OfficialPoints[seat.PairId]=new OfficialTotal(0,"Official weekly sheet");
        Check(historical.CompletedSeedingDates().Length==1,"Authoritative recorded points were ignored.");
        replay.Status="Draft";
        Check(historical.CompletedSeedingDates().Length==0,"An unconfirmed draft counted as a completed seeding week.");
        var baseline = season.Standings().Select(s => (s.Id, s.Points)).ToArray();
        Split("2027-02-01", gold);
        week = season.Weeks.First(w => w.Purpose == "Split");
        Act("suggest");
        Check(week.Courts.Count == 7 && week.Courts.All(c => c.Seats.Select(s => s.Division).Distinct().Count() == 1), "12/16 split");
        Split("2027-02-02", Enumerable.Range(1, 16).ToArray());
        Check(season.Divisions.Last().Silver.Length == 12 && baseline.SequenceEqual(season.Standings().Select(s => (s.Id, s.Points))), "Division change altered results");
        var tie = season.Standings().First(s => s.Tie != null).Tie;
        var ordered = season.Standings().Where(s => s.Tie == tie).Select(s => s.Id).Reverse().ToArray();
        Apply(new() { Action = "rolloff", Tie = tie, Ids = ordered });
        Check(season.Standings().Where(s => s.Tie == tie).Select(s => s.Id).SequenceEqual(ordered), "Physical roll-off order");
        week = season.Weeks.Last();
        Apply(new() { Action = "capacity", Date = week.Date, OpenCourts = new() { ["20:30"] = [2] } });
        Reject(() => Act("suggest"));
        Apply(new() { Action = "assignment", Date = week.Date, Court = 2, Slot = "20:30", Ids = ids });
        Check(week.Courts.Single().Number == 2 && week.Courts.Single().Slot == "20:30", "Week-specific court availability");
        var playoff = week.Courts.Single();
        var playoffIds = playoff.Seats.Select(s => s.PairId).ToArray();
        Apply(new() { Action = "capacity", Date = week.Date, OpenCourts = new() { ["20:30"] = [2, 3] } });
        Apply(new() { Action = "assignment", Date = week.Date, FromDate = week.Date, FromSlot = "20:30", FromCourt = 2, Slot = "20:30", Court = 3, Ids = playoffIds });
        Check(week.Courts.Single().Number == 3, "Atomic court reschedule");
        Act("publish");
        Scores(week.Courts.Single(), sample);
        Act("complete");
        Check(week.Status == "Complete" && season.Standings().Sum(r => r.Games) == baseline.Length * 4 * 6 && week.Courts.Single().Games.All(g=>g?.Left.HasValue==true && g.Right.HasValue), "Playoff results stay separate from regular season standings");
        var archive = new RotatingPairsSeason { Settings = season.Settings };
        archive.Pairs = ids.Select(id => new Pair(id, "Source " + id, null, null, true)).ToList();
        var sheet = new Court { SourceSheet = "source/strip", ScheduleColumn = true, Slot = "", Number = 1,
            Seats = archive.Pairs.Select(p => new Seat(p.Id, null, null, "", p.Name)).ToArray() };
        var recorded = new Week { Date = "2027-01-04", Purpose = "Seeding", Status = "Recorded", Target = 21, Courts = [sheet] };
        archive.Weeks.Add(recorded);
        for (var i = 0; i < ids.Length; i++) recorded.OfficialPoints[ids[i]] = new(expected[i].Item1, "Weekly reference");
        var raw = sample.ToArray();
        raw[5] = null;
        void Recover(Game[] games, string why) => RotatingPairsOperations.Apply(archive, new() { Action = "scores", Date = recorded.Date,
            Confirm = true, Scores = [new(sheet.Number, sheet.Slot, games)], Reason = why }, []);
        Check(archive.Standings().All(r => r.Games == 0 && r.Average == null), "Aggregates fabricated games.");
        Check(archive.PairCourts(ids[0],archive.Standings().Single(s=>s.Id==ids[0])).Single().Games.Length==0,"Aggregate fabricated a game log.");
        Recover(raw, null);
        Check(archive.PairCourts(ids[0],archive.Standings().Single(s=>s.Id==ids[0])).Single().Games.Last().Status=="Awaiting verification","Pending slot hidden.");
        Check(archive.Standings().All(r => r.History.Single().PointsSource != null && r.Games == 5) &&
            archive.Standings().Sum(r => r.Points) == expected.Sum(v => v.Item1), "Partial scores double-counted.");
        for (var i = 0; i < ids.Length; i++)
            recorded.OfficialPoints[ids[i]] = recorded.OfficialPoints[ids[i]] with {
                Outcomes = new(expected[i].Item2, expected[i].Item3, "Published record") };
        foreach (var row in archive.Standings())
        {
            var index = Array.IndexOf(ids, row.Id);
            Check(row.Games == 5 && row.Wins == expected[index].Item2 && row.Losses == expected[index].Item3 &&
                row.Average == (double)row.History.Single().GamePoints / 5, "Weekly outcome doubled a partial score or changed its average.");
        }
        var savedReference = recorded.OfficialPoints[ids[0]];
        recorded.OfficialPoints[ids[0]] = savedReference with { Outcomes = new(3, 3, "Conflicting record") };
        Recover(sample, "Check points and record independently");
        Check(recorded.OfficialPoints.Count == 4, "Dropped the conflicting reference because only points agreed.");
        recorded.OfficialPoints[ids[0]] = savedReference;
        Recover(sample, "New source confirms sixth game");
        Check(recorded.OfficialPoints.Count == 0 && archive.Standings().All(r => r.Games == 6), "Matching aggregates were not replaced.");
        var sourceSeat=sheet.Seats[0].PairId+"/second";
        RotatingPairsOperations.Apply(archive,new() {Action="scores",Date=recorded.Date,Reason="Recorded missed games",
            Scores=[new(sheet.Number,sheet.Slot,sample,UnlinkedAttendance:new(){[sourceSeat]=[5,6]})]},[]);
        Check(sheet.UnlinkedAttendance[sourceSeat].SequenceEqual([5,6]) && sheet.MissedGames.Count==0,"Unlinked seat created a player identity.");
        var upcoming = new Court { Number = 1, Seats = sheet.Seats.ToArray() };
        archive.Weeks.Add(new Week { Date = "2027-01-11", Courts = [upcoming] });
        var sourcePair = archive.Pairs[0];
        var people = new Dictionary<int, Allport_s_League_Scrambler.Models.Player> {
            [71] = new() { Id = 71, FirstName = "Roster", LastName = "One", IsMale = true },
            [72] = new() { Id = 72, FirstName = "Roster", LastName = "Two", IsMale = false } };
        var match = new Allport_s_League_Scrambler.Models.ReviewedPair(sourcePair.Id, sourcePair.Name, "", 71, 72, "Roster One", "Roster Two", archive.Settings.Starts);
        var edit = System.Text.Json.JsonSerializer.Deserialize<RotatingPairsSeason>(System.Text.Json.JsonSerializer.Serialize(archive));
        edit.ImportedRoster[sourcePair.Id] = new("Roster One","Roster Two",null,null);
        var importedPlayers = new Dictionary<int,bool> { [71]=true,[72]=false,[73]=true };
        void Save(Pair pair,bool confirm=false) => RotatingPairsOperations.Apply(edit,new(){Action="pair",Pair=pair,Confirm=confirm},importedPlayers);
        var historicalCourt = System.Text.Json.JsonSerializer.Serialize(edit.Weeks[0].Courts);
        Save(sourcePair with {Second=72});
        Save(sourcePair with {First=71,Second=72});
        Check(edit.ImportedRoster[sourcePair.Id].First==71 && edit.ImportedRoster[sourcePair.Id].Second==72 &&
            edit.Weeks[1].Courts[0].Seats[0].Second==72 && edit.Weeks[1].Courts[0].Seats[0].First==71,"Imported positions were not resolved independently.");
        Reject(()=> Save(sourcePair with {First=71,Second=71}));
        Reject(()=> Save(sourcePair with {First=9999,Second=72}));
        Save(sourcePair with {First=73,Second=72});
        Check(edit.FormerMembers[sourcePair.Id].Contains(71) && edit.ImportedRoster[sourcePair.Id].First==71 &&
            historicalCourt==System.Text.Json.JsonSerializer.Serialize(edit.Weeks[0].Courts),"A replacement rewrote the historical roster or games.");
        var shared = new Pair(0,"Shared",71,72,true);
        Reject(()=>Save(shared));
        Save(shared,true);
        Reject(()=>Save(shared,true));
        Reject(() => RotatingPairsOperations.LinkReviewedRoster(archive, [match with { FirstName = "Wrong" }], people));
        Check(RotatingPairsOperations.LinkReviewedRoster(archive, [match], people) &&
            !RotatingPairsOperations.LinkReviewedRoster(archive, [match], people) && upcoming.Seats[0].First == 71 &&
            sheet.Seats[0].First == null && RotatingPairsStore.Played(archive, 71) == 0, "Historical roster linking changed participation or duplicated membership.");
        archive.ImportedRoster[sourcePair.Id] = new("Roster One", "Roster Two", 71, 72);
        Check(RotatingPairsStore.Played(archive,71) == 0 && archive.PairAttendance(sourcePair.Id,72)==(4,6),
            "Historical attendance must follow a verified seat while other seats remain unknown.");
        RotatingPairsOperations.Apply(archive, new PairsCommand { Action = "scores", Date = recorded.Date, Confirm = true,
            Scores = [new(sheet.Number,sheet.Slot,sample,new(){[71]=[],[72]=[5,6]})], Reason="Verified historical attendance" }, []);
        Check(RotatingPairsStore.Played(archive,71) == 6 && RotatingPairsStore.Played(archive,72) == 4,
            "Verified archival attendance was lost");
        Console.WriteLine("Historical aggregate reconciliation, nullable membership and idempotent roster confirmation passed.");
        Console.WriteLine("Rotating pairs scoring, adjustments, mixed rosters, calendar, availability, court protection, 28-pair division changes, playoffs and roll-offs passed.");
    }
}
