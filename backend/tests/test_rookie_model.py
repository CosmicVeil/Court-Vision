"""Offline tests for the experimental rookie model, on synthetic players."""

import unittest
from functools import partial
from pathlib import Path

import numpy as np
import pandas as pd

from app.ml.nba_ai_system import TARGET_SPECS
from experiments.rookies.dataset import PRESEASON_FEATURES, TARGETS, build_features, rookie_targets
from experiments.rookies.euroleague import COLUMNS as EUROLEAGUE_COLUMNS
from experiments.rookies.euroleague import LEVEL, add_euroleague, match, parse
from experiments.rookies.evaluate import walk_forward
from experiments.rookies.models import after_games, average_rookie, clamp, preseason, rest_of_season
from experiments.rookies.nba_games import RENAME, build_context, early_and_rest, team_situation

BACKEND = Path(__file__).resolve().parents[1]


def make_players():
    return pd.DataFrame([
        {"nba_id": 1, "name": "College Star", "first_nba_season": 2024, "age_at_season_start": 20, "height_in": 80, "weight_lb": 210,
         "position": "SF", "draft_pick": 1, "college_status": "matched", "years_since_college": 1},
        {"nba_id": 2, "name": "Overseas Pro", "first_nba_season": 2024, "age_at_season_start": 21, "height_in": 84, "weight_lb": 240,
         "position": "C", "draft_pick": None, "college_status": "no_college", "years_since_college": None},
    ])


def make_college():
    season = {"nba_id": 1, "conference": "Atlantic Coast Conference", "games": 30, "minutes": 900, "reb": 200, "oreb": 50, "ast": 90,
              "stl": 30, "blk": 20, "tov": 45, "pf": 60, "fgm": 150, "fga": 300, "fg3m": 3, "fg3a": 3,
              "ftm": 80, "fta": 100, "usage_pct": 28, "team_rating": 15, "team_sos": 8}
    # Listed newest first: the features must sort by season themselves.
    return pd.DataFrame([{**season, "season": 2023, "points": 600}, {**season, "season": 2022, "points": 300}])


def make_rookies(classes=range(2015, 2023), size=40):
    """Random rookies whose NBA level is set by their college scoring, plus noisy first games."""
    rng = np.random.default_rng(0)
    rows = []
    for season in classes:
        for _ in range(size):
            row = dict(zip(PRESEASON_FEATURES, rng.normal(size=len(PRESEASON_FEATURES))))
            level = max(0.5, 5 + 2 * row["college_ppg"])
            row.update({key: 0.4 if key.endswith("pct") else level for key in TARGETS})
            row.update(first_nba_season=season, nba_games=50, r5_games=45)
            row.update({f"r5_{key}": row[key] for key in TARGETS})
            early = {name: level + rng.normal() for name in RENAME.values()}
            row.update({f"e5_{name}": value for name, value in early.items()}, e5_last3_min=level, e5_starts=0)
            rows.append(row)
    return pd.DataFrame(rows)


class FeatureTests(unittest.TestCase):
    def setUp(self):
        self.features = build_features(make_players(), make_college()).set_index("nba_id")

    def test_final_college_season_is_used(self):
        star = self.features.loc[1]
        self.assertEqual(star["college_ppg"], 20)
        self.assertEqual(star["ppg_change"], 10)
        self.assertEqual(star["college_seasons"], 2)
        self.assertEqual(star["power_conference"], 1)
        self.assertAlmostEqual(star["points_per40"], 600 * 40 / 900)

    def test_tiny_shooting_samples_are_pulled_to_average(self):
        self.assertLess(self.features.loc[1, "college_fg3_pct"], 0.40)

    def test_player_without_college_is_kept_and_flagged(self):
        overseas = self.features.loc[2]
        self.assertEqual(overseas["no_college"], 1)
        self.assertEqual(overseas["undrafted"], 1)
        self.assertTrue(np.isnan(overseas["college_ppg"]))
        self.assertGreater(overseas["log_pick"], self.features.loc[1, "log_pick"])

    def test_targets_skip_rows_without_an_id(self):
        row = {spec["last_column"]: 1.0 for spec in TARGET_SPECS}
        seasons = {2024: [{**row, "NBA_PLAYER_ID": 1, "GAMES_PLAYED_LAST": 70}, {**row, "GAMES_PLAYED_LAST": 0}]}
        self.assertEqual(rookie_targets(seasons)["nba_id"].tolist(), [1])


class EuroleagueTests(unittest.TestCase):
    def setUp(self):
        self.players = make_players().assign(birth_date=["2003-05-01", "2002-05-01"])
        stats = {"gamesPlayed": 30, "minutesPlayed": 600, "pointsScored": 300, "totalRebounds": 90}
        player = {"code": "P1", "name": "PRO, OVERSEAS", "age": 20, "team": {"name": "Madrid"}}
        blank = {name: 0 for name in EUROLEAGUE_COLUMNS}
        payload = {"players": [{**blank, **stats, "player": player}]}
        self.seasons = pd.concat([parse(payload, "E", 2022), parse(payload, "E", 2023).assign(points=900)])

    def test_only_seasons_before_the_nba_debut_are_used(self):
        self.assertEqual(match(self.players, self.seasons)["season"].tolist(), [2023])

    def test_same_name_with_another_birth_year_is_not_matched(self):
        older = self.players.assign(birth_date="1985-05-01")
        self.assertTrue(match(older, self.seasons).empty)

    def test_fills_only_players_without_college_stats(self):
        before = build_features(self.players, make_college())
        after = add_euroleague(before, self.players, self.seasons).set_index("nba_id")
        self.assertAlmostEqual(after.loc[2, "points_per40"], 300 * 40 / 600 * LEVEL)
        self.assertEqual(after["has_euroleague"].to_dict(), {1: 0, 2: 1})
        self.assertEqual(after.loc[1, "college_ppg"], 20)


class NbaGamesTests(unittest.TestCase):
    def make_games(self, minutes):
        games = pd.DataFrame({name: np.zeros(len(minutes)) for name in RENAME.values()})
        return games.assign(min=minutes, ppg=[10.0] * 5 + [20.0] * (len(minutes) - 5), starter=0.0)

    def test_first_games_and_rest_never_overlap(self):
        row = early_and_rest(self.make_games([30.0] * 12), 5)
        self.assertEqual((row["e5_ppg"], row["r5_ppg"], row["r5_games"]), (10, 20, 7))

    def test_player_with_no_later_games_has_no_rest_of_season(self):
        row = early_and_rest(self.make_games([30.0] * 5), 5)
        self.assertEqual(row["r5_games"], 0)
        self.assertNotIn("r5_ppg", row)

    def test_team_situation_counts_the_same_position(self):
        mates = pd.DataFrame({"games": [80, 80, 10], "mpg": [30.0, 20.0, 10.0], "ppg": [20.0, 10.0, 5.0],
                              "position": ["G", "C", "G"]})
        situation = team_situation("G", mates)
        self.assertEqual(situation["same_position_mpg"], 40)
        self.assertEqual(situation["mates_rotation"], 2)

    def test_team_columns_use_last_season_only(self):
        """A teammate's numbers from the rookie's own season must not reach the features."""
        def box(season, game, player, minutes, points):
            row = {name: 0.0 for name in RENAME.values()}
            return {**row, "season": season, "game_id": game, "game_date": f"{season}-01-0{game % 10}", "min": minutes,
                    "ppg": points, "athlete_id": player, "team_id": 1, "starter": 0.0, "team_score": 100.0,
                    "opponent_team_score": 90.0, "athlete_position_abbreviation": "PG"}

        players = pd.DataFrame([{"nba_id": 1, "espn_nba_id": 7, "first_nba_season": 2024}])
        for later_points in (2.0, 50.0):
            games = pd.DataFrame([box(2023, 1, 8, 30.0, 12.0), box(2024, 2, 8, 40.0, later_points),
                                  box(2024, 2, 7, 10.0, 4.0)])
            context = build_context(players, games).iloc[0]
            self.assertEqual((context["mates_mpg"], context["mates_top3_ppg"]), (30, 12))


class EvaluationTests(unittest.TestCase):
    def test_never_trains_on_the_tested_class_or_later(self):
        seen = []

        def recorder(past, new):
            seen.append((past["first_nba_season"].max(), new["first_nba_season"].unique().tolist()))
            return average_rookie(past, new)

        tested, predictions = walk_forward(make_rookies(), recorder, [2020, 2022])
        self.assertEqual(seen, [(2019, [2020]), (2021, [2022])])
        self.assertEqual(predictions.shape, (80, len(TARGETS)))

    def test_both_models_beat_the_average_rookie_on_learnable_data(self):
        rookies = make_rookies()
        errors = {}
        for name, rows, predict in (
            ("average", rookies, average_rookie),
            ("preseason", rookies, partial(preseason, seeds=(1,))),
            ("after 5", rest_of_season(rookies, 5), partial(after_games, count=5, seeds=(1,))),
        ):
            tested, predictions = walk_forward(rows, predict, [2022])
            errors[name] = np.abs(tested["ppg"].to_numpy() - predictions[:, 0]).mean()
        self.assertLess(errors["preseason"], errors["average"])
        self.assertLess(errors["after 5"], errors["average"])

    def test_rest_of_season_needs_enough_later_games(self):
        rookies = make_rookies(classes=[2020], size=2)
        rookies.loc[0, "r5_games"] = 9
        self.assertEqual(len(rest_of_season(rookies, 5)), 1)

    def test_predictions_stay_in_range(self):
        low, high = clamp(np.full((1, len(TARGETS)), -5.0)), clamp(np.full((1, len(TARGETS)), 500.0))
        self.assertTrue((low == 0).all())
        self.assertEqual(high[0, TARGETS.index("mpg")], 48)
        self.assertEqual(high[0, TARGETS.index("ft_pct")], 1)


class IsolationTests(unittest.TestCase):
    def test_live_code_never_uses_the_experiment(self):
        """The rookie model is for testing only: the API and the daily scripts must not import it."""
        files = [BACKEND / "main.py", *BACKEND.glob("app/**/*.py"), *BACKEND.glob("scripts/**/*.py")]
        self.assertGreater(len(files), 20)
        for path in files:
            self.assertNotIn("experiments", path.read_text(encoding="utf-8"), path)


if __name__ == "__main__":
    unittest.main()
