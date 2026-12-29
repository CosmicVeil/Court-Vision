"""Walk-forward test of the rookie models, next to the main model's error on returning players.

Every class is predicted by a model trained only on earlier classes. Run from backend/:
    .venv/bin/python -m experiments.rookies.evaluate --data-dir <folder with the CSV files>
"""

import argparse
import pickle
from functools import partial
from pathlib import Path

import numpy as np
import pandas as pd
from joblib import Parallel, delayed
from sklearn.metrics import r2_score
from sklearn.preprocessing import StandardScaler

from app.ml.nba_ai_system import TARGET_SPECS, NBAAISystem, _build_xgboost_model, target_baseline
from experiments.rookies.dataset import DATA_PATH, FEATURES, PRESEASON_FEATURES, TARGETS, load_dataset
from experiments.rookies.euroleague import FILE_NAME, add_euroleague
from experiments.rookies.models import (
    after_games, average_rookie, clamp, first_games_average, preseason, rest_of_season,
)
from experiments.rookies.nba_games import EARLY_GAMES

SCALE = np.array([100.0 if spec["kind"] == "percentage" else 1.0 for spec in TARGET_SPECS])
COUNTING = [spec["key"] for spec in TARGET_SPECS if spec["kind"] != "percentage"]
CLASS = "first_nba_season"
REGULAR_GAMES = 20  # below this, a player's averages are mostly noise


def walk_forward(rookies, predict, test_seasons, jobs=1):
    """Predict each class from the classes before it. Returns the test rows and their predictions."""
    rookies = rookies.dropna(subset=list(TARGETS))
    folds = [(rookies[rookies[CLASS] < season], rookies[rookies[CLASS] == season]) for season in test_seasons]
    folds = [(past, new) for past, new in folds if len(past) and len(new)]
    predictions = Parallel(n_jobs=jobs)(delayed(predict)(past, new) for past, new in folds)
    return pd.concat([new for _, new in folds]), np.vstack(predictions)


def _main_model_fold(transitions, season):
    train = [item for item in transitions if item["to_season"] < season]
    test = next(item for item in transitions if item["to_season"] == season)
    X = np.vstack([item["X"] for item in train])
    y = np.vstack([item["y"] for item in train])
    scaler = StandardScaler().fit(X)
    model = _build_xgboost_model().fit(scaler.transform(X), y - target_baseline(X))
    return test["y"], clamp(model.predict(scaler.transform(test["X"])) + target_baseline(test["X"]))


def main_model_walk_forward(seasons, test_seasons, jobs=1):
    """The production model's setup on returning players: (actual, predicted, games played)."""
    system = NBAAISystem()
    # The dataset holds one "League Average" row per season, which is not a player.
    system.data = {year: [p for p in players if p["PLAYER_NAME"] != "League Average"]
                   for year, players in seasons.items()}
    transitions = system._build_season_transitions()
    folds = Parallel(n_jobs=jobs)(delayed(_main_model_fold)(transitions, season) for season in test_seasons)
    games = []
    for season in test_seasons:
        played = {p["PLAYER_NAME"]: p["GAMES_PLAYED_LAST"] for p in system.data[season]}
        games += [played[p["PLAYER_NAME"]] for p in system.data[season - 1] if p["PLAYER_NAME"] in played]
    return np.vstack([fold[0] for fold in folds]), np.vstack([fold[1] for fold in folds]), np.array(games)


def score(actual, predicted):
    """MAE (percentages in points) and R² per stat."""
    actual = np.asarray(actual, dtype=float)
    return pd.DataFrame({
        "mae": np.abs(actual - predicted).mean(axis=0) * SCALE,
        "r2": r2_score(actual, predicted, multioutput="raw_values"),
    }, index=TARGETS)


def show(title, scores):
    """Print MAE and R² per stat. The last column averages (MAE / first row's MAE) over the counting stats."""
    print(f"\n{title}")
    for metric, label in (("mae", "MAE (percentages in points)"), ("r2", "R²")):
        table = pd.DataFrame({name: values[metric] for name, values in scores.items()}).T
        if metric == "mae":
            table["vs others"] = (table[COUNTING] / table[COUNTING].iloc[0]).mean(axis=1)
        print(label)
        print(table.round(3).to_string())


def report(rookies, seasons, classes, jobs):
    actual, predicted, games = main_model_walk_forward(seasons, classes, jobs)
    regular = games >= REGULAR_GAMES

    scores = {"MAIN MODEL, other players": score(actual, predicted)}
    for name, predict in {
        "average rookie": average_rookie,
        "pre-season, without team or career": partial(preseason, features=FEATURES),
        "pre-season": preseason,
    }.items():
        tested, rookie_predictions = walk_forward(rookies, predict, classes, jobs)
        scores[name] = score(tested[list(TARGETS)], rookie_predictions)
    show(f"Before the season: {len(tested)} rookies, {len(actual)} other players", scores)

    for count in EARLY_GAMES:
        rows = rest_of_season(rookies, count)
        scores = {f"MAIN MODEL, others with {REGULAR_GAMES}+ games": score(actual[regular], predicted[regular])}
        for name, predict in {
            "their average so far": lambda past, new, count=count: first_games_average(new, count),
            f"updated after {count} games": partial(after_games, count=count),
        }.items():
            tested, rookie_predictions = walk_forward(rows, predict, classes, jobs)
            scores[name] = score(tested[list(TARGETS)], rookie_predictions)
        show(f"Rest of the season after {count} games: {len(tested)} rookies", scores)


def compare_euroleague(rookies, players, seasons, classes, jobs):
    """Pre-season model with and without EuroLeague stats, on the rookies who have them."""
    filled = add_euroleague(rookies, players, seasons)
    tested, without = walk_forward(filled.assign(**rookies.set_index("nba_id").reindex(filled["nba_id"])[
        list(PRESEASON_FEATURES)].reset_index(drop=True)), preseason, classes, jobs)
    _, with_stats = walk_forward(
        filled, partial(preseason, features=(*PRESEASON_FEATURES, "has_euroleague")), classes, jobs)
    came = (tested["has_euroleague"] == 1).to_numpy()
    actual = tested[list(TARGETS)].to_numpy(float)[came]
    show(f"EuroLeague or EuroCup before the NBA: {came.sum()} rookies",
         {"without EuroLeague stats": score(actual, without[came]), "with them": score(actual, with_stats[came])})


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data-dir", required=True, help="folder with the three rookies_*.csv files")
    parser.add_argument("--classes", type=int, nargs="+", default=list(range(2021, 2027)),
                        help="rookie classes to test on, by ending year of their first season")
    parser.add_argument("--jobs", type=int, default=4)
    parser.add_argument("--predict", help="write pre-season predictions for the class with no NBA season yet here")
    parser.add_argument("--euroleague-dir", help="private folder with the EuroLeague file: only test whether it helps")
    args = parser.parse_args(argv)

    rookies = load_dataset(args.data_dir)
    if args.euroleague_dir:
        compare_euroleague(rookies, pd.read_csv(Path(args.data_dir) / "rookies_players.csv"),
                           pd.read_csv(Path(args.euroleague_dir) / FILE_NAME), args.classes, args.jobs)
        return
    with open(DATA_PATH, "rb") as handle:
        seasons = pickle.load(handle)
    report(rookies, seasons, args.classes, args.jobs)

    if args.predict:
        upcoming = rookies[rookies[CLASS] > max(seasons)]
        predicted = pd.DataFrame(preseason(rookies.dropna(subset=list(TARGETS)), upcoming), columns=TARGETS)
        predicted.insert(0, "nba_id", upcoming["nba_id"].to_numpy())
        predicted.insert(1, "name", upcoming["name"].to_numpy())
        predicted.round(3).to_csv(args.predict, index=False)
        print(f"\nWrote {len(predicted)} predictions to {args.predict}")


if __name__ == "__main__":
    main()
