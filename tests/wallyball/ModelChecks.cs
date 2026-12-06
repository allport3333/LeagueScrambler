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
    }
}
