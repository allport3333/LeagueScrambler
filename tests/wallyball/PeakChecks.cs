using Allport_s_League_Scrambler.Services.Wallyball;

static class PeakChecks
{
    public static void Run()
    {
        var start=new DateOnly(2026,1,1);
        PeakGame[] games=[new(start,[2]),new(start,[2]),new(start.AddDays(1),[3])];
        var parameters=new RatingParameters(MinimumGames:3,MinimumDates:2,MinimumOpponents:2);
        HistoricalEstimate[] history=[
            new(start.AddDays(-1),1500,250), new(start,1490,180),
            new(start.AddDays(1),1480,200), new(start.AddDays(2),1480,201)
        ];
        var peak=CurrentSkillPeak.From(history,games,parameters,1480);
        Check(peak.Highest==new PeakEstimate(1490,start,"Provisional"),"pre-game baseline excluded");
        Check(peak.Established==new PeakEstimate(1480,start.AddDays(1),"Established"),"dated reliability and established peak");
        Check(peak.Difference==10,"raw Current Skill gap");
        history[0]=new(start.AddDays(3),1490,190);
        peak=CurrentSkillPeak.From(history,games,parameters,1490);
        Check(peak.Highest.Date==start && peak.Established.Date==start.AddDays(3) && peak.Difference==0,
            "earliest attainment retained when a personal best is matched");
        Check(CurrentSkillPeak.From(history,[],parameters,1500)==null,"no games, no peak");
        Check(CurrentSkillPeak.From([new(null,1610,null)],games,parameters,1610).Highest==
            new PeakEstimate(1610,null,null),"unknown achievement date and reliability preserved");
        Check(CurrentSkillPeak.From([new(start,1500,250)],games,parameters,1500).Highest.Rating==1500,
            "verified post-game neutral estimate counts");
        Check(CurrentSkillPeak.From(history,games,parameters with {MinimumOpponents=3},1490).Established==null,
            "different publication thresholds apply independently");
    }
    private static void Check(bool result,string detail)
    {
        if(!result) throw new Exception(detail);
        Console.WriteLine("PASS peak: "+detail);
    }
}
