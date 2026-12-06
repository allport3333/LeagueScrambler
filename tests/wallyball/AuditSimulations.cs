using System.Globalization;
using Allport_s_League_Scrambler.Services.Wallyball;

// Invoke the shipping model directly. These scenarios run in memory without a database.
static class AuditSimulations
{
    static readonly DateOnly Start = new(2020,1,1);
    static readonly RatingEvent Event = new("simulation","Synthetic schedule","Pickup","Wallyball");

    static void Game(List<RatingGame> games, int day, int[] a, int[] b, bool win, int gap=5)
    {
        games.Add(new($"game/{games.Count:D5}",Event,Start.AddDays(day),$"night/{day}",a,b,
            win ? 21 : 21-gap,win ? 21-gap : 21,21,true,[]));
    }
    static SkillFit Fit(List<RatingGame> games) => SkillModels.Fit(games,games.Max(g=>g.Date),new());
    static SkillPoint Current(SkillFit f,int id=1)=>f.Current[id][^1];
    static SkillPoint Career(SkillFit f,int id=1)=>f.Career[id][^1];
    static void Check(bool condition,string description)
    {
        if(!condition) throw new Exception(description);
    }
    static List<RatingGame> Rotation(int n,int wins,int seed,bool reverse=false)
    {
        var rng=new Random(seed);
        var outcomes=Enumerable.Range(0,n).Select(i=>i<wins).ToArray();
        rng.Shuffle(outcomes);
        var games=new List<RatingGame>();
        var partners=Enumerable.Range(2,9).ToArray();
        for(int i=0;i<n;i++)
        {
            rng.Shuffle(partners);
            Game(games,i/4,[1,partners[0]],[partners[1],partners[2]],outcomes[i]^reverse);
        }
        return games;
    }

    public static void Write(string path)
    {
        CultureInfo.CurrentCulture=CultureInfo.InvariantCulture;
        var lines=new List<string>{"# Controlled experiments with the production rating engine",""};
        void Note(string value) { lines.Add(value);lines.Add(""); }
        Note("All schedules are synthetic. Each trial starts at the neutral 1500 prior. Seeds, scorelines, chronology and checks are in AuditSimulations.cs.");
        Note("## A and D. Match volume at fixed performance");
        lines.Add("| Games | Wins | Sequences | Current mean (min–max) | Career mean (min–max) | Mean Current SD | Mean Career SD | Current / Career means of the eight original seeds |");
        lines.Add("|---|---|---|---|---|---|---|---|");
        var volumes=new[]{20,34,50,100,104,200,500,1000}.Select(n=>(n,above:false))
            .Concat(new[]{(34,true),(104,true)});
        foreach(var (n,above) in volumes)
        {
            int wins=above ? (int)Math.Round(n*0.794) : n/2;
            var sample=new List<SkillFit>();
            for(int seed=1;seed<=8;seed++)
            {
                sample.Add(Fit(Rotation(n,wins,seed)));
                if(!above) sample.Add(Fit(Rotation(n,wins,seed,true)));
            }
            var c=sample.Select(f=>Current(f)).ToArray();
            var k=sample.Select(f=>Career(f)).ToArray();
            string Stats(SkillPoint[] points)=>$"{points.Average(p=>p.Rating):F1} ({points.Min(p=>p.Rating):F1}–{points.Max(p=>p.Rating):F1})";
            var originalSeeds=sample.Where((_,index)=>above || index%2==0).ToArray();
            lines.Add($"| {n} | {wins} | {sample.Count} | {Stats(c)} | {Stats(k)} | {c.Average(p=>p.Deviation):F1} | {k.Average(p=>p.Deviation):F1} | {originalSeeds.Average(f=>Current(f).Rating):F1} / {originalSeeds.Average(f=>Career(f).Rating):F1} |");
            if(!above) Check(Math.Abs(c.Average(p=>p.Rating)-1500)<.001 && Math.Abs(k.Average(p=>p.Rating)-1500)<.001,"balanced volume symmetry");
        }
        lines.Add("");
        Note("The 50% panel pairs eight randomized schedules with their outcome reversals to isolate directional bias. Ranges show the effect of schedule and outcome order. The last two rows use approximately 79.4% wins, identical margins and the same randomized pool. Additional above-average evidence can legitimately move a raw estimate farther from the prior.");
        Note("## Players of equal skill with unequal opportunities");
        int[] opportunities=[20,50,100,200,500,1000];
        var trials=new List<SkillFit>();
        for(int seed=1;seed<=64;seed++)
        {
            var rng=new Random(seed+7000);
            var games=new List<RatingGame>();
            var field=Enumerable.Range(10,12).ToArray();
            foreach(var (gamesPlayed,player) in opportunities.Select((n,i)=>(n,i+1)))
                for(int i=0;i<gamesPlayed;i++)
                {
                    rng.Shuffle(field);
                    Game(games,i*99/(gamesPlayed-1),[player,field[0]],[field[1],field[2]],
                        rng.Next(2)==1,rng.Next(1,21));
                }
            trials.Add(Fit(games));
        }
        Note("Six equally skilled focal players share a rotating opponent and teammate pool over 100 days. Each game has an independent fair outcome and random margin. All six play on the first and last day. SE measures variability of the trial mean across 64 independent schedules. Model SD is the average published individual uncertainty.");
        lines.Add("| Games | Current mean | SE | Model SD | Career mean | SE | Model SD |");
        lines.Add("|---|---|---|---|---|---|---|");
        foreach(var (gamesPlayed,player) in opportunities.Select((n,i)=>(n,i+1)))
        {
            string Summary(IEnumerable<SkillPoint> values)
            {
                var points=values.ToArray();
                double mean=points.Average(p=>p.Rating);
                double se=Math.Sqrt(points.Sum(p=>Math.Pow(p.Rating-mean,2))/(points.Length*(points.Length-1)));
                return $"{mean:F1} | {se:F1} | {points.Average(p=>p.Deviation):F1}";
            }
            lines.Add($"| {gamesPlayed} | {Summary(trials.Select(f=>Current(f,player)))} | {Summary(trials.Select(f=>Career(f,player)))} |");
        }
        lines.Add("");
        Note("## B and C. Strength of schedule");
        var varied=new List<RatingGame>();
        var random=new Random(1862);
        var rotating=Enumerable.Range(3,10).ToArray();
        for(int i=0;i<200;i++)
        {
            random.Shuffle(rotating);
            Game(varied,i/4,[2,rotating[0]],[rotating[1],rotating[2]],i%2==0);
            if(i%4==0)
            {
                random.Shuffle(rotating);
                Game(varied,i/4,[1,rotating[0]],[rotating[1],rotating[2]],(i/4)%4!=3);
            }
        }
        var evidence=new RatingEvidence(varied.Max(g=>g.Date));
        foreach(var id in Enumerable.Range(1,12)) evidence.Players.Add(id,"Fixture "+id);
        evidence.Games.AddRange(varied);
        var published=RatingPublication.Build(evidence,new());
        foreach(var model in new[]{"Current","Career"})
        {
            var rows=published.Players.Where(p=>p.Standing.Model==model).ToDictionary(p=>p.Standing.Id,p=>p.Standing);
            Check(rows[1].Rank.HasValue && rows[2].Rank.HasValue && rows[1].Rank<rows[2].Rank,"50-game outperformer ranks above 200-game average player");
            Note($"{model}, shared rotating 2v2 pool: 38/50 winner {rows[1].Rating:F1} (rank {rows[1].Rank}); 100/200 winner {rows[2].Rating:F1} (rank {rows[2].Rank}).");
        }
        var schedule=new List<RatingGame>();
        for(int i=0;i<200;i++)
        {
            Game(schedule,i/4,[10],[11],i%10!=0);
            Game(schedule,i/4,[10],[12],i%5!=0);
            Game(schedule,i/4,[12],[11],i%5!=0);
        }
        for(int i=0;i<150;i++)
        {
            if(i<40) Game(schedule,51+i/4,[1],[10],i%4!=0);
            Game(schedule,51+i/4,[2],[12],i%2==0);
            if(i<100)
            {
                Game(schedule,51+i/4,[3],[11],i%5!=0);
                Game(schedule,51+i/4,[4],[10],i%5<3);
            }
        }
        var competition=Fit(schedule);
        foreach(var (id,label) in new[]{(1,"30/40 against the strong anchor"),(2,"75/150 against the average anchor"),(3,"80/100 against the weak anchor"),(4,"60/100 against the strong anchor")})
            Note($"{label}: Current {Current(competition,id).Rating:F1}, Career {Career(competition,id).Rating:F1}.");
        Check(Current(competition).Rating>Current(competition,2).Rating && Career(competition).Rating>Career(competition,2).Rating,"stronger limited evidence");
        Check(Current(competition,4).Rating>Current(competition,3).Rating && Career(competition,4).Rating>Career(competition,3).Rating,"anchored opponent strength");
        Note("## E and F. Sustained change");
        foreach(bool improve in new[]{true,false})
        {
            var games=new List<RatingGame>();
            for(int i=0;i<160;i++)
            {
                bool high=(i>=80)==improve;
                Game(games,i*7,[1],[2],i%5<(high?4:1));
            }
            var fit=Fit(games);
            Note($"{(improve?"Improvement":"Decline")} across two 80-game periods (20% and 80% in opposite orders): Current {fit.Current[1][79].Rating:F1} to {Current(fit).Rating:F1}, final Career {Career(fit).Rating:F1}.");
            Check((Current(fit).Rating>1500)==improve && Math.Abs(Career(fit).Rating-1500)<.01,"career order invariance and current responsiveness");
        }
        Note("## G and H. Repeated partners and disconnected pools");
        foreach(bool sameNight in new[]{true,false})
        {
            var games=new List<RatingGame>();
            for(int i=0;i<200;i++) Game(games,sameNight?0:i,[1,2],[3,4],i%5!=0);
            Game(games,0,[5,6],[7,8],true);
            var fit=Fit(games);
            Note($"200 unchanged 2v2 lineups {(sameNight?"on one date":"on 200 dates")}: each winning-side partner has Current {Current(fit).Rating:F1} (SD {Current(fit).Deviation:F1}) and Career {Career(fit).Rating:F1} (SD {Career(fit).Deviation:F1}). Disjoint comparison pool IDs {fit.Pools[1]} and {fit.Pools[5]}.");
            Check(Math.Abs(Career(fit).Rating-Career(fit,2).Rating)<.001 && Career(fit).Deviation>=250/Math.Sqrt(2) && fit.Pools[1]!=fit.Pools[5],"unidentified teammates retain uncertainty");
        }
        Note("## I. Margin and unequal teams");
        foreach(int gap in new[]{1,16,21})
        {
            var games=new List<RatingGame>();
            Game(games,0,[1,2],[3,4,5],true,gap);
            var fit=Fit(games);
            Note($"21–{21-gap} (2v3): weight {fit.Predictions.Values.Single().Weight:F3}, winner Current change {Current(fit).Rating-1500:F2} each, loser {Current(fit,3).Rating-1500:F2} each, population sum of changes {fit.Current.Values.Sum(v=>v[^1].Rating-1500):F4}.");
            Check(fit.Predictions.Values.Single().Weight<=1.25,"margin bound");
        }
        Note("## J. Population drift with entry");
        var means=new List<double>();var careerMeans=new List<double>();var entrants=new List<double>();
        for(int seed=1;seed<=12;seed++)
        {
            var rng=new Random(seed);var games=new List<RatingGame>();
            for(int season=0;season<5;season++)
            {
                int[] pool=Enumerable.Range(1,8+4*season).ToArray();
                for(int night=0;night<18;night++)
                {
                    rng.Shuffle(pool);
                    for(int i=0;i<pool.Length;i+=4)
                        Game(games,season*365+night*7,pool[i..(i+2)],pool[(i+2)..(i+4)],rng.Next(2)==1,rng.Next(1,21));
                }
            }
            var fit=Fit(games);
            means.Add(fit.Current.Values.Average(v=>v[^1].Rating));
            careerMeans.Add(fit.Career.Values.Average(v=>v[^1].Rating));
            entrants.Add(Enumerable.Range(21,4).Average(i=>Current(fit,i).Rating));
        }
        Note($"Twelve independent fixed seeds, five seasons, fair outcomes, random margins, 8 original players and 4 new entrants each subsequent season. Final population mean Current {means.Average():F2} (range {means.Min():F2}–{means.Max():F2}); Career {careerMeans.Average():F4} (range {careerMeans.Min():F4}–{careerMeans.Max():F4}). Latest entrant cohort mean Current {entrants.Average():F1}.");
        Check(careerMeans.All(m=>Math.Abs(m-1500)<.001),"static team contrasts preserve the population center");
        File.WriteAllText(path,string.Join(Environment.NewLine,lines).TrimEnd()+Environment.NewLine);
    }
}
