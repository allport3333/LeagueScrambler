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
            @"SELECT s.Slug, s.Name, s.SeasonYear, dates.FirstDate, dates.LastDate,
                CASE WHEN JSON_QUERY(s.Payload,'$.players[0]') IS NOT NULL THEN 1 ELSE 0 END,
                CASE WHEN JSON_QUERY(s.Payload,'$.teams[0]') IS NOT NULL THEN 1 ELSE 0 END
              FROM dbo.HistoricalSeason s
              OUTER APPLY (
                SELECT MIN(d.Day) FirstDate, MAX(d.Day) LastDate
                FROM (
                    SELECT JSON_VALUE(value,'$.date') Day FROM OPENJSON(s.Payload,'$.fixtures')
                    UNION ALL
                    SELECT JSON_VALUE(value,'$.date') Day FROM OPENJSON(s.Payload,'$.events')
                ) d
              ) dates ORDER BY s.SeasonYear DESC, s.Name",
            row => new { slug = row.GetString(0), name = row.GetString(1), year = row.GetInt32(2),
                firstDate = row.IsDBNull(3) ? null : row.GetString(3), lastDate = row.IsDBNull(4) ? null : row.GetString(4),
                hasPlayers = row.GetInt32(5) != 0, hasTeams = row.GetInt32(6) != 0 }));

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
            SELECT s.Slug, s.Name, p.Division, p.Rank, p.Score, p.Total, TRY_CONVERT(int, JSON_VALUE(s.Payload,'$.sourceLeagueId'))
            FROM dbo.HistoricalSeason s
            CROSS APPLY OPENJSON(s.Payload,'$.players') WITH (
                PlayerId int '$.playerId', Division nvarchar(16) '$.division', Rank int '$.rank',
                Score decimal(19,4) '$.score', Total decimal(19,4) '$.total') p
            WHERE p.PlayerId = @value ORDER BY s.SeasonYear DESC, s.Name",
            row => new { slug = row.GetString(0), name = row.GetString(1), division = row.GetString(2),
                rank = row.GetInt32(3), score = row.GetDecimal(4), total = row.GetDecimal(5),
                sourceLeagueId = row.IsDBNull(6) ? (int?)null : row.GetInt32(6) }, playerId));

        [HttpGet("players/{playerId:int}/results")]
        public IActionResult PlayerResults(int playerId) => Ok(Read(@"
            SELECT s.Slug, s.Name, p.value FROM dbo.HistoricalSeason s
            CROSS APPLY OPENJSON(s.Payload,'$.players') p
            WHERE TRY_CONVERT(int,JSON_VALUE(p.value,'$.playerId')) = @value
            ORDER BY s.SeasonYear DESC, s.Name",
            row => new { slug = row.GetString(0), seasonName = row.GetString(1), result = JObject.Parse(row.GetString(2)) }, playerId));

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
