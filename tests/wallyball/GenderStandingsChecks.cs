using Allport_s_League_Scrambler.Controllers;
using Allport_s_League_Scrambler.Data;
using Allport_s_League_Scrambler.Models;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Newtonsoft.Json.Linq;

static class GenderStandingsChecks
{
    // Exercise the read endpoint against a known published order, including a second page and pool.
    public static async Task Run(DataContext db,WallyballStandingsController admin)
    {
        var players=Enumerable.Range(1,60).Select(i=>new Player {
            FirstName="Rank"+i.ToString("00"),LastName="GenderFixture",
            Gender=i switch { 1=>"Male", 56=>null, 57=>"Unspecified", _=>"Female" }
        }).ToArray();
        db.Players.AddRange(players);
        await db.SaveChangesAsync();
        long run=(await db.Database.SqlQuery<long>($@"INSERT dbo.WsrRun(Algorithm,Parameters,SourceHash,Cutoff,TriggerSource,State)
            OUTPUT inserted.Id Value VALUES('WSR fixture','{{}}',REPLICATE('0',64),CAST(GETDATE() AS date),'Fixture','Published')").ToListAsync()).Single();
        foreach(var model in new[]{"Current","Career"})
        {
            foreach(var (player,index) in players.Select((p,i)=>(p,i+1)))
            {
                int pool=index==60?2:1;
                bool provisional=index==58, active=index!=59;
                int? rank=provisional || (!active && model=="Current") ? null : pool==2 ? 1 :
                    model=="Career"? (index==59?1:59-index) : index;
                string reliability=provisional?"Provisional":"Established";
                double rating=index switch {58=>1798.45,3 or 4=>1797.40,5=>1797.49,_=>1800-index};
                double conservative=1800-index-(index==2?180:100);
                double winPercent=100-index;
                string name=player.FirstName+" "+player.LastName;
                string document=new JObject {["standing"]=JObject.FromObject(new {id=player.Id, name, model, rating,rank,pool,reliability,active,games=index})}.ToString();
                await db.Database.ExecuteSqlInterpolatedAsync($@"INSERT dbo.WsrPlayer(RunId,Model,PlayerId,Name,Rating,RankingValue,Pool,Rank,Reliability,Active,Games,WinPercent,Document)
                    VALUES({run},{model},{player.Id},{name},{rating},{conservative},{pool},{rank},{reliability},{active},{index},{winPercent},{document})");
            }
        }
        async Task<JObject> Read(string model,string gender,string search="GenderFixture",string reliability="Rated",string activity="All",string sort="Rank",int page=1)
        {
            var result=(OkObjectResult)await admin.Players(run,model,search,reliability,activity,sort,page,gender);
            return JObject.FromObject(result.Value);
        }
        static void Check(bool condition,string message) { if(!condition)throw new Exception(message); }
        foreach(var model in new[]{"Current","Career"})
        {
            var all=await Read(model,"All");
            var women=await Read(model,"Female");
            var remaining=await Read(model,"Female",page:2);
            Check((int)all["count"]==60 && (int)women["count"]==57 && remaining["rows"].Count()==7,"Counts or pagination");
            var rows=women["rows"].Concat(remaining["rows"]).ToList();
            var eligible=rows.Where(r=>r["rank"].Type!=JTokenType.Null);
            foreach(var pool in eligible.GroupBy(r=>(int)r["pool"]))
                Check(pool.OrderBy(r=>(int)r["rank"]).Select(r=>(int)r["genderRank"]).SequenceEqual(Enumerable.Range(1,pool.Count())),"Group order");
            var original=all["rows"].Concat((await Read(model,"All",page:2))["rows"]).ToDictionary(r=>(int)r["id"]);
            foreach(var row in rows)
            {
                var player=original[(int)row["id"]];
                Check(JToken.DeepEquals(row["rank"],player["rank"]) && JToken.DeepEquals(row["rating"],player["rating"]),"Universal rating or rank changed");
            }
            var searched=(await Read(model,"Female","Rank31","Established","Active","Name"))["rows"].Single();
            Check((int)searched["genderRank"]>1 && (int)searched["genderRank"]==(int)rows.Single(r=>(int)r["id"]==(int)searched["id"])["genderRank"],"Search renumbered the selected player");
            var sorted=(await Read(model,"Female",sort:"Games"))["rows"].First();
            var conservativeRows=(await Read(model,"Female",sort:"Conservative"))["rows"];
            var first=conservativeRows.First();
            Check((int)first["id"]==players[2].Id && JToken.DeepEquals(first["rank"],original[players[2].Id]["rank"])
                && JToken.DeepEquals(first["genderRank"],rows.Single(r=>(int)r["id"]==players[2].Id)["genderRank"]),
                "Conservative sort must reorder rows without changing official ranks");
            Check((int)sorted["games"]==60 && (int)sorted["genderRank"]==1,"Alternate sort or disconnected pool");
            Check((await Read(model,"Female",reliability:"Provisional"))["rows"].Single()["genderRank"].Type==JTokenType.Null,"Provisional rank");
            var inactive=(await Read(model,"Female",activity:"Inactive"))["rows"].Single();
            Check(model=="Current"?inactive["genderRank"].Type==JTokenType.Null:(int)inactive["genderRank"]==1,"Inactive eligibility");
            Check((int)(await Read(model,"Unspecified"))["count"]==2 && (int)(await Read(model,"Male"))["count"]==1,"Missing or unspecified gender");
            foreach(var gender in new[]{"All","Female","Male","Unspecified"})
            {
                var official=await Read(model,gender);
                foreach(var row in official["rows"])
                    Check(JToken.DeepEquals(row["position"],row[gender=="All"?"rank":"genderRank"]),"Displayed official rank");

                foreach(var sort in new[]{"Rating","Games","Wins","Conservative","Name"})
                {
                    var result=await Read(model,gender,sort:sort);
                    var next=await Read(model,gender,sort:sort,page:2);
                    var sortedRows=result["rows"].Children<JObject>().Concat(next["rows"].Children<JObject>()).ToArray();
                    var positions=sortedRows.Select(r=>(int)r["position"]).ToArray();
                    // Alphabetical positions can also include unrated profiles outside the search.
                    Check(sort=="Name"?positions.SequenceEqual(positions.Order().Distinct()):
                        positions.SequenceEqual(Enumerable.Range(1,sortedRows.Length)),"Nonsequential "+sort+" positions for "+gender);
                    if(sort=="Rating")
                    {
                        var expected=sortedRows.OrderByDescending(r=>(double)r["rating"]).ThenBy(r=>(int)r["id"]);
                        Check(sortedRows.SequenceEqual(expected),"Stored precision or exact tie order");
                    }
                    var last=sortedRows.Last();
                    var match=await Read(model,gender,(string)last["name"],(string)last["reliability"],
                        (bool)last["active"]?"Active":"Inactive",sort);
                    Check((int)match["rows"].Single()["position"]==positions[^1],"Display filters renumbered "+sort);
                }
            }
            var provisional=(await Read(model,"Female",reliability:"Provisional",sort:"Rating"))["rows"].Single();
            Check((int)provisional["position"]==1 && provisional["rank"].Type==JTokenType.Null,
                "Provisional estimate above established players gets a statistical position only");
            var unrated=(await Read(model,"All","Fixture Player","Unrated",sort:"Rating"))["rows"].First();
            Check(unrated["position"].Type==JTokenType.Null,"Unrated player received a WSR position");
            var byGames=(await Read(model,"All",(string)unrated["name"],"Unrated",sort:"Games"))["rows"].First();
            Check((int)byGames["position"]>60,"Zero-game profile missing its games position");
        }
        Check(await admin.Players(run,gender:"invalid") is BadRequestResult,"Invalid gender accepted");
        Console.WriteLine("PASS gender standings preserve published eligibility, ranks, pools and filters across pages in both models");
    }
}
