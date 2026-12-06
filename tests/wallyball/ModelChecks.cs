using Allport_s_League_Scrambler.Services.Wallyball;

static class ModelChecks
{
    public static void Run()
    {
        var start=new DateOnly(2020,1,1);
        var e=new RatingEvidence(start.AddYears(4));
        var item=e.Event("league","Model fixture","King Queen","Wallyball");
        for(int i=1;i<=16;i++) e.Players.Add(i,"Player "+i);
        void Game(int day,int[] a,int[] b,int first,int second)
            =>e.Record(item,"fixture/"+e.Games.Count,start.AddDays(day),"night/"+day,a,b,first,second,21);
        void Require(bool test,string label) { if(!test) throw new Exception(label); Console.WriteLine("PASS "+label); }
        var c=new RatingParameters();
        Game(0,[1,2],[3,4],21,20);
        var close=SkillModels.Fit(e.Games,start,c);
        var blowout=SkillModels.Fit([e.Games[0] with { ScoreB=5 }],start,c);
        Require(close.Current[1][0].Rating>1500 && close.Current[3][0].Rating<1500,"equal teams");
        var gain=close.Current[1][0].Rating-1500;
        Require(blowout.Current[1][0].Rating>1500+gain && blowout.Current[1][0].Rating<1500+gain*1.26,"bounded margin");
        for(int i=1;i<12;i++) Game(i,[1,2],[3,4],21,12);
        Game(12,[1,5],[3,6],21,18);
        var established=SkillModels.Fit(e.Games,start.AddDays(12),c);
        Require(established.Predictions["fixture/12"].Expected>.5,"strong teammate");
        var favored=established.Predictions["fixture/11"];
        Require(favored.Expected>.5 && favored.Actual-favored.Expected<.5,"favorite win");
        var upset=SkillModels.Fit(e.Games.Select(g=>g.Id=="fixture/11"?g with {ScoreA=12,ScoreB=21}:g),start.AddDays(12),c);
        Require(upset.Current[3][11].Rating-established.Current[3][10].Rating>0,"underdog win");
        for(int i=13;i<=50;i++) Game(i*10,[1,2],[3,4],i<38?21:8,i<38?8:21);
        Game(501,[7,8],[9,10],21,0);
        var fit=SkillModels.Fit(e.Games,start.AddDays(501),c);
        Require(fit.Current[1][^1].Rating<fit.Career[1][^1].Rating && fit.Current[3][^1].Rating>fit.Career[3][^1].Rating,"career versus decline and improvement");
        Require(fit.Pools[1]!=fit.Pools[7] && fit.Career[2][^1].Deviation>100,"disconnected and repeated lineups");
        var idle=SkillModels.Fit(e.Games,e.Cutoff,c);
        Require(idle.Current[7][^1].Rating==fit.Current[7][^1].Rating && idle.Current[7][^1].Deviation>fit.Current[7][^1].Deviation &&
            idle.Career[7][^1]==fit.Career[7][^1],"inactivity and career invariance");
        var reverse=SkillModels.Fit(e.Games.AsEnumerable().Reverse(),e.Cutoff,c);
        Require(reverse.Current[1].SequenceEqual(idle.Current[1]) && reverse.Career[1].SequenceEqual(idle.Career[1]),"deterministic replay");
        var publication=RatingPublication.Build(e,c);
        Require(publication.Players.Single(p=>p.Standing.Id==7 && p.Standing.Model=="Current").Standing is {Rank:null,Reliability:"Provisional"},"provisional rank");
        Require(publication.Players.Single(p=>p.Standing.Id==16 && p.Standing.Model=="Career").Standing.Reliability=="Unrated","unrated profile");
        for(int i=0;i<300;i++) Game(600+i,[11],[12],i%2==0?21:10,i%2==0?10:21);
        for(int i=0;i<100;i++) Game(600+i,[13],[14],i%5==0?12:21,i%5==0?21:12);
        var volume=SkillModels.Fit(e.Games,e.Cutoff,c);
        Require(volume.Career[11][^1].Rating<volume.Career[13][^1].Rating,"volume does not buy rating");
        var simultaneous=SkillModels.Fit(e.Games.AsEnumerable().Reverse(),e.Cutoff,c);
        Require(simultaneous.Current[11].SequenceEqual(volume.Current[11]),"simultaneous game order");

        var rotations=new RatingEvidence(start.AddDays(20));
        foreach(int id in Enumerable.Range(1,8)) rotations.Players.Add(id,"Player "+id);
        var pool=rotations.Event("variable","Changing teams","Pickup","Wallyball");
        for(int k=0;k<12;k++)
            rotations.Record(pool,$"rotation/{k}",start.AddDays(k),"court/"+k,[1,2+k%4],[2+(k+1)%4,2+(k+2)%4],15,8,15);
        var mixed=SkillModels.Fit(rotations.Games,rotations.Cutoff,c);
        // Isolate publication from fitting: both eligible estimates clear the SD gate,
        // but a conservative sort reverses them. A still higher provisional cannot rank.
        var rankFit=SkillModels.Fit(rotations.Games,rotations.Cutoff,c);
        foreach(var history in new[]{rankFit.Current,rankFit.Career})
        {
            foreach(var id in history.Keys)
                history[id][^1]=new(rotations.Cutoff,id switch {1=>1800,2=>1790,3=>2000,_=>1550},
                    id switch {1=>195,3=>210,_=>85});
        }
        var rankConfig=c with {MinimumGames=3,MinimumOpponents=1};
        var ranked=RatingPublication.Build(rotations,rankConfig,rankFit).Players;
        foreach(var group in ranked.GroupBy(p=>p.Standing.Model))
        {
            var rows=group.ToDictionary(p=>p.Standing.Id,p=>p.Standing);
            Require(rows[1].Rank==1 && rows[2].Rank==2 && rows[1].RankingValue<rows[2].RankingValue &&
                rows[3].Rank==null && rows[3].Reliability=="Provisional" && rows[4].Rank<rows[5].Rank,
                group.Key+" official ranks use eligible estimates, with stable ties and separate conservative scores");
        }
        Require(Enumerable.Range(2,4).All(id=>mixed.Career[1][^1].Rating>mixed.Career[id][^1].Rating),
            "consistent wins with changing teammates identify individual career strength");
        var source=rotations.Games[0];
        double Weight(int target,int a,int b)=>SkillModels.Fit([source with {Target=target,ScoreA=a,ScoreB=b}],rotations.Cutoff,c).Predictions[source.Id].Weight;
        Require(Math.Abs(Weight(15,15,10)-Weight(21,21,14))<1e-10 && Weight(21,30,28)<Weight(21,21,19),
            "comparable target margins and extended games");
        rotations.Record(pool,"bridge",start.AddDays(10),"later",[1,6],[7,8],11,7,11);
        Require(RatingPublication.Build(rotations,c).Players.All(p=>p.Standing.LimitedComparison),"single connecting player limits cross-group comparison");

        var scale=new RatingEvidence(start.AddDays(60));
        var competition=scale.Event("scale","Connected rotations","King Queen","Wallyball");
        var random=new Random(407);
        var roster=Enumerable.Range(1,240).ToArray();
        foreach(int player in roster) scale.Players.Add(player,"Player "+player);
        for(int day=0;day<60;day++)
        {
            random.Shuffle(roster);
            for(int j=0;j<roster.Length;j+=6)
                scale.Record(competition,$"scale/{day}/{j}",start.AddDays(day),"night/"+day,
                    roster[j..(j+3)],roster[(j+3)..(j+6)],j%4==0?21:15,j%4==0?17:21,21);
        }
        var elapsed=System.Diagnostics.Stopwatch.StartNew();
        var large=RatingPublication.Build(scale,c);
        Require(large.Fit.Predictions.Count==2400 && large.Players.Count(p=>p.Standing.Rating is double v && double.IsFinite(v))==480,
            $"240 players and 2400 games in {elapsed.Elapsed.TotalSeconds:F1}s");
    }
}
