"""Independent dense-matrix replay. WSR units are converted to natural logistic units."""

from collections import Counter, defaultdict
from datetime import date
import numpy as np
from scipy.linalg import cho_factor, cho_solve
from scipy.special import expit
from scipy.optimize import minimize

SCALE = 400 / np.log(10)
PRIOR = (250 / SCALE) ** 2


def inverse(a):
    return cho_solve(cho_factor(a), np.eye(len(a)))


def career(x, y, w):
    n = x.shape[1]

    def objective(b):
        z = x @ b
        return (
            w @ (np.logaddexp(0, z) - y * z) + b @ b / (2 * PRIOR),
            x.T @ (w * (expit(z) - y)) + b / PRIOR,
        )

    result = minimize(
        objective, np.zeros(n), jac=True, method="BFGS", options={"gtol": 1e-9}
    )
    if np.max(np.abs(result.jac)) > 2e-6:
        raise ValueError(result.message)
    p = expit(x @ result.x)
    cov = inverse(np.eye(n) / PRIOR + (x.T * (w * p * (1 - p))) @ x)
    return result.x, cov


class Replay:
    def __init__(
        self, games, cutoff, validation=False, *, margin=0.25, night=0.12, drift=110
    ):
        self.games = sorted(games, key=lambda g: (g["date"], g["id"]))
        self.ids = sorted({i for g in games for i in g["a"] + g["b"]})
        self.index = {v: i for i, v in enumerate(self.ids)}
        n = len(self.ids)
        m = len(games)
        x = np.zeros((m, n))
        w = np.zeros(m)
        y = np.zeros(m)
        nights = defaultdict(Counter)
        for g in games:
            nights[g["date"], g["session"]].update(g["a"] + g["b"])
        for k, g in enumerate(self.games):
            for sign, side in [(1, g["a"]), (-1, g["b"])]:
                for i in side:
                    x[k, self.index[i]] = sign / len(side)
            a, b = g["scoreA"], g["scoreB"]
            y[k] = 0.5 + 0.5 * np.sign(a - b)
            repeats = np.mean(
                [nights[g["date"], g["session"]][i] for i in g["a"] + g["b"]]
            )
            w[k] = (1 + margin * abs(a - b) / max(1, g["target"] or 0, a, b)) / (
                1 + night * (repeats - 1)
            )
        self.x, self.y, self.w = x, y, w
        self.days = np.array([g["date"] for g in self.games])
        mean = np.zeros(n)
        cov = np.eye(n) * PRIOR
        played = np.zeros(n, dtype=bool)
        elo = np.zeros(n)
        counts = np.zeros(n)
        self.states = {}
        self.impact = np.zeros_like(x)
        self.pre = np.zeros_like(x)
        self.pred = np.zeros(m)
        self.cpred = np.zeros(m)
        self.elo = np.zeros(m)
        self.experience = np.zeros(m)
        self.opposition = np.zeros(m)
        dates = sorted(set(self.days))
        previous = date.fromisoformat(dates[0])
        for day in dates:
            t = date.fromisoformat(day)
            ix = np.flatnonzero(self.days == day)
            cov[np.diag_indices(n)] += (
                played * (t - previous).days / 365.25 * (drift / SCALE) ** 2
            )
            z = x[ix]
            p = expit(z @ mean)
            self.pred[ix] = p
            self.pre[ix] = mean * SCALE + 1500
            self.elo[ix] = expit(z @ elo)
            if validation:
                # Refit from past dates only. First-date projections are the common prior.
                old = slice(0, ix[0])
                beta = career(x[old], y[old], w[old])[0] if ix[0] else np.zeros(n)
                self.cpred[ix] = expit(z @ beta)
                for k in ix:
                    self.experience[k] = counts[x[k] != 0].min()
                    self.opposition[k] = np.mean(self.pre[k, x[k] < 0])
            # Independently solve posterior information system rather than rank-one covariance recursion.
            cov = inverse(inverse(cov) + (z.T * (w[ix] * p * (1 - p))) @ z)
            self.impact[ix] = ((z @ cov) * (w[ix] * (y[ix] - p))[:, None]) * SCALE
            mean += self.impact[ix].sum(axis=0) / SCALE
            # Basic team Elo, K=24 WSR units per participant, one pre-date snapshot.
            elo += 24 / SCALE * (np.sign(z).T @ (y[ix] - self.elo[ix]))
            counts += (z != 0).sum(axis=0)
            played |= (z != 0).any(axis=0)
            self.states[day] = (
                1500 + SCALE * mean.copy(),
                np.sqrt(cov.diagonal()) * SCALE,
            )
            previous = t
        cov[np.diag_indices(n)] += (
            played
            * (date.fromisoformat(cutoff) - previous).days
            / 365.25
            * (drift / SCALE) ** 2
        )
        self.current = 1500 + SCALE * mean
        self.sd = np.sqrt(cov.diagonal()) * SCALE
        beta, h = career(x, y, w)
        self.career = 1500 + SCALE * beta
        self.csd = np.sqrt(h.diagonal()) * SCALE
        self.current_covariance = cov * SCALE**2
        self.career_covariance = h * SCALE**2
        self.cimpact = x * (SCALE * PRIOR * w * (y - expit(x @ beta)))[:, None]
        assert np.max(abs(self.cimpact.sum(axis=0) - (self.career - 1500))) < 0.001
