using Allport_s_League_Scrambler.Services.Wallyball;
using System.Globalization;

static class TopBalancingChecks
{
    private record Trial(double TopBias, double OtherBias, double Error, double SD, double Brier, double AdjustedError);
    private static readonly DateOnly Start = new(2023, 1, 1);
    private static double Expected(double difference) => 1 / (1 + Math.Pow(10, -difference / 400));

    private static Trial[] Simulate(string schedule, int size, int seed)
    {
        var random = new Random(seed);
        var players = Enumerable.Range(1, 24).ToArray();
        int topCount = players.Length / size;
        bool equal = schedule == "equal labels";
        // Center both within-group variation and the whole population on the model prior.
        double Truth(int id)
        {
            if (equal) return 1500;
            int group = id <= topCount ? topCount : 24 - topCount;
            int index = id <= topCount ? id - 1 : id - topCount - 1;
            return 1500 + (id <= topCount ? 240 : -240d / (size - 1)) + 12 * (index - (group - 1) / 2d);
        }
        var games = new List<RatingGame>();
        var wins = new int[25];
        var item = new RatingEvent("synthetic-kq", "Simulated King Queen", "King Queen", "Wallyball");
        int[][] locked = null;
        for (int night = 0; night < 60; night++)
        {
            var date = Start.AddYears(night / 20).AddDays(7 * (night % 20));
            var shuffled = players.ToArray();
            random.Shuffle(shuffled);
            bool outside = schedule == "mixed" && night % 4 == 0;
            int[][] teams;
            if (schedule == "random" || outside) teams = shuffled.Chunk(size).ToArray();
            else
            {
                var ranked = schedule == "standings" ? shuffled.OrderByDescending(p => wins[p]).ToArray() : players;
                var top = ranked.Take(topCount).ToArray();
                var others = ranked.Skip(topCount).ToArray();
                random.Shuffle(others);
                teams = top.Select((id, i) => others.Skip(i * (size - 1)).Take(size - 1).Prepend(id).ToArray()).ToArray();
                if (schedule == "fixed partners") teams = locked ??= teams;
            }
            random.Shuffle(teams);
            for (int i = 0; i < teams.Length; i += 2)
            {
                var a = teams[i];
                var b = teams[i + 1];
                double probability = Expected(a.Average(Truth) - b.Average(Truth));
                for (int round = 0; round < 3; round++)
                {
                    bool won = random.NextDouble() < probability;
                    foreach (int id in won ? a : b) wins[id]++;
                    int losingScore = random.Next(10, 21);
                    games.Add(new($"sim/{games.Count:D5}", outside ? item with {Format="Pickup"} : item, date,
                        $"night/{night}", a,b,won ? 21 : losingScore,won ? losingScore : 21,21,true,[]));
                }
            }
        }
        // Fit only the first two seasons. The third season is a prospective, frozen-model test.
        var cutoff = Start.AddYears(2).AddDays(-1);
        var fit = SkillModels.Fit(games, cutoff, new());
        return new[] {fit.Current,fit.Career}.Select(model => {
            double Estimate(int id) => model[id][^1].Rating;
            double Error(int id) => Estimate(id) - Truth(id);
            var later = games.Where(g => g.Date > cutoff);
            double brier = later.Average(g => Math.Pow(Expected(g.A.Average(Estimate) - g.B.Average(Estimate))
                - (g.ScoreA > g.ScoreB ? 1 : 0), 2));
            // Sensitivity only. This centered hypothetical label adjustment gives no contrast
            // when both sides contain the same fraction of designated players.
            double Adjusted(int id) => Error(id) + (id <= topCount ? 120 : -120d / (size - 1));
            return new Trial(players.Take(topCount).Average(Error), players.Skip(topCount).Average(Error),
                Math.Sqrt(players.Average(id => Math.Pow(Error(id), 2))),players.Average(id => model[id][^1].Deviation),
                brier,Math.Sqrt(players.Average(id => Math.Pow(Adjusted(id), 2))));
        }).ToArray();
    }

    public static void Run()
    {
        CultureInfo.CurrentCulture = CultureInfo.InvariantCulture;
        Console.WriteLine("Schedule | Size | Model | Top bias | Other bias | RMSE | Mean SD | Held-out Brier | RMSE with hypothetical label offset");
        foreach (var schedule in new[]{"random","one top","fixed partners","equal labels","standings","mixed"})
        foreach (int size in schedule == "one top" ? new[]{2,3,4} : new[]{3})
        {
            var trials = Enumerable.Range(1,24).Select(seed => Simulate(schedule,size,seed)).ToArray();
            for (int m = 0; m < 2; m++)
            {
                var results = trials.Select(t => t[m]).ToArray();
                double bias = results.Average(t => t.TopBias);
                if (schedule == "one top" && Math.Abs(bias + 240) > 1e-6)
                    throw new Exception("A balanced design supplied spurious information about the Top group mean.");
                if (schedule == "equal labels" && results.Average(t => t.AdjustedError - t.Error) <= 0)
                    throw new Exception("Expected a label bonus to hurt equal-skill recovery.");
                Console.WriteLine($"{schedule} | {size} | {(m == 0 ? "Current" : "Career")} | {bias:F1} | {results.Average(t=>t.OtherBias):F1} | {results.Average(t=>t.Error):F1} | {results.Average(t=>t.SD):F1} | {results.Average(t=>t.Brier):F4} | {results.Average(t=>t.AdjustedError):F1}");
            }
        }
    }
}
