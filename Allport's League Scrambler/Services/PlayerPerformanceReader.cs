using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using Allport_s_League_Scrambler.Data;
using Allport_s_League_Scrambler.Models;
using Microsoft.EntityFrameworkCore;

namespace Allport_s_League_Scrambler.Services;

public static class PlayerPerformanceReader
{
    public sealed record Season(int LeagueId, PlayerSeasonPerformance.KingQueenSeason KingQueen, PlayerSeasonPerformance.TeamSeason Team);

    public static async Task<Season[]> Read(DataContext db, int playerId, int[] kingQueenLeagues, int[] teamLeagues)
    {
        var rounds = await (from result in db.KingQueenRoundScores.AsNoTracking()
                            join team in db.KingQueenTeam on result.KingQueenTeamId equals team.Id
                            where kingQueenLeagues.Contains(team.LeagueID) && team.ScrambleWithScoresToBeSaved &&
                                db.KingQueenPlayer.Any(member => member.PlayerId == playerId && member.KingQueenTeamId == team.Id) &&
                                !db.TournamentRounds.Any(round => round.LeagueId == team.LeagueID &&
                                    round.ScrambleNumber == team.ScrambleNumber && round.VoidedAtUtc != null)
                            select new
                            {
                                team.LeagueID,
                                Round = new ProfileRound { Id = team.Id, ScoreId = result.Id, RoundScore = result.RoundScore,
                                    RoundNumber = result.RoundId, RoundWon = result.RoundWon, DateOfTeam = team.DateOfTeam,
                                    ScrambleNumber = team.ScrambleNumber }
                            }).ToListAsync();
        var teams = await db.LeagueTeam.AsNoTracking().Where(team => teamLeagues.Contains(team.LeagueID))
            .Select(team => new { team.Id, team.LeagueID, Member = db.LeagueTeamPlayer.Any(link =>
                link.LeagueTeamId == team.Id && link.PlayerId == playerId) }).ToListAsync();
        var ownTeams = teams.Where(team => team.Member).Select(team => team.Id).ToArray();
        var scores = await db.LeagueTeamScore.AsNoTracking().Where(score => ownTeams.Contains(score.LeagueTeamId))
            .Select(score => new LeagueTeamScore { Id = score.Id, LeagueTeamId = score.LeagueTeamId,
                OpponentsLeagueTeamId = score.OpponentsLeagueTeamId, Date = score.Date, WonGame = score.WonGame,
                TeamScore = score.TeamScore }).ToListAsync();
        var roundsByLeague = rounds.ToLookup(row => row.LeagueID, row => row.Round);
        var teamsByLeague = teams.ToLookup(team => team.LeagueID);
        var scoresByTeam = scores.ToLookup(score => score.LeagueTeamId);
        return kingQueenLeagues.Union(teamLeagues).Select(id =>
        {
            var own = teamsByLeague[id].Where(team => team.Member).Select(team => team.Id).ToHashSet();
            return new Season(id, PlayerSeasonPerformance.KingQueen(roundsByLeague[id]),
                PlayerSeasonPerformance.Team(own.SelectMany(team => scoresByTeam[team]), own,
                    teamsByLeague[id].Select(team => team.Id).ToHashSet()));
        }).ToArray();
    }
}
