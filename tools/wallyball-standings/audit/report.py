"""Usage: python report.py before.json after.json output_directory (numpy and scipy)."""

import os

os.environ["OPENBLAS_NUM_THREADS"] = "1"
os.environ["OMP_NUM_THREADS"] = "1"
import sys, json
from pathlib import Path
from collections import Counter, defaultdict
from datetime import date
from itertools import combinations
import numpy as np
from scipy.stats import rankdata
from model import Replay, SCALE, career

OUT = Path(sys.argv[3])
OUT.mkdir(parents=True, exist_ok=True)
FOCUS = [4199, 4171]


def fmt(v):
    if v is None or isinstance(v, (float, np.floating)) and not np.isfinite(v):
        return "—"
    if isinstance(v, (float, np.floating)):
        return f"{v:.3f}"
    return str(v).replace("|", "/")


class Doc:
    def __init__(self, title):
        self.lines = ["# " + title, ""]

    def p(self, s):
        self.lines.extend([s, ""])

    def table(self, title, cols, rows):
        self.lines.extend(
            [
                "## " + title,
                "",
                "| " + " | ".join(cols) + " |",
                "|" + "---|" * len(cols),
            ]
        )
        for r in rows:
            self.lines.append("| " + " | ".join(map(fmt, r)) + " |")
        self.lines.append("")

    def save(self, name):
        (OUT / name).write_text("\n".join(self.lines).rstrip() + "\n", encoding="utf-8")


def corr(x, y):
    if len(x) < 3 or np.ptp(x) == 0 or np.ptp(y) == 0:
        return (None, None)
    return np.corrcoef(x, y)[0, 1], np.corrcoef(rankdata(x), rankdata(y))[0, 1]


def analyze(d, label):
    r = Replay([g for g in d["games"] if g["eligible"]], d["cutoff"], True)
    s = {
        (p["standing"]["id"], p["standing"]["model"]): p["standing"]
        for p in d["published"]
    }
    names = {int(i): n for i, n in d["players"].items()}
    dates = sorted(set(r.days))
    publication = {g["id"]: g for g in d["publishedGames"]}
    assert set(publication) == {g["id"] for g in r.games}
    err = max(
        abs(r.pred[k] - publication[g["id"]]["prediction"]["expected"])
        for k, g in enumerate(r.games)
    )
    assert err < 1e-7
    current_states = {**r.states, d["cutoff"]: (r.current, r.sd)}
    career_states = {}
    for year in sorted({day[:4] for day in dates}):
        last = max(day for day in dates if day.startswith(year))
        mask = r.days <= last
        mean, variance = career(r.x[mask], r.y[mask], r.w[mask])
        career_states[last] = (
            1500 + SCALE * mean,
            SCALE * np.sqrt(variance.diagonal()),
        )
    for entry in d["published"]:
        p = entry["standing"]
        i = r.index[p["id"]]
        current = p["model"] == "Current"
        assert abs((r.current if current else r.career)[i] - p["rating"]) < 0.001
        assert abs((r.sd if current else r.csd)[i] - p["deviation"]) < 0.001
        states = current_states if current else career_states
        for h in entry["history"]:
            mean, deviation = states[h["date"]]
            assert abs(mean[i] - h["rating"]) < 0.001
            assert abs(deviation[i] - h["deviation"]) < 0.001
    doc = Doc(label + " · volume, rankings and source audit")
    doc.p(
        f"Run {d['run']}, {d['algorithm']}, cutoff {d['cutoff']}, {len(r.games)} eligible games, {len(r.ids)} rated players. Independent matrix solves and static likelihood optimization reproduce every published raw estimate and SD within 0.001 WSR. Maximum saved pregame probability difference {err:.2e}."
    )
    logs = defaultdict(list)
    for k, g in enumerate(r.games):
        for a, b, sign in [(g["a"], g["b"], 1), (g["b"], g["a"], -1)]:
            for id in a:
                same = [j for j in a if j != id]
                i = r.index[id]
                mean = lambda team: (
                    np.mean([r.pre[k, r.index[j]] for j in team]) if team else np.nan
                )
                logs[id].append(
                    dict(
                        k=k,
                        day=g["date"],
                        event=g["event"]["name"],
                        form=g["event"]["format"],
                        source=g["id"],
                        team=tuple(same),
                        opp=tuple(b),
                        teammate=mean(same),
                        opponent=mean(b),
                        p=r.pred[k] if sign == 1 else 1 - r.pred[k],
                        actual=r.y[k] if sign == 1 else 1 - r.y[k],
                        score=f"{g['scoreA'] if sign==1 else g['scoreB']}–{g['scoreB'] if sign==1 else g['scoreA']}",
                        weight=r.w[k],
                        delta=r.impact[k, i],
                        career=r.cimpact[k, i],
                    )
                )

    def avg(rows, key):
        return np.nanmean([x[key] for x in rows])

    def metrics(id, model):
        p = s[id, model]
        l = logs[id]
        return dict(
            raw=p["rating"],
            conservative=p["rankingValue"],
            rank=p["rank"],
            sd=p["deviation"],
            gain=p["rating"] - 1500,
            win=p["winPercent"],
            opponent=avg(l, "opponent"),
            teammate=avg(l, "teammate"),
            margin=p["margin"],
        )

    correlations = []
    bands = []
    reg = []
    leaders = []
    periods = []
    examples = []
    for model in ["Current", "Career"]:
        people = [s[id, model] for id in r.ids]
        for group in ["All", "Established", "Provisional"]:
            values = [p for p in people if group == "All" or p["reliability"] == group]
            met = {p["id"]: metrics(p["id"], model) for p in values}
            for key in next(iter(met.values())) if met else []:
                good = [
                    p
                    for p in values
                    if met[p["id"]][key] is not None and np.isfinite(met[p["id"]][key])
                ]
                correlations.append(
                    (
                        model,
                        group,
                        key,
                        len(good),
                        *corr(
                            [p["games"] for p in good],
                            [met[p["id"]][key] for p in good],
                        ),
                    )
                )
            for lo, hi in [
                (1, 9),
                (10, 24),
                (25, 49),
                (50, 99),
                (100, 199),
                (200, 100000),
            ]:
                v = [p["rating"] for p in values if lo <= p["games"] <= hi]
                bands.append(
                    (
                        model,
                        group,
                        f"{lo}–{hi}" if hi < 100000 else "200+",
                        len(v),
                        *(
                            list(
                                np.r_[
                                    np.mean(v), np.percentile(v, [0, 25, 50, 75, 100])
                                ]
                            )
                            if v
                            else [None] * 6
                        ),
                    )
                )
            if len(values) > 8:
                x = np.array(
                    [
                        [
                            1,
                            np.log2(p["games"]),
                            p["winPercent"] / 100,
                            p["margin"],
                            met[p["id"]]["opponent"] / 100,
                            met[p["id"]]["teammate"] / 100,
                            np.mean(
                                [t["form"] == "Tournaments" for t in logs[p["id"]]]
                            ),
                        ]
                        for p in values
                    ]
                )
                yy = np.array([p["rating"] for p in values])
                valid = np.all(np.isfinite(x), axis=1)
                x = x[valid]
                yy = yy[valid]
                beta = np.linalg.lstsq(x, yy, rcond=None)[0]
                res = yy - x @ beta
                xr = (
                    x[:, 1]
                    - np.delete(x, 1, axis=1)
                    @ np.linalg.lstsq(np.delete(x, 1, axis=1), x[:, 1], rcond=None)[0]
                )
                reg.append(
                    (
                        model,
                        group,
                        len(yy),
                        beta[1],
                        np.corrcoef(
                            xr,
                            yy
                            - (
                                np.delete(x, 1, axis=1)
                                @ np.linalg.lstsq(
                                    np.delete(x, 1, axis=1), yy, rcond=None
                                )[0]
                            ),
                        )[0, 1],
                        np.sqrt(np.mean(res**2)),
                    )
                )
        top = sorted(
            [p for p in people if p["rank"]], key=lambda p: (p["pool"], p["rank"])
        )[:20]
        for p in top:
            i = r.index[p["id"]]
            l = logs[p["id"]]
            last = l[-1]["day"]
            start = l[-min(5, len(l))]["day"]
            delta = r.impact if model == "Current" else r.cimpact
            recent = delta[(r.days >= start) & (r.days <= last), i].sum()
            leaders.append(
                (
                    model,
                    p["rank"],
                    p["name"],
                    p["id"],
                    p["rating"],
                    p["rankingValue"],
                    p["deviation"],
                    p["games"],
                    f"{p['wins']}–{p['losses']}",
                    p["winPercent"],
                    p["margin"],
                    avg(l, "opponent"),
                    avg(l, "teammate"),
                    avg(l, "p"),
                    p["opponents"],
                    p["teammates"],
                    p["days"],
                    ", ".join(sorted({t["form"] for t in l})),
                    recent,
                )
            )
            for yr in sorted({day[:4] for day in dates}):
                periods.append(
                    (
                        model,
                        p["name"],
                        yr,
                        delta[[day.startswith(yr) for day in r.days], i].sum(),
                    )
                )
        pairs = list(combinations(top, 2))
        for kind, options, score in [
            (
                "Similar win %",
                [v for v in pairs if abs(v[0]["winPercent"] - v[1]["winPercent"]) < 3],
                lambda v: abs(v[0]["rating"] - v[1]["rating"]),
            ),
            (
                "Similar WSR",
                [v for v in pairs if abs(v[0]["rating"] - v[1]["rating"]) < 20],
                lambda v: abs(v[0]["games"] - v[1]["games"]),
            ),
        ]:
            if options:
                for p in max(options, key=score):
                    examples.append(
                        (
                            model,
                            kind,
                            p["name"],
                            p["games"],
                            p["winPercent"],
                            p["rating"],
                            p["deviation"],
                            p["rank"],
                            avg(logs[p["id"]], "p"),
                            avg(logs[p["id"]], "opponent"),
                            avg(logs[p["id"]], "teammate"),
                        )
                    )
    doc.table(
        "Games played correlations",
        ["Model", "Group", "Variable", "N", "Pearson", "Spearman"],
        correlations,
    )
    doc.p(
        "Rank 1 is best. Only officially ranked players enter the rank correlation. Net gain is raw WSR minus the same 1500 prior for everyone. Opposition and teammate ratings use the common pre-date Current estimates with the player excluded from their teammate average."
    )
    doc.table(
        "Raw skill distributions",
        ["Model", "Group", "Games", "N", "Mean", "Min", "Q1", "Median", "Q3", "Max"],
        bands,
    )
    doc.table(
        "Descriptive cross-sectional adjustment",
        [
            "Model",
            "Group",
            "Players",
            "WSR per doubling of games",
            "Partial r",
            "Residual RMS",
        ],
        reg,
    )
    doc.p(
        "OLS controls for win fraction, average margin, mean pre-date teammate and opponent strengths and tournament share. These are summaries of shared games; selection into tournaments, latent skill, eligibility and missing coverage confound comparisons. Coefficients are descriptive rather than causal."
    )
    doc.table(
        "First 20 official positions",
        [
            "Model",
            "Rank",
            "Player",
            "ID",
            "Raw",
            "Rank score",
            "SD",
            "Games",
            "W–L",
            "Win %",
            "Margin",
            "Opp WSR",
            "Mate WSR",
            "Pregame P",
            "Opponents",
            "Teammates",
            "Dates",
            "Formats",
            "Recent evidence",
        ],
        leaders,
    )
    doc.p(
        "Recent evidence uses the complete dates spanning the last five appearances. Current values include indirect updates. Career values decompose the final score equation and are not chronological changes."
    )
    doc.table(
        "Historical period evidence for those positions",
        ["Model", "Player", "Year", "WSR units"],
        periods,
    )
    doc.table(
        "Matched descriptive examples from the leaders",
        [
            "Model",
            "Match",
            "Player",
            "G",
            "Win %",
            "Raw",
            "SD",
            "Rank",
            "Expected",
            "Opp WSR",
            "Mate WSR",
        ],
        examples,
    )
    quality = defaultdict(Counter)
    missing = Counter()
    slots = Counter()
    for g in d["games"]:
        f = g["event"]["format"]
        quality[f]["eligible" if g["eligible"] else "excluded"] += 1
        if not g["eligible"]:
            for reason in g["issues"]:
                quality[f][reason] += 1
        for i in set(g["a"] + g["b"]):
            if i > 0:
                slots[i] += 1
                if not g["eligible"]:
                    missing[i] += 1
    for issue in d["issues"]:
        quality[issue["event"]["format"]]["source rows: " + issue["reason"]] += 1
    doc.table(
        "Coverage (multiple reasons can apply)",
        ["Format", "Measure", "Count"],
        [(f, key, n) for f, c in sorted(quality.items()) for key, n in c.most_common()],
    )
    doc.table(
        "Largest identifiable exposure to excluded game slots",
        ["Player", "Excluded slots", "All identifiable slots", "Excluded fraction"],
        [
            (names.get(i, i), n, slots[i], n / slots[i])
            for i, n in missing.most_common(15)
        ],
    )
    doc.save(label + "-standings.md")
    focus = Doc(label + " · Dan Knapchuck and Matthew Fodera")
    summary = []
    byday = []
    ledger = []
    events = []
    for id in FOCUS:
        l = logs[id]
        i = r.index[id]
        n = len(l)
        person = names[id]
        mates = Counter(x["team"] for x in l)
        opps = Counter(x["opp"] for x in l)
        for model in ["Current", "Career"]:
            p = s[id, model]
            ins = [t["delta" if model == "Current" else "career"] for t in l]
            summary.append(
                (
                    person,
                    model,
                    n,
                    p["wins"],
                    p["losses"],
                    p["winPercent"],
                    p["margin"],
                    p["rating"],
                    p["deviation"],
                    p["rankingValue"],
                    p["rank"],
                    p["reliability"],
                    ", ".join(p["reasons"]) or "—",
                    avg(l, "opponent"),
                    avg(l, "teammate"),
                    avg(l, "p"),
                    sum(t["actual"] - t["p"] for t in l),
                    p["days"],
                    p["opponents"],
                    p["teammates"],
                    len(mates),
                    max(mates.values()),
                    len(opps),
                    max(opps.values()),
                    sum(ins),
                    np.mean(ins),
                    p["rating"] - 1500 - sum(ins),
                )
            )
        for day in dates:
            selected = [t for t in l if t["day"] == day]
            mask = r.days == day
            change = r.impact[mask, i].sum()
            if not selected and abs(change) < 0.0005:
                continue
            byday.append(
                (
                    person,
                    day,
                    ", ".join(sorted({t["event"] for t in selected})),
                    len(selected),
                    sum(t["actual"] for t in selected),
                    sum(t["p"] for t in selected),
                    sum(t["delta"] for t in selected),
                    change - sum(t["delta"] for t in selected),
                    change,
                    r.states[day][0][i],
                    r.states[day][1][i],
                    r.cimpact[mask, i].sum(),
                )
            )
        for e in sorted({t["event"] for t in l}):
            selected = [t for t in l if t["event"] == e]
            events.append(
                (
                    person,
                    e,
                    selected[0]["form"],
                    len(selected),
                    sum(t["actual"] for t in selected),
                    avg(selected, "p"),
                    avg(selected, "opponent"),
                    avg(selected, "teammate"),
                    sum(t["delta"] for t in selected),
                    sum(t["career"] for t in selected),
                )
            )
        for t in l:
            ledger.append(
                (
                    person,
                    t["day"],
                    t["event"],
                    t["source"],
                    ", ".join(names[j] for j in t["team"]),
                    ", ".join(names[j] for j in t["opp"]),
                    t["score"],
                    t["teammate"],
                    t["opponent"],
                    t["p"],
                    t["actual"] - t["p"],
                    t["weight"],
                    t["delta"],
                    t["career"],
                )
            )
    focus.table(
        "Complete record",
        [
            "Player",
            "Model",
            "Games",
            "W",
            "L",
            "Win %",
            "Margin",
            "Raw",
            "SD",
            "Rank score",
            "Rank",
            "Status",
            "Reason",
            "Opp WSR",
            "Mate WSR",
            "Expected fraction",
            "Wins above expectation",
            "Dates",
            "Opponents",
            "Teammates",
            "Distinct mate lineups",
            "Max appearances together",
            "Distinct opponent lineups",
            "Max vs lineup",
            "Direct evidence",
            "Per appearance",
            "Indirect evidence",
        ],
        summary,
    )
    focus.table(
        "Events",
        [
            "Player",
            "Event",
            "Format",
            "Games",
            "Wins",
            "Mean expected fraction",
            "Opp WSR",
            "Mate WSR",
            "Direct current change",
            "Career evidence",
        ],
        events,
    )
    focus.table(
        "Dated movement",
        [
            "Player",
            "Date",
            "Events played",
            "G",
            "W",
            "Expected wins",
            "Direct current",
            "Indirect current",
            "Net current",
            "End current",
            "End SD",
            "Career evidence",
        ],
        byday,
    )
    focus.table(
        "Every eligible appearance",
        [
            "Player",
            "Date",
            "Event",
            "Source game",
            "Teammates",
            "Opponents",
            "Score (player side first)",
            "Mate WSR",
            "Opp WSR",
            "Pregame P",
            "Outcome minus P",
            "Weight",
            "Current allocation",
            "Career evidence",
        ],
        ledger,
    )
    focus.p(
        "The Current allocation is the contribution of this game's common-prior gradient to its date's posterior update. It depends on all information from that date. Career evidence is the summand at the joint optimum; removing a game and refitting would change other summands."
    )
    focus.save(label + "-players.md")
    predict(r, label)
    return s, r


def predict(r, label):
    doc = Doc(label + " · forward validation")
    doc.p(
        "Expanding training window. Each complete date is held out from its own fit. Current forecasts use the prior evening's state, career is re-optimized before each held-out date, and basic team Elo uses K=24 with 1500 initialization and simultaneous daily updates. Unknown entrants start at 1500. Accuracy gives half credit to 50/50 calls."
    )
    n = len(r.games)
    groups = {"All": np.ones(n, bool)}
    for key, vals in [
        ("Format", [g["event"]["format"] for g in r.games]),
        ("Year", [d[:4] for d in r.days]),
        ("Event", [g["event"]["name"] for g in r.games]),
        ("Target", [g["target"] or "unknown" for g in r.games]),
        (
            "Min prior games",
            ["0" if x == 0 else "1–19" if x < 20 else "20+" for x in r.experience],
        ),
        (
            "Side B pregame WSR",
            [
                "<1450" if x < 1450 else "1450–1550" if x <= 1550 else ">1550"
                for x in r.opposition
            ],
        ),
    ]:
        for val in set(vals):
            groups[f"{key} {val}"] = np.array([v == val for v in vals])
    rows = []
    ci = []
    for name, p in [
        ("Current", r.pred),
        ("Career", r.cpred),
        ("Team Elo", r.elo),
        ("Neutral", np.full(n, 0.5)),
    ]:
        b = (p - r.y) ** 2
        ll = -r.y * np.log(p) - (1 - r.y) * np.log(1 - p)
        accu = np.where(
            np.isclose(p, 0.5), 0.5, ((p > 0.5) == (r.y > 0.5)).astype(float)
        )
        for k, mask in sorted(groups.items()):
            rows.append(
                (
                    name,
                    k,
                    mask.sum(),
                    accu[mask].mean(),
                    b[mask].mean(),
                    ll[mask].mean(),
                    p[mask].mean(),
                    r.y[mask].mean(),
                )
            )
        for lo, hi in [
            (0, 0.35),
            (0.35, 0.45),
            (0.45, 0.55),
            (0.55, 0.65),
            (0.65, 1.01),
        ]:
            mask = (p >= lo) & (p < hi)
            if mask.any():
                rows.append(
                    (
                        name,
                        f"P [{lo:.2f},{min(hi,1):.2f})",
                        mask.sum(),
                        accu[mask].mean(),
                        b[mask].mean(),
                        ll[mask].mean(),
                        p[mask].mean(),
                        r.y[mask].mean(),
                    )
                )
        rng = np.random.default_rng(281)
        dates = sorted(set(r.days))
        diff = b - (r.elo - r.y) ** 2
        sums = np.array([sum(diff[r.days == d]) for d in dates])
        nums = np.array([sum(r.days == d) for d in dates])
        samples = rng.integers(0, len(dates), (3000, len(dates)))
        boot = sums[samples].sum(axis=1) / nums[samples].sum(axis=1)
        ci.append((name, len(dates), diff.mean(), *np.percentile(boot, [2.5, 97.5])))
    doc.table(
        "Pre-date forecasts",
        [
            "Model",
            "Stratum",
            "Games",
            "Accuracy",
            "Brier",
            "Log loss",
            "Mean forecast",
            "Wins observed",
        ],
        rows,
    )
    doc.table(
        "Paired Brier difference vs basic Elo, bootstrap by whole date",
        ["Model", "Dates", "Difference", "2.5%", "97.5%"],
        ci,
    )
    doc.p(
        "All date blocks are reused in this descriptive uncertainty calculation. Seasonal dependence can make the interval optimistic. Held-out predictions use no same-day scores; forecast bins and thresholds were fixed in advance of measuring these tables."
    )
    doc.save(label + "-predictions.md")


def sensitivity(before, original, revised):
    doc = Doc("Source and rating sensitivity")
    rows = []
    for label, settings in [
        ("Published", {}),
        ("Ignoring margin", {"margin": 0}),
        ("Ignoring within-night correlation", {"night": 0}),
        ("No time diffusion", {"drift": 0}),
    ]:
        alternative = (
            Replay(revised.games, before["cutoff"], True, **settings)
            if settings
            else revised
        )
        for name, p in [("Current", alternative.pred), ("Career", alternative.cpred)]:
            y = revised.y
            rows.append(
                (
                    label,
                    name,
                    np.mean((p - y) ** 2),
                    -np.mean(y * np.log(p) + (1 - y) * np.log1p(-p)),
                )
            )
    doc.table(
        "Sensitivity of forward forecasts to model assumptions",
        ["Variant", "Model", "Brier", "Log loss"],
        rows,
    )
    doc.p(
        "One assumption changed at a time, with the same expanding-date validation games and no parameter fitting on held-out scores. Career has no time diffusion. Small differences on this single schedule cannot establish optimal parameter values."
    )
    old = {g["id"]: g for g in before["games"]}
    previously_eligible = {k for k, v in old.items() if v["eligible"]}
    added = [g for g in revised.games if g["id"] not in previously_eligible]
    reasons = Counter(
        (
            tuple(old[g["id"]]["issues"])
            if g["id"] in old
            else ("Newly recovered dated lineup",)
        )
        for g in added
    )
    doc.table(
        "Previously omitted games",
        ["Original reason(s)", "New eligible games"],
        [(", ".join(key), count) for key, count in reasons.items()],
    )
    assert {g["id"] for g in original.games} <= {g["id"] for g in revised.games}
    doc.p(
        "No originally eligible source ID disappeared. Each recovered game retains one stable source identifier."
    )
    orig = {g["id"]: k for k, g in enumerate(original.games)}
    take = [k for k, g in enumerate(revised.games) if g["id"] in orig]
    index = [orig[revised.games[k]["id"]] for k in take]
    rows = []
    for name, a, b in [
        ("Current", original.pred, revised.pred),
        ("Career", original.cpred, revised.cpred),
        ("Team Elo", original.elo, revised.elo),
    ]:
        y = original.y[index]
        rows.append(
            (
                name,
                len(index),
                np.mean((a[index] - y) ** 2),
                np.mean((b[take] - y) ** 2),
            )
        )
    doc.table(
        "Forward prediction on the identical original held-out games",
        ["Model", "Games", "Old Brier", "Revised Brier"],
        rows,
    )
    doc.p(
        "Revised forecasts can use newly verified games from earlier dates. Both versions exclude all results from the predicted date."
    )
    rows = []
    for version, r in [("Original", original), ("Revised", revised)]:
        for i in FOCUS:
            played = np.flatnonzero(r.x[:, r.index[i]])
            last = r.days[played[-1]]
            rows.append(
                (
                    version,
                    before["players"][str(i)],
                    last,
                    r.states[last][1][r.index[i]],
                    r.sd[r.index[i]],
                    r.csd[r.index[i]],
                )
            )
    doc.table(
        "Uncertainty at last play and publication",
        [
            "Source",
            "Player",
            "Last played",
            "Current SD at last play",
            "Current SD at cutoff",
            "Career SD",
        ],
        rows,
    )
    doc.p(
        "Later games can update correlated skills and offset some of the increase in Current uncertainty during inactivity."
    )
    rows = []
    for label, r in [("Original", original), ("Revised", revised)]:
        d, m = (r.index[i] for i in FOCUS)
        for model, means, sd, cov in [
            ("Current", r.current, r.sd, r.current_covariance),
            ("Career", r.career, r.csd, r.career_covariance),
        ]:
            gap = means[m] - means[d]
            advantage = sd[d] - sd[m]
            uncertainty = np.sqrt(cov[d, d] + cov[m, m] - 2 * cov[d, m])
            rows.append((label, model, gap, advantage, gap + advantage, uncertainty))
    doc.table(
        "Matthew minus Dan",
        [
            "Source",
            "Model",
            "Raw gap",
            "Lower-SD advantage in rank score",
            "Rank-score gap",
            "Model SD of raw difference",
        ],
        rows,
    )
    doc.p(
        "The uncertainty of their difference includes cross-player covariance. A difference smaller than one model SD offers little support for a definitive ordering. Only eligible players receive official positions."
    )
    rows = []
    for label, r in [("Original", original), ("Revised", revised)]:
        for match in ["Same team", "Opponents", "Separate games"]:
            selected = []
            for k, g in enumerate(r.games):
                if g["event"]["name"] != "Advanced 3s Tourney Jan 2025":
                    continue
                dan, matt = (np.sign(r.x[k, r.index[i]]) for i in FOCUS)
                if not dan and not matt:
                    continue
                group = (
                    "Separate games"
                    if not dan or not matt
                    else "Same team" if dan == matt else "Opponents"
                )
                if group == match:
                    selected.append(k)

            def record(i):
                seats = [k for k in selected if r.x[k, r.index[i]]]
                wins = sum(
                    int((r.y[k] > 0.5) == (r.x[k, r.index[i]] > 0)) for k in seats
                )
                return f"{wins}/{len(seats)}" if seats else "—"

            rows.append(
                (label, match, len(selected), record(FOCUS[0]), record(FOCUS[1]))
            )
    doc.table(
        "Shared January tournament",
        [
            "Source",
            "Relationship",
            "Unique games",
            "Dan wins/played",
            "Matthew wins/played",
        ],
        rows,
    )
    games = original.games
    dan = [g for g in games if 4199 in g["a"] + g["b"]]
    repeated = [
        dict(g, id=f"synthetic/{copy}/{g['id']}") for copy in range(2) for g in dan
    ]
    counter = Replay(games + repeated, before["cutoff"])
    rows = []
    for label, r in [("Original", original), ("Synthetic tripling", counter)]:
        i = r.index[4199]
        rows.append(
            (
                label,
                np.count_nonzero(r.x[:, i]),
                r.current[i],
                r.sd[i],
                r.career[i],
                r.csd[i],
            )
        )
    doc.table(
        "Counterfactual with Dan's exact original record",
        ["Schedule", "Games", "Raw Current", "SD", "Raw Career", "SD"],
        rows,
    )
    doc.p(
        "Only this in-memory experiment deliberately repeats Dan’s original 34 scorelines twice on their original dates, with the same teammates and opponents. It holds his win rate, average score, lineup mix and dates exactly constant. Repetition changes the evidence for everyone on those sides as well as the session discount. This tests sensitivity to an identical mix, not what would have happened if either person had actually played more."
    )
    rows = []
    for label, r in [("Original", original), ("Revised", revised)]:
        winner = []
        loser = []
        other = []
        for k in range(len(r.games)):
            w = np.sign(r.x[k]) * (2 * r.y[k] - 1)
            winner.append(r.impact[k, w > 0].sum())
            loser.append(r.impact[k, w < 0].sum())
            other.append(r.impact[k, w == 0].sum())
        rank = np.linalg.matrix_rank(r.x)
        rows.append(
            (
                label,
                len(r.ids),
                rank,
                len(r.ids) - rank,
                np.mean(winner),
                np.mean(loser),
                np.mean(other),
                r.current.mean(),
                r.career.mean(),
            )
        )
    doc.table(
        "Identifiability and population accounting",
        [
            "Source",
            "Rated IDs",
            "Lineup matrix rank",
            "Unmeasured directions",
            "Mean winning-side change/game",
            "Mean losing-side change/game",
            "Mean indirect change/game",
            "Mean Current",
            "Mean Career",
        ],
        rows,
    )
    doc.p(
        "One global location is always unidentified by opposing team averages. Other null directions are linear combinations of skills the recorded lineups cannot distinguish. A neutral prior supplies their scale; an individual player’s raw estimate is not directly observed."
    )
    prior_games = Counter()
    dates = defaultdict(set)
    opponents = defaultdict(set)
    movement = defaultdict(list)
    previous = None
    for day in sorted(set(revised.days)):
        games = np.flatnonzero(revised.days == day)
        for k in games:
            g = revised.games[k]
            for team, other, sign in [(g["a"], g["b"], 1), (g["b"], g["a"], -1)]:
                for player in team:
                    i = revised.index[player]
                    sd = (
                        250
                        if not prior_games[player]
                        else np.sqrt(
                            revised.states[previous][1][i] ** 2
                            + (
                                date.fromisoformat(day) - date.fromisoformat(previous)
                            ).days
                            * 110**2
                            / 365.25
                        )
                    )
                    established = (
                        prior_games[player] >= 20
                        and len(dates[player]) >= 3
                        and len(opponents[player]) >= 6
                        and sd <= 200
                    )
                    outcome = "Win" if sign * (revised.y[k] - 0.5) > 0 else "Loss"
                    group = "Established" if established else "Provisional or new"
                    movement[group, outcome].append(revised.impact[k, i])
        for k in games:
            g = revised.games[k]
            for team, other in [(g["a"], g["b"]), (g["b"], g["a"])]:
                for player in team:
                    prior_games[player] += 1
                    dates[player].add(day)
                    opponents[player].update(other)
        previous = day
    doc.table(
        "Current update by reliability before the result",
        [
            "Pregame status",
            "Outcome",
            "Player appearances",
            "Mean direct WSR change",
            "Median direct WSR change",
        ],
        [
            (group, outcome, len(values), np.mean(values), np.median(values))
            for (group, outcome), values in sorted(movement.items())
        ],
    )
    doc.save("sensitivity.md")


if __name__ == "__main__":
    before, after = [
        json.loads(Path(p).read_text(encoding="utf-8")) for p in sys.argv[1:3]
    ]
    old, original = analyze(before, "original")
    new, revised = analyze(after, "revised")
    sensitivity(before, original, revised)
    doc = Doc("Changes after evidence correction")
    rows = []
    for id in sorted(set(original.ids) | set(revised.ids)):
        o = old.get((id, "Current"), {})
        n = new.get((id, "Current"), {})
        oc = old.get((id, "Career"), {})
        nc = new.get((id, "Career"), {})
        rows.append(
            [
                (n or o)["name"],
                id,
                o.get("games"),
                n.get("games"),
                o.get("winPercent"),
                n.get("winPercent"),
                o.get("rating"),
                n.get("rating"),
                o.get("rank"),
                n.get("rank"),
                oc.get("rating"),
                nc.get("rating"),
                oc.get("rank"),
                nc.get("rank"),
            ]
        )
    doc.table(
        "All rated identities",
        [
            "Player",
            "ID",
            "Old G",
            "New G",
            "Old win %",
            "New win %",
            "Old current",
            "New current",
            "Old rank",
            "New rank",
            "Old career",
            "New career",
            "Old rank",
            "New rank",
        ],
        rows,
    )
    doc.save("changes.md")
