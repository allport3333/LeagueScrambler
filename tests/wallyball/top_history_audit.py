"""Read the immutable publication on Computer A. Write the requested local per-game ledger."""
import argparse
import collections
import csv
import json
import random
import statistics
import subprocess


def rows(statement):
    sql = """SET NOCOUNT ON;
    IF DB_NAME()<>'LeagueScramblerDev' OR @@SERVERNAME<>'BeastAllport' THROW 51000,'Unexpected audit catalog',1;
    """ + statement
    output = subprocess.check_output(
        ["sqlcmd", "-S", "lpc:localhost", "-d", "LeagueScramblerDev", "-E", "-C", "-b",
         "-y", "0", "-w", "65535", "-f", "65001", "-Q", sql], encoding="utf-8-sig")
    return [json.loads(line) for line in output.splitlines() if line.lstrip().startswith("{")]


def main(path, run):
    if run is None:
        run = rows("SELECT (SELECT PublishedRun run FROM dbo.WsrPublication WHERE Id=1 FOR JSON PATH,WITHOUT_ARRAY_WRAPPER)")[0]["run"]
    players = rows(f"SELECT Document FROM dbo.WsrPlayer WHERE RunId={run} AND Model='Current'")
    games = rows(f"SELECT Document FROM dbo.WsrGame WHERE RunId={run} AND Format='King Queen' ORDER BY Played,SourceId")
    histories = {p["standing"]["id"]: p["history"] for p in players}
    if not players or not games:
        raise ValueError(f"Publication {run} has no Current standings or King Queen games")
    names = {p["standing"]["id"]: p["standing"]["name"] for p in players}
    positions = rows("""WITH seats AS (
        SELECT t.Id team,p.PlayerId player,ROW_NUMBER() OVER(PARTITION BY t.Id ORDER BY p.Id) position
        FROM KingQueenTeam t JOIN KingQueenPlayer p ON p.KingQueenTeamId=t.Id)
        SELECT (SELECT s.team,s.player,s.position FOR JSON PATH,WITHOUT_ARRAY_WRAPPER)
        FROM seats s WHERE s.player IN (1,6268)""")
    position_by_team = {(s["team"],s["player"]):s["position"] for s in positions}

    def rating(player, date, inclusive=False):
        return next((pt["rating"] for pt in reversed(histories[player])
                     if pt["date"] < date or (inclusive and pt["date"] == date)), 1500)

    samples = []
    errors = collections.defaultdict(list)
    season_errors = collections.defaultdict(list)
    for game in games:
        date = game["date"]
        sides = [game["a"], game["b"]]
        scores = [game["scoreA"], game["scoreB"]]
        sides_wsr = [[rating(p, date) for p in side] for side in sides]
        actual = game["prediction"]["actual"]
        expected = game["prediction"]["expected"]
        difference = statistics.mean(sides_wsr[0]) - statistics.mean(sides_wsr[1])
        assert abs(expected - 1 / (1 + 10 ** (-difference / 400))) < 1e-9
        carry_difference = 0.8 * difference + 0.2 * (max(sides_wsr[0]) - max(sides_wsr[1]))
        carry = 1 / (1 + 10 ** (-carry_difference / 400))
        errors[date].append(((actual - expected) ** 2, (actual - carry) ** 2, (actual - .5) ** 2))
        season_errors[game["event"]["name"]].append(errors[date][-1])
        for i, side in enumerate(sides):
            for p in set(side) & {1, 6268}:
                mates = [m for m in side if m != p]
                opp = sides[1-i]
                def named(group):
                    return ", ".join(f"{names[m]} ({rating(m,date):.1f})" for m in group)
                samples.append(dict(player=names[p], season=game["event"]["name"], date=date,
                                    game=game["id"], teammates=named(mates), opponents=named(opp),
                                    savedSeat=position_by_team[int(game["id"].split("/")[3+i]),p],
                                    teammateWSR=statistics.mean(rating(m,date) for m in mates),
                                    opponentWSR=statistics.mean(rating(m,date) for m in opp),
                                    pointsFor=scores[i], pointsAgainst=scores[1-i],
                                    margin=scores[i]-scores[1-i], expected=expected if i==0 else 1-expected,
                                    actual=actual if i==0 else 1-actual, preWSR=rating(p,date),
                                    closingWSR=rating(p,date,True)))
    with open(path, "w", newline="", encoding="utf-8-sig") as file:
        writer = csv.DictWriter(file, fieldnames=samples[0])
        writer.writeheader()
        writer.writerows(samples)
    print("Publication",run,"rated King Queen games",len(games),"dates",len(errors))
    for season, player in sorted({(s["season"],s["player"]) for s in samples}):
        subset = [s for s in samples if s["season"]==season and s["player"]==player]
        by_date = {s["date"]:s for s in subset}
        print(season,player,len(subset),len(by_date),
              *(f"{statistics.mean(s[key] for s in subset):.3f}" for key in
                ["teammateWSR","opponentWSR","actual","expected","margin"]),
              f"{sum(s['closingWSR']-s['preWSR'] for s in by_date.values()):.2f}",
              "first seats",sum(s["savedSeat"]==1 for s in subset))
    all_errors = [v for night in errors.values() for v in night]
    print("Brier WSR, 20% strongest teammate blend, neutral",*[round(statistics.mean(c),5) for c in zip(*all_errors)])
    rng = random.Random(20261206)
    clusters = [(len(n),sum(b-a for a,b,_ in n)) for n in errors.values()]
    draws = []
    for _ in range(2000):
        sample = rng.choices(clusters,k=len(clusters))
        draws.append(sum(s for _,s in sample)/sum(n for n,_ in sample))
    print("Paired date bootstrap 95% interval for blend minus WSR",*[round(sorted(draws)[i],5) for i in [49,1949]])
    for season, losses in sorted(season_errors.items()):
        print(season,"Brier",*[round(statistics.mean(c),5) for c in zip(*losses)])
    for season in sorted(season_errors):
        by_player = {name:[s for s in samples if s["season"] == season and s["player"] == name]
                     for name in [names[1],names[6268]]}
        shared = set.intersection(*({r["date"] for r in subset} for subset in by_player.values()))
        if shared:
            print(season,"shared dates",len(shared),"mean teammate WSR (Chris, Thomas)",
                  *[round(statistics.mean(r["teammateWSR"] for r in subset if r["date"] in shared),1)
                    for subset in by_player.values()])


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("local_ledger")
    parser.add_argument("--run", type=int, help="Replay an existing published calculation")
    args = parser.parse_args()
    main(args.local_ledger, args.run)
