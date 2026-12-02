using Microsoft.VisualBasic.FileIO;

internal static class NovemberScorecards
{
    internal const string FileName = "RotatingPairsNovember18CourtScores.csv";
    internal const string ScheduledDate = "2026-11-18";
    internal const string PrintedDate = "2026-11-11";

    // The organizer transcribed each scorecard in rotation order. A source row is independent
    // of the published schedule's ordering and of any earlier aggregate standing.
    internal static Sheet[] Read(string directory, IEnumerable<Pair> pairs)
    {
        var ids = pairs.ToDictionary(pair => pair.Label, pair => pair.Key, StringComparer.Ordinal);
        using var csv = new TextFieldParser(Path.Combine(directory, FileName));
        csv.SetDelimiters(",");
        var header = new[] { "Week", "Date", "ScheduleColumn", "ScheduleTime", "PairA", "PairB", "PairC", "PairD" }
            .Concat(Enumerable.Range(1, 6).SelectMany(i => new[] { $"G{i}A", $"G{i}B" })).ToArray();
        if (csv.ReadFields()?.SequenceEqual(header) != true) throw new InvalidDataException("Unexpected November scorecard columns.");
        var sheets = new List<Sheet>();
        while (!csv.EndOfData)
        {
            var row = csv.ReadFields()!;
            if (row.Length != header.Length || row[0] != "10" || row[1] != ScheduledDate ||
                !int.TryParse(row[2], out var column) || column is < 1 or > 7 ||
                !TimeOnly.TryParseExact(row[3], "HH:mm", out _))
                throw new InvalidDataException($"Invalid November scorecard at CSV row {sheets.Count + 2}.");
            var order = row[4..8].Select(name => ids[name]).ToArray();
            var scores = row[8..].Select(cell => cell == "" ? (int?)null : int.Parse(cell,
                System.Globalization.CultureInfo.InvariantCulture)).Chunk(2).ToArray();
            sheets.Add(new Sheet(FileName, sheets.Count + 2, 10, PrintedDate, null, null, order, scores,
                "Organizer transcription of the second batch printed November 11.", column, row[3]));
        }
        if (sheets.Count != 7 || sheets.Select(s => s.DeclaredColumn).Distinct().Count() != 7 ||
            sheets.SelectMany(s => s.PairOrder).Distinct().Count() != 28)
            throw new InvalidDataException("Expected seven November 18 scorecards covering 28 distinct pairs.");
        return sheets.ToArray();
    }
}
