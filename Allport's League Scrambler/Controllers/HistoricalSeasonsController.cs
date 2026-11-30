using System;
using System.Collections.Generic;
using System.Data.Common;
using Allport_s_League_Scrambler.Data;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Newtonsoft.Json.Linq;

namespace Allport_s_League_Scrambler.Controllers
{
    [ApiController]
    [AllowAnonymous]
    [Route("api/historical-seasons")]
    public sealed class HistoricalSeasonsController : ControllerBase
    {
        [HttpGet]
        public IActionResult Index() => Ok(Read(
            "SELECT Slug, Name, SeasonYear FROM dbo.HistoricalSeason ORDER BY SeasonYear DESC, Name",
            row => new { slug = row.GetString(0), name = row.GetString(1), year = row.GetInt32(2) }));

        [HttpGet("{slug}")]
        public IActionResult Season(string slug)
        {
            if (slug.Length > 100) return NotFound();
            var records = Read("SELECT Payload, ImportedUtc FROM dbo.HistoricalSeason WHERE Slug = @value",
                row => new { season = JObject.Parse(row.GetString(0)), importedUtc = row.GetFieldValue<DateTimeOffset>(1) }, slug);
            return records.Count == 0 ? NotFound() : Ok(records[0]);
        }

        [HttpGet("players/{playerId:int}")]
        public IActionResult PlayerSeasons(int playerId) => Ok(Read(@"
            SELECT s.Slug, s.Name, p.Division, p.Rank, p.Score, p.Total
            FROM dbo.HistoricalSeason s
            CROSS APPLY OPENJSON(s.Payload,'$.players') WITH (
                PlayerId int '$.playerId', Division nvarchar(16) '$.division', Rank int '$.rank',
                Score decimal(19,4) '$.score', Total decimal(19,4) '$.total') p
            WHERE p.PlayerId = @value ORDER BY s.SeasonYear DESC, s.Name",
            row => new { slug = row.GetString(0), name = row.GetString(1), division = row.GetString(2),
                rank = row.GetInt32(3), score = row.GetDecimal(4), total = row.GetDecimal(5) }, playerId));

        private static List<T> Read<T>(string query, Func<DbDataReader, T> project, object value = null)
        {
            using var db = new DataContext();
            db.Database.OpenConnection();
            using var command = db.Database.GetDbConnection().CreateCommand();
            command.CommandText = "SELECT OBJECT_ID(N'dbo.HistoricalSeason', N'U')";
            if (command.ExecuteScalar() == DBNull.Value) return new List<T>();
            command.CommandText = query;
            if (value != null)
            {
                var parameter = command.CreateParameter();
                parameter.ParameterName = "@value";
                parameter.Value = value;
                command.Parameters.Add(parameter);
            }
            using var reader = command.ExecuteReader();
            var result = new List<T>();
            while (reader.Read()) result.Add(project(reader));
            return result;
        }
    }
}
