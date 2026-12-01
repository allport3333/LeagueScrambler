using System;
using System.Collections.Generic;
using System.Data.Common;
using Allport_s_League_Scrambler.Data;
using Allport_s_League_Scrambler.Security;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Newtonsoft.Json.Linq;

namespace Allport_s_League_Scrambler.Controllers
{
    [ApiController]
    [ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
    [Route("api/historical-seasons")]
    public sealed class HistoricalSeasonsController : ControllerBase
    {
        private const string Public = "(JSON_VALUE(s.Payload,'$.visibility') IS NULL OR JSON_VALUE(s.Payload,'$.visibility') = 'public')";
        private const string Participant = @"EXISTS (SELECT 1 FROM OPENJSON(s.Payload,'$.players') WITH (PlayerId int '$.playerId') p
            JOIN dbo.UsersPlayer link ON link.PlayerId = p.PlayerId WHERE link.UserId = @account)";
        private const string Managed = @"(@admin = 1 OR (@manager = 1 AND EXISTS (
            SELECT 1 FROM dbo.UserLeague link WHERE link.UserId = @account
            AND link.LeagueTypeId = TRY_CONVERT(int,JSON_VALUE(s.Payload,'$.sourceLeagueId')))))";
        private const string Accessible = "(" + Public + " OR " + Participant + " OR " + Managed + ")";

        internal static System.Threading.Tasks.Task<bool> HasManagedSeasons(DataContext db, int account) =>
            db.Database.SqlQueryRaw<bool>(
                "SELECT CAST(CASE WHEN EXISTS (SELECT 1 FROM dbo.HistoricalSeason s WHERE " + Managed +
                ") THEN 1 ELSE 0 END AS bit) AS [Value]",
                new Microsoft.Data.SqlClient.SqlParameter("@account", account),
                new Microsoft.Data.SqlClient.SqlParameter("@admin", false),
                new Microsoft.Data.SqlClient.SqlParameter("@manager", true)).SingleAsync();

        [HttpGet]
        public IActionResult Index() => List(Public);

        [Authorize, HttpGet("mine")]
        public IActionResult Mine() => LeagueAccess.TryGetAccountId(User, out _) ? List(Participant) : Unauthorized();

        [Authorize(Roles = "Admin,Manager"), HttpGet("managed")]
        public IActionResult Manage() => LeagueAccess.TryGetAccountId(User, out _) ? List(Managed) : Unauthorized();

        private IActionResult List(string filter) => Ok(Read(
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
              ) dates WHERE " + filter + " ORDER BY s.SeasonYear DESC, s.Name",
            row => new { slug = row.GetString(0), name = row.GetString(1), year = row.GetInt32(2),
                firstDate = row.IsDBNull(3) ? null : row.GetString(3), lastDate = row.IsDBNull(4) ? null : row.GetString(4),
                hasPlayers = row.GetInt32(5) != 0, hasTeams = row.GetInt32(6) != 0 }));

        [HttpGet("{slug}")]
        public IActionResult Season(string slug)
        {
            if (slug.Length > 100) return NotFound();
            var records = Read("SELECT Payload, ImportedUtc FROM dbo.HistoricalSeason s WHERE Slug = @value AND " + Accessible,
                row => new { season = JObject.Parse(row.GetString(0)), importedUtc = row.GetFieldValue<DateTimeOffset>(1) }, slug);
            return records.Count == 0 ? NotFound() : Ok(records[0]);
        }

        [HttpGet("players/{playerId:int}")]
        public IActionResult PlayerSeasons(int playerId, bool weekly = false) => Ok(Read(@"
            SELECT s.Slug, s.Name, p.Division, p.Rank, p.Score, p.Total, TRY_CONVERT(int, JSON_VALUE(s.Payload,'$.sourceLeagueId')),
                p.Weeks
            FROM dbo.HistoricalSeason s
            CROSS APPLY OPENJSON(s.Payload,'$.players') WITH (
                PlayerId int '$.playerId', Division nvarchar(16) '$.division', Rank int '$.rank',
                Score decimal(19,4) '$.score', Total decimal(19,4) '$.total', Weeks nvarchar(max) '$.weeks' AS JSON) p
            WHERE p.PlayerId = @value AND " + Accessible + " ORDER BY s.SeasonYear DESC, s.Name",
            row => weekly ? (object)new { slug = row.GetString(0), name = row.GetString(1), division = row.GetString(2),
                rank = row.GetInt32(3), score = row.GetDecimal(4), total = row.GetDecimal(5),
                sourceLeagueId = row.IsDBNull(6) ? (int?)null : row.GetInt32(6),
                weeks = row.IsDBNull(7) ? null : JArray.Parse(row.GetString(7)) } :
                new { slug = row.GetString(0), name = row.GetString(1), division = row.GetString(2),
                rank = row.GetInt32(3), score = row.GetDecimal(4), total = row.GetDecimal(5),
                sourceLeagueId = row.IsDBNull(6) ? (int?)null : row.GetInt32(6) }, playerId));

        [HttpGet("players/{playerId:int}/results")]
        public IActionResult PlayerResults(int playerId) => Ok(Read(@"
            SELECT s.Slug, s.Name, p.value FROM dbo.HistoricalSeason s
            CROSS APPLY OPENJSON(s.Payload,'$.players') p
            WHERE TRY_CONVERT(int,JSON_VALUE(p.value,'$.playerId')) = @value AND " + Accessible + " ORDER BY s.SeasonYear DESC, s.Name",
            row => new { slug = row.GetString(0), seasonName = row.GetString(1), result = JObject.Parse(row.GetString(2)) }, playerId));

        private List<T> Read<T>(string query, Func<DbDataReader, T> project, object value = null)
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
            var authenticated = LeagueAccess.TryGetAccountId(User, out var account);
            AddParameter("@account", account);
            AddParameter("@admin", authenticated && User.IsInRole("Admin"));
            AddParameter("@manager", authenticated && User.IsInRole("Manager"));
            using var reader = command.ExecuteReader();
            var result = new List<T>();
            while (reader.Read()) result.Add(project(reader));
            return result;

            void AddParameter(string name, object parameterValue)
            {
                var parameter = command.CreateParameter();
                parameter.ParameterName = name;
                parameter.Value = parameterValue;
                command.Parameters.Add(parameter);
            }
        }
    }
}
