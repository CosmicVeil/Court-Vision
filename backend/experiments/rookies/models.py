"""The rookie models: one for before the season, one that updates after a rookie's first NBA games.

Each function takes past rookies and new rookies (rows of `load_dataset`) and returns one prediction
per new rookie per stat. Settings and ideas were chosen on the 2013-2020 classes only.
"""

import numpy as np
from xgboost import XGBRegressor

from app.ml.nba_ai_system import TARGET_SPECS
from experiments.rookies.dataset import PRESEASON_FEATURES, TARGETS

SEEDS = (1, 2)
MINUTES = TARGETS.index("mpg")
IS_RATE = np.array([spec["kind"] == "rate" for spec in TARGET_SPECS])
IS_PERCENTAGE = np.array([spec["kind"] == "percentage" for spec in TARGET_SPECS])
EARLY_STATS = ("min", "ppg", "apg", "rpg", "spg", "bpg", "tov", "pf", "fga", "fg3a", "fta", "last3_min", "starts")
EARLY_AVERAGES = {"mpg": "min"}  # other counting stats have the same name in both places
EARLY_SHOOTING = {"fg_pct": ("fgm", "fga", 50, 0.45), "fg3_pct": ("fg3m", "fg3a", 60, 0.34), "ft_pct": ("ftm", "fta", 30, 0.71)}
MIN_REST_GAMES = 10


def _booster(seed):
    # Shallower and more regularised than the main model: under 2,000 training rows instead of about 9,000.
    return XGBRegressor(
        n_estimators=400, max_depth=2, learning_rate=0.03, subsample=0.7, colsample_bytree=0.5,
        min_child_weight=10, reg_lambda=5, objective="reg:absoluteerror", random_state=seed, n_jobs=1,
    )


def _fit_predict(X, y, X_new, seed, weight=None):
    return _booster(seed).fit(X, y, sample_weight=weight).predict(X_new)


def clamp(predictions):
    """Keep predictions inside each stat's possible range, as the main model does."""
    predictions = np.array(predictions, dtype=float)
    for index, spec in enumerate(TARGET_SPECS):
        predictions[:, index] = np.clip(predictions[:, index], spec["minimum"], spec["maximum"])
    return predictions


def average_rookie(past, new):
    """The floor every model must beat: guess the typical past rookie for everyone."""
    return np.tile(np.median(past[list(TARGETS)], axis=0), (len(new), 1))


def _rates_times_minutes(X, Y, X_new, minutes, games, seed):
    """Counting stats as (predicted per-minute rate) x (predicted minutes).

    Rates are steadier than totals, so weighting them by playing time keeps a hot 3-minute
    cameo from teaching the model anything.
    """
    out = np.zeros((len(X_new), len(TARGETS)))
    out[:, MINUTES] = minutes
    for index in np.flatnonzero(IS_RATE):
        rate = Y[:, index] / np.maximum(Y[:, MINUTES], 1)
        out[:, index] = minutes * _fit_predict(X, rate, X_new, seed, weight=Y[:, MINUTES] * games)
    return out


def preseason(past, new, features=PRESEASON_FEATURES, seeds=SEEDS):
    """Full-season averages from what is known before the season."""
    X, X_new = past[list(features)].to_numpy(float), new[list(features)].to_numpy(float)
    Y = past[list(TARGETS)].to_numpy(float)
    runs = []
    for seed in seeds:
        minutes = _fit_predict(X, Y[:, MINUTES], X_new, seed)
        out = _rates_times_minutes(X, Y, X_new, minutes, past["nba_games"].to_numpy(float), seed)
        for index in np.flatnonzero(IS_PERCENTAGE):
            out[:, index] = _fit_predict(X, Y[:, index], X_new, seed)
        runs.append(clamp(out))
    return np.mean(runs, axis=0)


def rest_of_season(rookies, count):
    """Rows with enough games after the first `count`, with those later games as the targets."""
    rows = rookies[rookies[f"r{count}_games"] >= MIN_REST_GAMES].copy()
    for name in TARGETS:
        rows[name] = rows[f"r{count}_{name}"]
    return rows


def first_games_average(rows, count):
    """What the rookie has averaged so far: the simplest possible update."""
    out = np.zeros((len(rows), len(TARGETS)))
    for index, name in enumerate(TARGETS):
        if name in EARLY_SHOOTING:
            made, attempted = (rows[f"e{count}_{column}"] for column in EARLY_SHOOTING[name][:2])
            out[:, index] = (made / attempted.where(attempted > 0)).fillna(0)
        else:
            out[:, index] = rows[f"e{count}_{EARLY_AVERAGES.get(name, name)}"]
    return out


def _early_inputs(rows, count):
    columns = [rows[f"e{count}_{name}"] for name in EARLY_STATS]
    for made, attempted, prior, average in EARLY_SHOOTING.values():
        columns.append((rows[f"e{count}_{made}"] * count + prior * average)
                       / (rows[f"e{count}_{attempted}"] * count + prior))
    return np.column_stack([rows[list(PRESEASON_FEATURES)].to_numpy(float), *columns])


def after_games(past, new, count, seeds=SEEDS):
    """Rest-of-season averages, given the first `count` games. Both inputs come from `rest_of_season`.

    Averages three views whose mistakes differ: predict the level, predict the change from the
    first games, and predict per-minute rates times minutes.
    """
    X, X_new = _early_inputs(past, count), _early_inputs(new, count)
    Y = past[list(TARGETS)].to_numpy(float)
    so_far, so_far_new = first_games_average(past, count), first_games_average(new, count)
    so_far[:, IS_PERCENTAGE] = so_far_new[:, IS_PERCENTAGE] = 0  # a few games say too little about shooting
    runs = []
    for seed in seeds:
        level = np.column_stack([_fit_predict(X, y, X_new, seed) for y in Y.T])
        change = so_far_new + np.column_stack([_fit_predict(X, y, X_new, seed) for y in (Y - so_far).T])
        minutes = np.clip(change[:, MINUTES], 1, 48)
        rates = _rates_times_minutes(X, Y, X_new, minutes, past[f"r{count}_games"].to_numpy(float), seed)
        rates[:, IS_PERCENTAGE] = level[:, IS_PERCENTAGE]
        runs += [clamp(level), clamp(change), clamp(rates)]
    return np.mean(runs, axis=0)
