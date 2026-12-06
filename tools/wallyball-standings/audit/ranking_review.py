"""Replay two --audit-input exports and write the three-player evidence tables to stdout."""

import os

os.environ["OPENBLAS_NUM_THREADS"] = "1"
import json
import sys
from pathlib import Path
import numpy as np
from scipy.stats import spearmanr
from model import Replay


def eligible(snapshot):
    return [game for game in snapshot["games"] if game["eligible"]]


def evidence_signature(game):
    return tuple(
        game[key] for key in ("date", "session", "a", "b", "scoreA", "scoreB", "target")
    )


def appearances(replay, player):
    i = replay.index[player]
    results = []
    for k in np.flatnonzero(replay.x[:, i]):
        game = replay.games[k]
        home = player in game["a"]
        side, opposing = (game["a"], game["b"]) if home else (game["b"], game["a"])
        results.append(
            (
                replay.y[k] if home else 1 - replay.y[k],
                replay.pred[k] if home else 1 - replay.pred[k],
                np.mean([replay.pre[k, replay.index[j]] for j in opposing]),
                (
                    np.mean(
                        [replay.pre[k, replay.index[j]] for j in side if j != player]
                    )
                    if len(side) > 1
                    else np.nan
                ),
                (game["scoreA"] - game["scoreB"]) * (1 if home else -1),
            )
        )
    return np.array(results)


def raw(fit, player):
    return np.array([fit.current[fit.index[player]], fit.career[fit.index[player]]])


def review(original, corrected):
    assert (
        original["parameters"] == corrected["parameters"]
        and original["cutoff"] == corrected["cutoff"]
    )
    base, full = map(eligible, (original, corrected))
    by_id = {g["id"]: g for g in full}
    assert len(by_id) == len(full)
    assert all(
        evidence_signature(g) == evidence_signature(by_id[g["id"]]) for g in base
    )
    ids = {g["id"] for g in base}
    added = [g for g in full if g["id"] not in ids]
    replay = lambda games: Replay(games, corrected["cutoff"])
    old, new = map(replay, (base, full))
    standings = {
        p["standing"]["id"]: p["standing"]
        for p in corrected["published"]
        if p["standing"]["model"] == "Current"
    }
    focus = [4166, 4199, 4171]
    print(
        "| Player | G | Wins | Expected wins | Opp WSR | Mate WSR | Margin | Added W–L | Current (SD) | Career (SD) |"
    )
    print("|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|")
    for player in focus:
        a = appearances(new, player)
        old_wins = int(appearances(old, player)[:, 0].sum())
        added_wins = int(a[:, 0].sum()) - old_wins
        n = len(a) - sum(player in g["a"] + g["b"] for g in base)
        i = new.index[player]
        print(
            f"| {standings[player]['name']} | {len(a)} | {int(a[:,0].sum())} | {sum(a[:,1]):.2f} | {a[:,2].mean():.2f} | {a[:,3].mean():.2f} | {a[:,4].mean():+.2f} | {added_wins}–{n-added_wins} | {new.current[i]:.2f} ({new.sd[i]:.2f}) | {new.career[i]:.2f} ({new.csd[i]:.2f}) |"
        )
    print(
        "\n| Player | Model | Before | After | Own recovered games | Other recovered games |"
    )
    print("|---|---|---:|---:|---:|---:|")
    for player in focus:
        own = [g for g in added if player in g["a"] + g["b"]]
        others = [g for g in added if player not in g["a"] + g["b"]]
        a, b = raw(old, player), raw(new, player)
        own_first = raw(replay(base + own), player)
        others_first = raw(replay(base + others), player)
        contribution = ((own_first - a) + (b - others_first)) / 2
        for j, model in enumerate(("Current", "Career")):
            print(
                f"| {standings[player]['name']} | {model} | {a[j]:.2f} | {b[j]:.2f} | {contribution[j]:+.2f} | {(b-a-contribution)[j]:+.2f} |"
            )
    print("\n| Model | Pearson | Spearman | Adjusted WSR per doubling |")
    print("|---|---:|---:|---:|")
    data = [np.nanmean(appearances(new, p), axis=0) for p in new.ids]
    games = np.array([standings[p]["games"] for p in new.ids])
    controls = np.column_stack(
        (np.ones(len(games)), np.log2(games), np.array(data)[:, [0, 2, 3, 4]])
    )
    for model, y in [("Current", new.current), ("Career", new.career)]:
        slope = np.linalg.lstsq(controls, y, rcond=None)[0][1]
        print(
            f"| {model} | {np.corrcoef(games,y)[0,1]:.3f} | {spearmanr(games,y).statistic:.3f} | {slope:+.2f} |"
        )
    for p in corrected["published"]:
        standing = p["standing"]
        i = new.index[standing["id"]]
        values = new.current if standing["model"] == "Current" else new.career
        assert abs(values[i] - standing["rating"]) < 0.001
    cov = new.career_covariance
    d, k = (new.index[id] for id in [4199, 4166])
    print(
        f"\nCareer SD of Dan minus Dave: {np.sqrt(cov[d,d]+cov[k,k]-2*cov[d,k]):.2f} WSR."
    )


if __name__ == "__main__":
    review(*(json.loads(Path(arg).read_text(encoding="utf8")) for arg in sys.argv[1:]))
