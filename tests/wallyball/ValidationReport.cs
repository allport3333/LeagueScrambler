using System.Globalization;
using Allport_s_League_Scrambler.Services.Wallyball;

static class ValidationReport
{
    public static void Write(RatingEvidence evidence)
    {
        CultureInfo.CurrentCulture=CultureInfo.InvariantCulture;
        var config=new RatingParameters();
        var result=RatingPublication.Build(evidence,config);
        Console.WriteLine("# Development rating validation\n");
        Console.WriteLine($"Cutoff {evidence.Cutoff:yyyy-MM-dd}. Algorithm {SkillModels.Version}. Fingerprint `{evidence.Fingerprint()}`.\n");
        Console.WriteLine("| Source | Events | Games | Both scores | Sides | Identities | Sport | Eligible | Excluded | Players | Eligible dates | Other source issues |\n|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|---:|");
        foreach(var c in result.Coverage)
            Console.WriteLine($"| {c.Format} | {c.Events} | {c.Games} | {c.BothScores} | {c.Opponents} | {c.Participants} | {c.Sport} | {c.Eligible} | {c.Excluded} | {c.Players} | {c.First:yyyy-MM-dd} – {c.Last:yyyy-MM-dd} | {c.UnpairedSources} |");
        Console.WriteLine("\n## Exclusions\n");
        foreach(var c in result.Coverage.Where(c=>!c.Format.Contains("subset")))
            Console.WriteLine($"- **{c.Format}** {string.Join(", ",c.Reasons.OrderByDescending(p=>p.Value).Select(p=>p.Key+" ("+p.Value+")"))}.");
        Console.WriteLine("\n## Distributions\n");
        static string Range(IEnumerable<double> values)
        {
            var a=values.Order().ToArray();
            return a.Length==0?"No estimates":$"{a.Length} estimates, min {a[0]:F1}, median {(a[a.Length/2]+a[(a.Length-1)/2])/2:F1}, max {a[^1]:F1}";
        }
        foreach(var group in result.Players.GroupBy(r=>r.Standing.Model))
        {
            var rows=group.Select(x=>x.Standing).ToArray();
            Console.WriteLine($"### {group.Key}\n\n{Range(rows.Where(s=>s.Rating!=null).Select(s=>s.Rating.Value))}. "+
                string.Join(", ",rows.CountBy(s=>s.Reliability).Select(p=>$"{p.Value} {p.Key}"))+".\n");
            foreach(var bucket in rows.Where(s=>s.Games>0).GroupBy(s=>s.Games<20?"1–19":s.Games<100?"20–99":"100+"))
                Console.WriteLine($"- {bucket.Key} games — {Range(bucket.Select(p=>p.Rating.Value))}.");
            foreach(var f in group.SelectMany(r=>r.Formats.Select(f=>(f.Format,r.Standing))).GroupBy(x=>x.Format))
                Console.WriteLine($"- Players with {f.Key} evidence — {Range(f.Select(x=>x.Standing.Rating.Value))}.");
        }
        var games=evidence.Games.Where(g=>g.Eligible).OrderBy(g=>g.Date).ThenBy(g=>g.Id,StringComparer.Ordinal).ToArray();
        Console.WriteLine("\n## Examples\n");
        foreach(var g in games.GroupBy(g=>g.Event.Format).Select(g=>g.Last()))
        {
            var p=result.Fit.Predictions[g.Id];
            var id=g.A[0];
            var history=result.Fit.Current[id];
            var point=history.Single(h=>h.Date==g.Date);
            Console.WriteLine($"- {g.Event.Format} `{g.Id}`, {g.Date:yyyy-MM-dd}. First side scored {g.ScoreA}–{g.ScoreB}, pregame expected win {p.Expected:P1}, weight {p.Weight:F3}. "+
                $"Player #{id} moved from {history.LastOrDefault(h=>h.Date<g.Date)?.Rating??1500:F1} to {point.Rating:F1} across that date. Their full-record career fit is {result.Fit.Career[id][^1].Rating:F1}.");
        }
        Console.WriteLine("\n## Forward validation\n");
        var dates=games.Select(g=>g.Date).Distinct().ToArray();
        if(dates.Length<5){Console.WriteLine("Too few distinct dates for a chronological holdout.");return;}
        Console.WriteLine("Two non-overlapping chronological holdouts. Fit only through the last training date. Unseen players start at 1500. For each prediction, the outcome is the first side winning. Neutral predictions have Brier 0.250 and log loss 0.693.\n");
        foreach(var cfg in new[]{config,config with { AnnualDrift=70,MarginWeight=.15 }})
        {
            var predictions=new List<(string Model,string Format,bool Established,double P,double Y)>();
            foreach(var (fraction,limit) in new[]{(.60,.80),(.80,1.0)})
            {
                var cutoff=dates[(int)(dates.Length*fraction)-1];
                var stop=dates[(int)(dates.Length*limit)-1];
                var train=new RatingEvidence(cutoff);
                foreach(var p in evidence.Players)train.Players.Add(p.Key,p.Value);
                train.Games.AddRange(games.Where(g=>g.Date<=cutoff));
                var fit=RatingPublication.Build(train,cfg);
                foreach(var group in fit.Players.GroupBy(p=>p.Standing.Model))
                {
                    var states=group.ToDictionary(p=>p.Standing.Id,p=>p.Standing);
                    foreach(var g in games.Where(g=>g.Date>cutoff && g.Date<=stop))
                    {
                        double Team(int[] ids)=>ids.Average(id=>states[id].Rating??1500);
                        var p=1/(1+Math.Pow(10,(Team(g.B)-Team(g.A))/400));
                        predictions.Add((group.Key,g.Event.Format,g.A.Concat(g.B).All(id=>states[id].Reliability=="Established"),p,Math.Sign(g.ScoreA.Value-g.ScoreB.Value)*.5+.5));
                    }
                }
            }
            Console.WriteLine($"### Annual drift {cfg.AnnualDrift}, margin weight {cfg.MarginWeight:F2}\n");
            foreach(var model in predictions.GroupBy(p=>p.Model))
            foreach(var bucket in model.SelectMany(x=>new[]{"All",x.Format,x.Established?"All established":"Includes provisional",x.P<.4?"p < 0.4":x.P>.6?"p > 0.6":"p 0.4–0.6"}.Select(key=>(key,x))).GroupBy(y=>y.key))
            {
                var b=bucket.Select(y=>y.x).ToArray();
                Console.WriteLine($"- {model.Key}, {bucket.Key}: {b.Length} games, Brier {b.Average(x=>Math.Pow(x.P-x.Y,2)):F3}, log loss {b.Average(x=>-x.Y*Math.Log(x.P)-(1-x.Y)*Math.Log(1-x.P)):F3}, mean forecast {b.Average(x=>x.P):P1}, observed {b.Average(x=>x.Y):P1}.");
            }
            Console.WriteLine();
        }
        Console.WriteLine("The models predict outcomes, so no score-error metric is defined. Repeated opponents within dates limit effective validation size. Sparse bridges, stable teams and incomplete individual lineups restrict comparisons. Format distributions describe the same universal estimate and can overlap. Eligible formats with few held-out games cannot support separate calibration. These exploratory comparisons do not certify predictive superiority or tune the ordering of particular players.");
    }
}
