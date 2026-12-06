using System;
using System.Linq;
using System.Collections.Generic;
using System.Globalization;
using static Allport_s_League_Scrambler.Services.RotatingPairsSeason;

namespace Allport_s_League_Scrambler.Services;

public sealed class PairsCommand
{
    public PlayoffFormat[] Formats { get; set; }
    public string Division { get; set; }
    public Dictionary<string,int[]> PlayoffSeeds { get; set; }
    public int PlayoffStage { get; set; }
    public string[] StageSlots { get; set; }
    public bool KeepPublishedPlayoffField { get; set; }
    public bool ResetPlayoffAdvancement { get; set; }
    public int Revision { get; set; }
    public string Action { get; set; }
    public string Reason { get; set; }
    public Rules Settings { get; set; }
    public Pair Pair { get; set; }
    public string Date { get; set; }
    public string NewDate { get; set; }
    public string Purpose { get; set; }
    public int Court { get; set; }
    public string Slot { get; set; }
    public int FromCourt { get; set; }
    public string FromSlot { get; set; }
    public string FromDate { get; set; }
    public int[] Ids { get; set; }
    public Dictionary<int, string[]> Availability { get; set; }
    public Dictionary<string, int[]> OpenCourts { get; set; }
    public string PlayDay { get; set; }
    public string Tie { get; set; }
    public Replacement Replacement { get; set; }
    public sealed record DraftCourt(int Number, string Slot, int[] Ids, int? Tier = null);
    public DraftCourt[] Assignments { get; set; }
    public CourtKey[] ReleaseDraftCourts { get; set; }
    public sealed record CourtKey(int Number, string Slot);
    public int? SchedulingStep { get; set; }
    public CourtScore[] Scores { get; set; }
    public bool Confirm { get; set; }
    public int Step { get; set; }
    public sealed record CourtScore(int Number, string Slot, Game[] Games, Dictionary<int, int[]> Attendance = null, Dictionary<string,int[]> UnlinkedAttendance = null);
}
public static class RotatingPairsOperations
{
    public static bool LinkReviewedRoster(RotatingPairsSeason season, IEnumerable<Models.ReviewedPair> rows, Dictionary<int, Models.Player> players)
    {
        bool changed = false;
        var genders = players.ToDictionary(e => e.Key, e => e.Value.IsMale);
        foreach (var row in rows)
        {
            var pair = season.Pairs.SingleOrDefault(p => p.Id == row.SourcePairId);
            Require(pair is { Active: true } && pair.Name == row.Name && row.SeasonStart == season.Settings.Starts &&
                row.Division == season.Division(row.SourcePairId, "9999-12-31"), "The source pair, season or division differs from this league.");
            Require(row.First != row.Second && players.TryGetValue(row.First, out var first) &&
                row.FirstName == (first.FirstName + " " + first.LastName).Trim() && players.TryGetValue(row.Second, out var second) &&
                row.SecondName == (second.FirstName + " " + second.LastName).Trim(), "Review both existing player identities in this database.");
            changed |= LinkVerifiedMembers(season, pair, row.First, row.Second, genders);
        }
        return changed;
    }
    public static bool LinkVerifiedMembers(RotatingPairsSeason season, Pair pair, int? first, int? second, Dictionary<int, bool> genders, HashSet<int> approvedShared = null)
    {
        Require((pair.First == null || pair.First == first) && (pair.Second == null || pair.Second == second),
            "Use an audited member change for an already linked player.");
        var ids = new[] {first, second}.Where(id => id.HasValue).Select(id => id.Value).ToArray();
        Require(ids.All(genders.ContainsKey) && ids.Distinct().Count() == ids.Length &&
            !(first is int a && second is int b && genders[a] == genders[b]) &&
            !ids.Except(new[]{pair.First, pair.Second}.OfType<int>()).Except(approvedShared ?? [])
                .Any(id => season.Pairs.Any(other => other.Id != pair.Id && other.Active && (other.First == id || other.Second == id))),
            "Approve mixed-roster or shared-player exceptions individually in Pairs management.");
        if (pair.First == first && pair.Second == second) return false;
        season.Pairs[season.Pairs.IndexOf(pair)] = pair with { First = first, Second = second };
        if (season.ImportedRoster.TryGetValue(pair.Id, out var source))
            season.ImportedRoster[pair.Id] = source with { First = source.First ?? first, Second = source.Second ?? second };
        foreach (var court in season.Weeks.Where(w => w.Status is "Draft" or "Published").SelectMany(w => w.Courts).Where(c => !c.Protected))
            court.Seats = court.Seats.Select(seat => seat.PairId == pair.Id
                ? seat with { First = seat.First ?? first, Second = seat.Second ?? second } : seat).ToArray();
        return true;
    }
    private static bool ValidDate(string d) => DateOnly.TryParseExact(d, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out _);
    private static bool ValidTime(string t) => TimeOnly.TryParseExact(t, "HH:mm", CultureInfo.InvariantCulture, DateTimeStyles.None, out _);
    public sealed record CalendarWeek(string Date, string Purpose);
    public static CalendarWeek[] Calendar(Rules rules, string weekday)
    {
        if (!DateOnly.TryParseExact(rules.Starts, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var first) ||
            !DateOnly.TryParseExact(rules.Ends, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var last) ||
            !Enum.GetNames<DayOfWeek>().Contains(weekday) || last.DayNumber - first.DayNumber is < 0 or > 370) return [];
        var day = Enum.Parse<DayOfWeek>(weekday);
        var dates = Enumerable.Range(first.DayNumber, last.DayNumber - first.DayNumber + 1).Select(DateOnly.FromDayNumber)
            .Where(date => date.DayOfWeek == day).ToArray();
        return dates.Select((date, index) => new CalendarWeek(date.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
            index < rules.SeedingWeeks ? "Seeding" : index == rules.SeedingWeeks ? "Position" : index == dates.Length - 1 ? "Playoff" : "Split")).ToArray();
    }
    public static PlayoffRedraw Apply(RotatingPairsSeason s, PairsCommand cmd, Dictionary<int, bool> players)
    {
        PlayoffRedraw redraw = null;
        Require(cmd.Reason?.Length is null or <= 400, "Use a note of up to 400 characters.");
        var w = s.Weeks.Find(v => v.Date == cmd.Date);
        bool editable = w != null && w.Status is "Draft" or "Published";
        var court = w?.Courts.Find(c => c.Number == cmd.Court && c.Slot == cmd.Slot);
        var active = s.Pairs.Where(p => p.Active).Select(p => p.Id).ToArray();
        if (cmd.SchedulingStep.HasValue)
            Require(cmd.SchedulingStep is >= 1 and <= 6 && (w?.Status == "Draft" || cmd.Action is "week" or "playoff-format" or "playoff-generate" or "playoff-refresh") &&
                cmd.Action is "playoff-format" or "playoff-generate" or "playoff-refresh" or "playoff-edit" or "week" or "schedule-progress" or "availability" or "capacity" or "schedule-draft" or "suggest",
                "Select an editable schedule and a valid scheduling step.");
        var bracket = s.PlayoffOwner(w);
        if (bracket != null && cmd.Action is "reschedule" or "cancel" or "capacity" or "assignment" or "schedule-draft" or "suggest" or "publish")
            throw new ArgumentException("Use the playoff bracket to configure, adjust and publish these courts.");
        if (cmd.FromDate != null && s.PlayoffOwner(s.Weeks.Find(day=>day.Date==cmd.FromDate))!=null && cmd.Action=="assignment")
            throw new ArgumentException("Move this court through its playoff bracket.");
        if (cmd.Action=="complete" && bracket!=null)
            Require(bracket.Bracket.All(d=>s.PlayoffResults(bracket,d).Where(r=>d.Format.Rounds[r.Stage].Date==w.Date).All(r=>r.Ready)),
                "Score all playoff stages scheduled on this date and resolve qualification ties first.");
        if (cmd.Action=="substitute" && court?.PlayoffStage is int subStage)
            Require(bracket.Bracket.Single(d=>d.Format.Division==court.Seats[0].Division).Published>=subStage,"Publish the stage before changing attendance.");
        switch (cmd.Action)
        {
            case "playoff-refresh":
            case "playoff-sync":
            case "playoff-republish":
                redraw = s.RefreshPlayoff(w, cmd);
                break;
            case "playoff-format":
            case "playoff-clear":
            case "playoff-generate":
            case "playoff-publish":
            case "playoff-tie":
            case "playoff-rules":
            case "playoff-times":
            case "playoff-withdraw":
            case "playoff-edit":
                s.ChangePlayoff(w,cmd);break;
            case "settings":
                var r = cmd.Settings;
                Require(r is { Courts: >= 1 and <= 40, Target: >= 1 and <= 99, SeedingWeeks: >= 1 and <= 52 } && r.Slots is { Length: >= 1 and <= 24 }
                    && r.Slots.All(ValidTime) && r.Slots.Distinct().Count() == r.Slots.Length, "Check the court count, time slots, scoring target and seeding weeks.");
                Require((string.IsNullOrEmpty(r.Starts) || ValidDate(r.Starts)) && (string.IsNullOrEmpty(r.Ends) || ValidDate(r.Ends))
                    && (string.IsNullOrEmpty(r.Starts) || string.IsNullOrEmpty(r.Ends) || string.CompareOrdinal(r.Starts, r.Ends) <= 0), "Check the season dates.");
                Require(r.Guidelines?.Length is null or <= 20000, "League rules may contain up to 20,000 characters.");
                Require(!s.Weeks.Any(v => v.Status is "Published" or "Complete" || v.Courts.Any(c => c.HasResults)) || s.Settings.SeedingWeeks == r.SeedingWeeks, "Seeding length is locked once play is published.");
                Require(s.Weeks.Where(v => v.Status is "Draft" or "Published").SelectMany(v => v.Courts).All(c => c.Number <= r.Courts && (c.PlayoffStage.HasValue || r.Slots.Contains(c.Slot))), "Reschedule affected open courts before removing their time or court.");
                Require(r.SessionMinutes is null or >= 1 and <= 1440, "Choose a playing duration of 1 to 1440 minutes.");
                if (r.SessionMinutes.HasValue && r.SessionMinutes != (s.Settings.SessionMinutes ?? 90))
                    foreach (var existingWeek in s.Weeks.Where(v => v.Courts.Count > 0))
                        existingWeek.SessionMinutes ??= s.Duration(existingWeek);
                s.Settings = r with { Slots = r.Slots.Order().ToArray(), SessionMinutes = r.SessionMinutes ?? s.Settings.SessionMinutes };
                break;
            case "pair":
            {
                var p = cmd.Pair;
                Require(p != null && !string.IsNullOrWhiteSpace(p.Name) && p.Name.Trim().Length <= 100, "Enter a permanent pair name.");
                var old = s.Pairs.Find(v => v.Id == p.Id);
                Require(p.Id == 0 || old != null, "Unknown permanent pair.");
                bool imported = old != null && s.ImportedRoster.ContainsKey(old.Id);
                var members = new[] { p.First, p.Second }.OfType<int>().ToArray();
                Require(members.Length > 0 && members.All(players.ContainsKey) && members.Distinct().Count() == members.Length &&
                    (p.First.HasValue || imported && old.First == null) && (p.Second.HasValue || imported && old.Second == null),
                    "Select different registered league players. Only an unlinked imported position may remain empty.");
                p = p with { Name = p.Name.Trim() };
                if (p == old) break;
                Require(!p.Active || members.Length < 2 || !s.Pairs.Any(other => other.Active && other.Id != p.Id &&
                    (other.First == p.First && other.Second == p.Second || other.First == p.Second && other.Second == p.First)),
                    "These two players already form an active permanent pair.");
                var introduced = members.Except(old is {Active:true} ? new[] {old.First,old.Second}.OfType<int>() : []);
                if (p.Active && introduced.Any(id => s.Pairs.Any(other => other.Active && other.Id != p.Id &&
                        (other.First == id || other.Second == id))))
                    Require(cmd.Confirm || !string.IsNullOrWhiteSpace(cmd.Reason), "Approve the shared membership before saving this pair.");
                if (p.Active && members.Length == 2 && players[members[0]] == players[members[1]] &&
                    !(old is { Active: true } && old.First == p.First && old.Second == p.Second))
                    Require(cmd.Confirm || !string.IsNullOrWhiteSpace(cmd.Reason), "Approve the mixed-roster exception before saving this pair.");
                if (old != null)
                {
                    if (imported && (old.First == null || old.Second == null))
                    {
                        var importedMembers = s.ImportedRoster[p.Id];
                        s.ImportedRoster[p.Id] = importedMembers with { First = importedMembers.First ?? (old.First == null ? p.First : null),
                            Second = importedMembers.Second ?? (old.Second == null ? p.Second : null) };
                    }
                    if (old.First == null || old.Second == null)
                        foreach (var upcoming in s.Weeks.Where(week => week.Status is "Draft" or "Published").SelectMany(week => week.Courts).Where(c => !c.Protected))
                            upcoming.Seats = upcoming.Seats.Select(seat => seat.PairId == p.Id ? seat with {
                                First = seat.First ?? (old.First == null ? p.First : null),
                                Second = seat.Second ?? (old.Second == null ? p.Second : null) } : seat).ToArray();
                    var former = s.FormerMembers.GetValueOrDefault(old.Id) ?? [];
                    s.FormerMembers[old.Id] = former.Concat(new[] { old.First, old.Second }.OfType<int>()).Except(members).ToArray();
                    s.Pairs[s.Pairs.IndexOf(old)] = p;
                }
                else s.Pairs.Add(p with { Id = s.Pairs.Select(q => q.Id).DefaultIfEmpty().Max() + 1 });
                break;
            }
            case "calendar":
                Require(ValidDate(s.Settings.Starts) && ValidDate(s.Settings.Ends) && Enum.GetNames<DayOfWeek>().Contains(cmd.PlayDay),
                    "Save the season dates and choose a recurring play day.");
                var first = DateOnly.ParseExact(s.Settings.Starts, "yyyy-MM-dd", CultureInfo.InvariantCulture);
                var last = DateOnly.ParseExact(s.Settings.Ends, "yyyy-MM-dd", CultureInfo.InvariantCulture);
                Require(last.DayNumber - first.DayNumber <= 370, "A season calendar can span at most one year.");
                foreach (var proposed in Calendar(s.Settings, cmd.PlayDay))
                {
                    if (!s.ReservedForPlayoffs(proposed.Date) && s.Weeks.All(v => v.Date != proposed.Date)) s.Weeks.Add(new Week
                    {
                        Date = proposed.Date,
                        PreviouslyPublished = false,
                        Target = s.Settings.Target,
                        Purpose = proposed.Purpose
                    });
                }
                break;
            case "week":
                Require(ValidDate(cmd.Date) && Purposes.Contains(cmd.Purpose), "Select a league date and round purpose.");
                Require((string.IsNullOrEmpty(s.Settings.Starts) || string.CompareOrdinal(cmd.Date, s.Settings.Starts) >= 0) &&
                    (string.IsNullOrEmpty(s.Settings.Ends) || string.CompareOrdinal(cmd.Date, s.Settings.Ends) <= 0), "The week is outside the season dates.");
                Require(w == null && !s.ReservedForPlayoffs(cmd.Date), "This week already exists or is reserved for a playoff stage.");
                s.Weeks.Add(new Week { Date = cmd.Date, Purpose = cmd.Purpose, Target = s.Settings.Target, PreviouslyPublished = false });
                break;
            case "reschedule":
            case "cancel":
                Require(editable && !w.Courts.Any(c => c.Protected), "Only unplayed weeks can be changed.");
                Require(cmd.Action != "cancel" || cmd.Confirm || !string.IsNullOrWhiteSpace(cmd.Reason), "Confirm cancellation of this week.");
                if (cmd.Action == "cancel") w.Status = "Cancelled";
                else
                {
                    Require(ValidDate(cmd.NewDate) && !s.ReservedForPlayoffs(cmd.NewDate) && !s.Weeks.Any(v => v != w && v.Date == cmd.NewDate) && Purposes.Contains(cmd.Purpose), "Choose an unused date and round purpose.");
                    if (w.Status == "Published") w.PreviouslyPublished = true;
                    w.Date = cmd.NewDate; w.Purpose = cmd.Purpose; w.Status = "Draft";
                    foreach (var c in w.Courts)
                    {
                        c.Seats = s.Assignment(w, c.Number, c.Slot, c.DraftPositions ?? c.Seats.Select(x => x.PairId).ToArray()).Seats;
                        s.ValidateBooking(w, c);
                    }
                }
                break;
            case "schedule-progress":
                Require(w?.Status == "Draft" && cmd.SchedulingStep.HasValue, "Select a draft schedule.");
                break;
            case "schedule-draft":
                Require(w?.Status == "Draft" && cmd.Assignments != null, "Choose an editable draft schedule.");
                var edits = cmd.Assignments;
                Require(edits.All(a => a != null && a.Ids != null) &&
                    edits.Select(a => (a.Number, a.Slot)).Distinct().Count() == edits.Length,
                    "A time and court can appear only once.");
                var keys = edits.Select(a => (a.Number, a.Slot)).ToHashSet();
                var affected = w.Courts.Where(c => keys.Contains((c.Number, c.Slot))).ToArray();
                Require(affected.All(c => !c.Protected), "A scored or protected court cannot be reassigned.");
                var retained = w.Courts.Except(affected).ToList();
                var review = new Week { Date = w.Date, Purpose = w.Purpose, Availability = w.Availability, OpenCourts = w.OpenCourts, SessionMinutes = w.SessionMinutes, Courts = retained };
                foreach (var edit in edits.Where(a => a.Ids.Length > 0))
                {
                    var updated = s.Assignment(review, edit.Number, edit.Slot, edit.Ids);
                    updated.Generated = false;
                    s.ValidateBooking(review, updated);
                    if (updated.Seats.Length > 0) retained.Add(updated);
                }
                w.Courts = retained;
                break;
            case "capacity":
                Require(editable, "Choose an editable schedule to change court capacity.");
                var openCourts = ValidateOpenCourts(s, cmd.OpenCourts);
                Require(w.Courts.Where(c => w.Status != "Draft" || c.Protected || w.PreviouslyPublished == true)
                    .All(c => openCourts.GetValueOrDefault(c.Slot)?.Contains(c.Number) == true),
                    "Move the affected assignments before closing a court.");
                if (cmd.Purpose != null && cmd.Purpose != w.Purpose)
                {
                    Require(w.Status == "Draft" && w.PreviouslyPublished != true && !w.Courts.Any(c => c.Protected) && Purposes.Contains(cmd.Purpose),
                        "Only an unplayed draft can change round type.");
                    w.Purpose = cmd.Purpose;
                }
                w.OpenCourts = openCourts;
                break;
            case "availability":
                Require(editable && cmd.Availability != null && cmd.Availability.All(a => active.Contains(a.Key) && a.Value != null && a.Value.All(slot=>s.Settings.Slots.Contains(slot) || bracket?.Bracket.Any(d=>d.Format.Rounds.Any(r=>r.Date==w.Date && r.Slots.Contains(slot)))==true)), "Choose availability for active pairs and configured slots.");
                if(cmd.PlayoffSeeds!=null) {
                    Require(w.Purpose=="Playoff" && bracket==null && w.Status=="Draft" && cmd.PlayoffSeeds.All(d=>
                        d.Key is "Gold" or "Silver" && d.Value!=null && d.Value.Distinct().Count()==d.Value.Length &&
                        d.Value.All(id=>active.Contains(id) && s.Division(id,w.Date)==d.Key)), "Review the selected playoff qualifiers against the saved divisions.");
                    w.PlayoffSeeds=cmd.PlayoffSeeds;
                }
                foreach (var a in cmd.Availability)
                {
                    var conflict = w.Courts.Find(c => c.Seats.Any(x => x.PairId == a.Key) && !a.Value.Contains(c.Slot));
                    if (conflict != null && (w.Status != "Draft" || conflict.Protected))
                        throw new ArgumentException($"Move {s.Pairs.First(p => p.Id == a.Key).Name} off Court {conflict.Number} at {conflict.Slot} before changing availability.");
                    w.Availability[a.Key] = a.Value.Distinct().ToArray();
                }
                break;
            case "assignment":
                Require(editable && court?.Protected != true, "A court with scores or approved replacements has locked assignments.");
                if (cmd.FromCourt > 0 && (cmd.FromDate != cmd.Date || cmd.FromCourt != cmd.Court || cmd.FromSlot != cmd.Slot))
                {
                    var origin = s.Weeks.Find(v => v.Date == cmd.FromDate);
                    var previous = origin?.Courts.Find(c => c.Number == cmd.FromCourt && c.Slot == cmd.FromSlot);
                    Require(origin?.Status is "Draft" or "Published" && previous is { Protected: false } && court == null,
                        "Move an unscored court into an open time and court.");
                    origin.Courts.Remove(previous);
                    if (origin.Status == "Published") origin.PreviouslyPublished = true;
                    origin.Status = "Draft";
                }
                var assignment = s.Assignment(w, cmd.Court, cmd.Slot, cmd.Ids);
                assignment.Generated=false;
                s.ValidateBooking(w, assignment);
                if (court != null) w.Courts.Remove(court);
                if (assignment.Seats.Length > 0) w.Courts.Add(assignment);
                if (w.Status == "Published") w.PreviouslyPublished = true;
                w.Status = "Draft";
                break;
            case "suggest":
                Require(w?.Status == "Draft", "Only a draft schedule can be regenerated. Edit a published schedule through Management.");
                Require(w.Purpose != "Playoff", "Generate seeded courts through the playoff scheduling workflow.");
                var proposal = s.Suggest(w, cmd.ReleaseDraftCourts);
                Require(proposal.Any(c => c.Seats.Length == 4), "No four-pair courts fit the current availability and capacity. The previous draft has been kept.");
                w.Courts=proposal; w.Status = "Draft";
                break;
            case "publish":
                Require(w != null && Purposes.Contains(w.Purpose), "Choose a supported round type before publishing.");
                Require(editable && w.Courts.Count > 0 && w.Courts.All(c => c.Seats.Length == 4), "Every published court needs four pairs.");
                foreach (var existingCourt in w.Courts)
                {
                    s.ValidateCourtDivision(w.Purpose,w.Date,existingCourt.Number,existingCourt.Seats.Select(seat=>seat.PairId));
                    s.ValidateBooking(w, existingCourt);
                }
                foreach (var c in w.Courts.Where(c => !c.Protected))
                {
                    var current = s.Assignment(w, c.Number, c.Slot, c.Seats.Select(x => x.PairId).ToArray());
                    Require(current.Seats.Zip(c.Seats).All(v => v.First.First == v.Second.First && v.First.Second == v.Second.Second && v.First.Division == v.Second.Division), "The roster or division changed. Review and save the affected draft court.");
                }
                foreach (var c in w.Courts.Where(c=>!c.Protected)) c.Generated=false;
                w.Status = "Published";
                w.PreviouslyPublished = true;
                break;
            case "substitute":
                var sub = cmd.Replacement;
                Require(s.Settings.Substitutes && editable && court?.Seats.Length == 4 && sub != null && sub.FromGame >= 1 && sub.ThroughGame <= 6 && sub.FromGame <= sub.ThroughGame
                    && (sub.Player == null || players.ContainsKey(sub.Player.Value)) && court.Seats.Any(x => x.First == sub.Original || x.Second == sub.Original),
                    "Choose a scheduled player, an approved replacement or absence and a game range.");
                var seat = court.Seats.Single(x => x.First == sub.Original || x.Second == sub.Original);
                var source = court.Seats.FirstOrDefault(x => x.First == sub.Player || x.Second == sub.Player);
                if (sub.Split)
                    Require(source != null && source.PairId != seat.PairId, "Choose a player from a different pair on this court for a split.");
                var higherDivision = sub.Player.HasValue && seat.Division == "Silver" && s.Pairs.Any(pair =>
                    (pair.First == sub.Player || pair.Second == sub.Player) && s.Division(pair.Id, w.Date) == "Gold");
                Require(!higherDivision || cmd.Confirm, "A Gold player replacing a Silver player requires an explicit skill exception.");
                Require(!court.Replacements.Any(v => v.Original == sub.Original && sub.FromGame <= v.ThroughGame && v.FromGame <= sub.ThroughGame), "An approved replacement already covers this game.");
                for (int game = sub.FromGame; game <= sub.ThroughGame; game++)
                {
                    Require(court.Games[game - 1] == null, "A replacement can only affect unplayed games.");
                    if (sub.Split)
                    {
                        var rotation = Rotations(court.Seats.Select(x => x.PairId).ToArray())[(game - 1) / 2];
                        Require(rotation.Left.Contains(source.PairId) != rotation.Left.Contains(seat.PairId),
                            "Choose games where the split player moves to the opposite side.");
                        Require(!court.Replacements.Any(r => game >= r.FromGame && game <= r.ThroughGame &&
                            (r.Original == sub.Player || r.Player == sub.Player || r.Split && r.Player == sub.Original)),
                            "A participation change already covers the split player in this game.");
                    }
                    var concurrent = s.OverlappingCourts(w,court.Slot).Where(entry => !sub.Split || entry.Court != court);
                    Require(sub.Player == null || !concurrent.Any(entry => entry.Court.Slot == court.Slot && entry.Date == w.Date
                        ? Participants(entry.Court, game).Contains(sub.Player.Value)
                        : Enumerable.Range(1,6).Any(n => Participants(entry.Court,n).Contains(sub.Player.Value))),
                        "The substitute is already booked during this court session.");
                }
                court.Replacements.Add(sub with { Reason = cmd.Reason });
                break;
            case "scores":
                Require(w?.Status is "Published" or "Complete" or "Recorded" && cmd.Scores is { Length: > 0 }, "Choose a published court to save scores.");
                Require(cmd.Scores.Select(x => (x.Number, x.Slot)).Distinct().Count() == cmd.Scores.Length, "Each court can be submitted once.");
                var priorFields=bracket?.Bracket.Where(d=>d.Generated>0).ToDictionary(d=>d.Format.Division,d=>s.PlayoffResults(bracket,d));
                var changedScorecards = new HashSet<Court>();
                foreach (var input in cmd.Scores)
                {
                    var c = w.Courts.Find(v => v.Number == input.Number && v.Slot == input.Slot);
                    Require(c?.Seats.Length == 4 && input.Games?.Length == 6, "A scorecard requires a published court and six game positions.");
                    if (c.PlayoffStage is int scoredStage)
                        Require(bracket.Bracket.Single(d=>d.Format.Division==c.Seats[0].Division).Published>=scoredStage,"Publish the playoff stage before entering scores.");
                    if (input.Attendance == null && input.UnlinkedAttendance == null) changedScorecards.Add(c);
                    if (input.Attendance != null)
                    {

                        var members = c.Seats.Select(seat => s.ScheduledMembers(c, seat, includeAttendanceReview: false))
                            .SelectMany(m => new[] { m.First, m.Second }).Where(id => id.HasValue).Select(id => id.Value).ToHashSet();

                        foreach (var (id, missed) in input.Attendance)
                        {
                            Require(members.Contains(id) && (missed == null || missed.All(n => n is >= 1 and <= 6) &&
                                missed.Distinct().Count() == missed.Length), "Choose the games missed by a scheduled player.");
                            var sorted = missed?.Order().ToArray();
                            foreach (var position in c.Seats)
                            {
                                var m = s.ScheduledMembers(c,position);
                                if (m.First == id) c.UnlinkedAttendance?.Remove(position.PairId+"/first");
                                if (m.Second == id) c.UnlinkedAttendance?.Remove(position.PairId+"/second");
                            }
                            if (sorted == null) c.MissedGames.Remove(id);
                            else c.MissedGames[id] = sorted;
                        }
                    }
                    if (input.UnlinkedAttendance != null)
                    {
                        var unresolved = c.Seats.SelectMany(seat =>
                        {
                            var members = s.ScheduledMembers(c,seat,includeAttendanceReview: false);
                            var source = s.ImportedRoster.GetValueOrDefault(seat.PairId);
                            return new[] { (Key:seat.PairId+"/first",Id:members.First,Candidate:source?.First),
                                (Key:seat.PairId+"/second",Id:members.Second,Candidate:source?.Second) };
                        }).Where(member => !member.Id.HasValue).ToDictionary(member => member.Key, member => member.Candidate);
                        foreach (var (position, missed) in input.UnlinkedAttendance)
                        {
                            Require(unresolved.TryGetValue(position,out var candidate) && (missed == null || missed.Distinct().Count()==missed.Length &&
                                missed.All(game => game is >=1 and <=6)), "Choose a scheduled member position and its missed games.");
                            if (missed == null)
                            {
                                c.UnlinkedAttendance?.Remove(position);
                                c.AttendanceMembers?.Remove(position);
                                continue;
                            }
                            if (c.SourceSheet == null && c.HasResults && c.AttendanceMembers?.ContainsKey(position) != true && candidate is int player)
                            {
                                Require(players.ContainsKey(player), "The reviewed player is no longer on the league roster.");
                                (c.AttendanceMembers ??= [])[position] = player;
                            }
                            (c.UnlinkedAttendance ??= [])[position]=missed.Order().ToArray();
                        }
                    }
                    for (int i = 0; i < 6; i++)
                    {
                        var game = input.Games[i];
                        if (game?.Kind == "Ordinary" && game.Left == null && game.Right == null) game = null;
                        if (Equivalent(c.Games[i], game)) continue;
                        Validate(game, w.Target, c.Seats.Select(x => x.PairId).ToArray());
                        Require(w.Status != "Complete" || Complete(game), "A completed week must retain complete results.");
                        c.Games[i] = game;
                        changedScorecards.Add(c);
                    }
                }
                if (w.Status == "Recorded")
                {
                    // Once a court has six verified scores, replace its aggregate only if every official total agrees.
                    foreach (var recorded in changedScorecards)
                    {
                        if (!recorded.Games.All(Complete)) continue;
                        var rotations = Rotations(recorded.Seats.Select(x => x.PairId).ToArray());
                        var totals = recorded.Games.SelectMany((game, i) => Credits(game, rotations[i / 2]))
                            .ToLookup(entry => entry.Key, entry => entry.Value);
                        if (totals.All(group => !w.OfficialPoints.TryGetValue(group.Key, out var official) ||
                            official.Points == group.Sum(c => c.Points) && (official.Outcomes == null ||
                            official.Outcomes.Wins == group.Count(c => c.Won == true) && official.Outcomes.Losses == group.Count(c => c.Won == false))))
                            foreach (var group in totals) w.OfficialPoints.Remove(group.Key);
                    }
                }
                else if (cmd.Step == 5) Advance(s,w, 5);
                s.CheckPlayoffCorrection(w,priorFields,cmd.ResetPlayoffAdvancement,cmd.KeepPublishedPlayoffField);
                if(!cmd.ResetPlayoffAdvancement)s.AdvancePlayoffs(w);
                break;
            case "progress":
                Require(editable, "Choose an open week to continue.");
                Advance(s,w, cmd.Step);
                break;
            case "complete":
                Require(w?.Status == "Published" && w.Courts.Count > 0 && w.Courts.All(c => c.Games.All(Complete)), "Complete all six results on each published court first.");
                w.Status = "Complete";
                w.Step = 6;
                break;
            case "division":
                Require(ValidDate(cmd.Date) && (s.Divisions.Count > 0 || s.CompletedSeedingDates().Count(date => string.CompareOrdinal(date, cmd.Date) < 0) >= s.Settings.SeedingWeeks),
                    "Complete the configured seeding weeks before the split takes effect.");
                Require(cmd.Confirm && cmd.Ids is { Length: > 0 } && cmd.Ids.Length < active.Length && cmd.Ids.Distinct().Count() == cmd.Ids.Length && cmd.Ids.All(active.Contains),
                    "Preview both divisions and confirm the active Gold pairs.");
                Require(!s.Divisions.Any(d => string.CompareOrdinal(d.Effective, cmd.Date) >= 0), "Division changes must follow existing division history.");
                var division = new DivisionChange(cmd.Date, cmd.Ids, active.Except(cmd.Ids).ToArray());
                var future = s.Weeks.Where(v => string.CompareOrdinal(v.Date, cmd.Date) >= 0 && v.Status != "Cancelled").ToArray();
                Require(future.All(v => v.Status is not ("Complete" or "Recorded") && !v.Courts.Any(c => c.Protected)), "Choose an effective date after protected courts.");
                var previousDivision = s.Divisions.OrderByDescending(d => d.Effective).FirstOrDefault();
                Require(previousDivision == null || !previousDivision.Gold.ToHashSet().SetEquals(division.Gold) ||
                    !previousDivision.Silver.ToHashSet().SetEquals(division.Silver), "Choose a division change before confirming.");
                s.Divisions.Add(division);
                foreach (var week in future)
                    foreach (var c in week.Courts)
                    {
                        c.Seats = c.Seats.Select(x => x with { Division = s.Division(x.PairId, week.Date) }).ToArray();
                        if (s.DivisionCourts(week.Purpose,week.Date) && c.Seats.Select(x => x.Division).Distinct().Count() > 1)
                        {
                            if (week.Status == "Published") week.PreviouslyPublished = true;
                            week.Status = "Draft"; // Keep the assigned pairs for explicit organizer review.
                        }
                    }
                break;
            case "rolloff":
                var ties = s.Standings().Where(v => v.Tie != null && v.Tie == cmd.Tie && v.Games > 0).Select(v => v.Id).Order().ToArray();
                Require(ties.Length > 1 && cmd.Ids != null && ties.SequenceEqual(cmd.Ids.Order()), "Record the physical roll-off order for all tied pairs.");
                s.RollOffs[cmd.Tie] = cmd.Ids;
                break;
            default: throw new ArgumentException("Unknown rotating pairs action.");
        }
        if (cmd.SchedulingStep is int schedulingStep)
        {
            var scheduledWeek = s.Weeks.Single(week => week.Date == cmd.Date);
            if (scheduledWeek.Status == "Draft") scheduledWeek.SchedulingStep = schedulingStep;
        }
        return redraw;
    }
    internal static Dictionary<string, int[]> ValidateOpenCourts(RotatingPairsSeason season, Dictionary<string, int[]> openCourts)
    {
        Require(openCourts != null && openCourts.All(t => season.Settings.Slots.Contains(t.Key) &&
            t.Value != null && t.Value.All(n => n >= 1 && n <= season.Settings.Courts)),
            "Choose available courts from the configured time slots.");
        return openCourts.ToDictionary(t => t.Key, t => t.Value.Distinct().Order().ToArray());
    }
    private static void Advance(RotatingPairsSeason season,Week week, int step)
    {
        Require(step is >= 1 and <= 6, "Choose a valid workspace step.");
        Require(step <= 2 || week.Status == "Published", "Publish the court assignments before continuing.");
        var published=week.Courts.Where(c=>season.PublishedCourt(week,c)).ToArray();
        Require(step < 5 || published.Length > 0 && published.All(c => c.Games.All(Complete)),
            "Finish all six games on each court before continuing. Partial scores can be saved individually or together.");
        week.Step = step;
    }
    public static int[] Participants(Court c, int game) => c.Seats.SelectMany(x => new[] { x.First, x.Second }).Select(id =>
    {
        var replacement = c.Replacements.Find(s => s.Original == id && s.FromGame <= game && s.ThroughGame >= game);
        if (replacement != null) return replacement.Player;
        var moved = c.Replacements.Any(s => s.Split && s.Player == id && s.FromGame <= game && s.ThroughGame >= game);
        return moved ? (int?)null : id;
    }).Where(id => id.HasValue).Select(id => id.Value).ToArray();
    public static bool Complete(Game game) => game != null && (game.Kind != "Ordinary" || game.Left.HasValue && game.Right.HasValue);
    private static bool Equivalent(Game a, Game b) => System.Text.Json.JsonSerializer.Serialize(a) == System.Text.Json.JsonSerializer.Serialize(b);
}
