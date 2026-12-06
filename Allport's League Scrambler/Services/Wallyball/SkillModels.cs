using System;
using System.Collections.Generic;
using System.Linq;

namespace Allport_s_League_Scrambler.Services.Wallyball;

public sealed record RatingParameters(int MinimumGames=20,int MinimumDates=3,int MinimumOpponents=6,
    double MaximumDeviation=200,int ActiveMonths=24,double PriorDeviation=250,double AnnualDrift=110,
    double MarginWeight=.25,double NightCorrelation=.12);
public sealed record SkillPoint(DateOnly Date,double Rating,double Deviation);
public sealed record GamePrediction(double Expected,double Actual,double Weight);
public sealed record SkillFit(Dictionary<int,List<SkillPoint>> Current,Dictionary<int,List<SkillPoint>> Career,
    Dictionary<string,GamePrediction> Predictions, Dictionary<int,int> Pools);

public static class SkillModels
{
    public const string Version="WSR-1.1";
    private static readonly double Scale=400/Math.Log(10);
    private sealed record Observation(RatingGame Game,int[] Indices,double[] Coefficients,double Weight,double Outcome)
    {
        public double Probability(double[] skill)
        {
            double z=0;
            for(int i=0;i<Indices.Length;i++) z+=Coefficients[i]*skill[Indices[i]];
            return 1/(1+Math.Exp(-Math.Clamp(z,-35,35)));
        }
    }

    public static SkillFit Fit(IEnumerable<RatingGame> source,DateOnly cutoff,RatingParameters config)
    {
        var games=source.Where(g=>g.Eligible && g.Date<=cutoff).OrderBy(g=>g.Date)
            .ThenBy(g=>g.Id,StringComparer.Ordinal).ToArray();
        var ids=games.SelectMany(g=>g.A.Concat(g.B)).Distinct().Order().ToArray();
        var index=ids.Select((id,i)=>(id,i)).ToDictionary(v=>v.id,v=>v.i);
        var current=ids.ToDictionary(id=>id,_=>new List<SkillPoint>());
        var career=ids.ToDictionary(id=>id,_=>new List<SkillPoint>());
        var predictions=new Dictionary<string,GamePrediction>();
        var root=Enumerable.Range(0,ids.Length).ToArray();
        int Root(int i) { while(root[i]!=i) {root[i]=root[root[i]];i=root[i];} return i; }
        var observations=new List<Observation>();
        foreach(var night in games.GroupBy(g=>(g.Session,g.Date)))
        {
            var counts=night.SelectMany(g=>g.A.Concat(g.B)).CountBy(id=>id).ToDictionary();
            foreach(var g in night)
            {
                var people=g.A.Concat(g.B).ToArray();
                var ix=people.Select(id=>index[id]).ToArray();
                foreach(var i in ix) {int a=Root(i),b=Root(ix[0]);root[Math.Max(a,b)]=Math.Min(a,b);}
                var coefficients=ix.Select((_,i)=>i<g.A.Length?1d/g.A.Length:-1d/g.B.Length).ToArray();
                int first=g.ScoreA.Value, second=g.ScoreB.Value;
                double denominator=Math.Max(1,Math.Max(g.Target??0,Math.Max(first,second)));
                double margin=Math.Abs((double)first-second)/denominator;
                double weight=(1+config.MarginWeight*margin)/(1+config.NightCorrelation*(people.Average(id=>counts[id])-1));
                observations.Add(new(g,ix,coefficients,weight,first==second?.5:first>second?1:0));
            }
        }
        var rows=observations.OrderBy(r=>r.Game.Date).ThenBy(r=>r.Game.Id,StringComparer.Ordinal).ToArray();
        var prior=Math.Pow(config.PriorDeviation/Scale,2);
        var covariance=Diagonal(ids.Length,prior);
        var mean=new double[ids.Length];
        var seen=new bool[ids.Length];
        DateOnly previous=rows.FirstOrDefault()?.Game.Date??cutoff;
        void Drift(DateOnly to)
        {
            var variance=(to.DayNumber-previous.DayNumber)/365.25*Math.Pow(config.AnnualDrift/Scale,2);
            for(int i=0;i<ids.Length;i++) if(seen[i]) covariance[i,i]+=variance;
            previous=to;
        }
        foreach(var day in rows.GroupBy(r=>r.Game.Date))
        {
            Drift(day.Key);
            var gradient=new double[ids.Length];
            var active=new HashSet<int>();
            foreach(var r in day)
            {
                // Fixed day-start gradient and curvature. Rank-one precision additions commute.
                var p=r.Probability(mean);
                predictions[r.Game.Id]=new(p,r.Outcome,r.Weight);
                for(int k=0;k<r.Indices.Length;k++)
                {
                    var i=r.Indices[k];seen[i]=true;active.Add(i);
                    gradient[i]+=r.Weight*(r.Outcome-p)*r.Coefficients[k];
                }
                UpdateCovariance(covariance,r,r.Weight*p*(1-p));
            }
            for(int i=0;i<ids.Length;i++)
            {
                double delta=0;
                foreach(var j in active) delta+=covariance[i,j]*gradient[j];
                mean[i]+=delta;
                if(seen[i]) current[ids[i]].Add(Point(day.Key,mean[i],covariance[i,i]));
            }
        }
        Drift(cutoff);
        for(int i=0;i<ids.Length;i++)
            if(current[ids[i]][^1].Date!=cutoff) current[ids[i]].Add(Point(cutoff,mean[i],covariance[i,i]));

        // Independently refit at each calendar year-end with evidence and the last observed day.
        foreach(var end in rows.GroupBy(r=>r.Game.Date.Year).Select(group=>group.Max(r=>r.Game.Date)))
        {
            var available=rows.TakeWhile(r=>r.Game.Date<=end).ToArray();
            var fitted=Career(available,ids.Length,prior);
            foreach(var i in available.SelectMany(r=>r.Indices).Distinct())
                career[ids[i]].Add(Point(end,fitted.Mean[i],fitted.Variance[i]));
        }
        return new(current,career,predictions,ids.ToDictionary(id=>id,id=>ids[Root(index[id])]));
    }

    private static SkillPoint Point(DateOnly date,double mean,double variance) =>
        new(date,1500+Scale*mean,Scale*Math.Sqrt(variance));
    private static double[,] Diagonal(int n,double value)
    {
        var result=new double[n,n];
        for(int i=0;i<n;i++) result[i,i]=value;
        return result;
    }

    private static void UpdateCovariance(double[,] covariance,Observation game,double information)
    {
        int n=covariance.GetLength(0);
        var column=new double[n];
        for(int i=0;i<n;i++)
            for(int k=0;k<game.Indices.Length;k++) column[i]+=covariance[i,game.Indices[k]]*game.Coefficients[k];
        double variance=0;
        for(int k=0;k<game.Indices.Length;k++) variance+=column[game.Indices[k]]*game.Coefficients[k];
        double scale=information/(1+information*variance);
        for(int i=0;i<n;i++) if(column[i]!=0)
            for(int j=0;j<=i;j++) covariance[j,i]=covariance[i,j]-=scale*column[i]*column[j];
    }

    private static (double[] Mean,double[] Variance) Career(Observation[] games,int n,double prior)
    {
        var mean=new double[n];
        for(int step=0;step<80;step++)
        {
            var precision=Diagonal(n,1/prior);
            var gradient=mean.Select(x=>-x/prior).ToArray();
            foreach(var g in games)
            {
                var p=g.Probability(mean);
                for(int k=0;k<g.Indices.Length;k++)
                {
                    int i=g.Indices[k];
                    gradient[i]+=g.Weight*(g.Outcome-p)*g.Coefficients[k];
                    for(int l=0;l<g.Indices.Length;l++)
                        precision[i,g.Indices[l]]+=g.Weight*p*(1-p)*g.Coefficients[k]*g.Coefficients[l];
                }
            }
            Cholesky(precision,n);
            var delta=Solve(precision,gradient);
            var max=delta.Max(Math.Abs);
            if(max<1e-8)
            {
                var variance=new double[n];
                for(int i=0;i<n;i++)
                {
                    var unit=new double[n];unit[i]=1;
                    variance[i]=Solve(precision,unit)[i];
                }
                return(mean,variance);
            }
            double damping=Math.Min(1,1/max);
            for(int i=0;i<n;i++) mean[i]+=damping*delta[i];
        }
        throw new InvalidOperationException("Career fit did not converge.");
    }

    private static void Cholesky(double[,] matrix,int n)
    {
        for(int i=0;i<n;i++)
        for(int j=0;j<=i;j++)
        {
            double sum=matrix[i,j];
            for(int k=0;k<j;k++) sum-=matrix[i,k]*matrix[j,k];
            matrix[i,j]=i==j?Math.Sqrt(sum):sum/matrix[j,j];
            if(!double.IsFinite(matrix[i,j])) throw new InvalidOperationException("Invalid rating precision.");
        }
    }
    private static double[] Solve(double[,] l,double[] rhs)
    {
        var x=(double[])rhs.Clone();
        for(int i=0;i<x.Length;i++)
        {
            for(int k=0;k<i;k++) x[i]-=l[i,k]*x[k];
            x[i]/=l[i,i];
        }
        for(int i=x.Length-1;i>=0;i--)
        {
            for(int k=i+1;k<x.Length;k++) x[i]-=l[k,i]*x[k];
            x[i]/=l[i,i];
        }
        return x;
    }
}
