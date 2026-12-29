"""Turn college stats into one row per NBA rookie: features known before the first game, plus targets.

Input files (not in the repo, see README.md):
  rookies_players.csv          one row per rookie, keyed by NBA.com person ID
  rookies_college_seasons.csv  one row per rookie per college season, season totals
  rookies_nba_context.csv      one row per rookie: team situation and first NBA games (from nba_games.py)
"""

import pickle
from pathlib import Path

import numpy as np
import pandas as pd

from app import config
from app.ml.nba_ai_system import TARGET_SPECS

DATA_PATH = config.data_path(config.MULTI_SEASON_DATA_FILE)
TARGETS = tuple(spec["key"] for spec in TARGET_SPECS)
TARGET_SOURCE = {spec["key"]: spec["last_column"] for spec in TARGET_SPECS}

UNDRAFTED_PICK = 75  # there are 60 picks; undrafted players sit a step below the last one
PER_40 = ("points", "reb", "oreb", "ast", "stl", "blk", "tov", "pf", "fg3a", "fta")
# Made/attempted pairs, with the attempts of average shooting mixed in so that 3-for-3 isn't read as 100%.
SHOOTING = {"fg_pct": ("fgm", "fga", 50, 0.45), "fg3_pct": ("fg3m", "fg3a", 60, 0.34), "ft_pct": ("ftm", "fta", 30, 0.71)}
POWER_CONFERENCES = (
    "Atlantic Coast Conference", "Big 12 Conference", "Big East Conference", "Big Ten Conference",
    "Pac-12 Conference", "Southeastern Conference",
)

DRAFT_FEATURES = ("log_pick", "undrafted")
BODY_FEATURES = ("age", "height", "weight", "is_guard", "is_big")
COLLEGE_FEATURES = (
    ("college_seasons", "power_conference", "college_games", "college_mpg", "college_ppg", "no_college",
     "years_since_college", "usage_pct", "team_rating", "team_sos")
    + tuple(f"{stat}_per40" for stat in PER_40)
    + tuple(f"college_{name}" for name in SHOOTING)
    + ("college_ts", "ast_to_tov", "ppg_change")
)
CAREER = ("points", "reb", "ast", "stl", "blk", "tov", "fga", "fg3a", "fta")
CAREER_FEATURES = (
    tuple(f"career_{stat}" for stat in CAREER)
    + ("career_ft_pct", "career_fg3_pct", "career_minutes", "peak_ppg")
    + ("adj_points", "adj_reb", "adj_ast", "adj_blk", "production", "age_production", "bmi")
)
TEAM_FEATURES = (
    "team_margin_last_season", "mates_mpg", "mates_rotation", "same_position_mpg", "same_position_top2_mpg",
    "mates_ppg", "mates_top3_ppg",
)
FEATURES = DRAFT_FEATURES + BODY_FEATURES + COLLEGE_FEATURES
PRESEASON_FEATURES = FEATURES + CAREER_FEATURES + TEAM_FEATURES


def _divide(top, bottom):
    bottom = pd.to_numeric(bottom, errors="coerce")
    return pd.to_numeric(top, errors="coerce") / bottom.where(bottom > 0)


def college_features(college):
    """Per-player features from the final college season, plus the change from the season before it."""
    college = college.sort_values(["nba_id", "season"])
    last = college.groupby("nba_id").tail(1).set_index("nba_id")
    ppg = _divide(college["points"], college["games"])
    change = ppg.groupby(college["nba_id"]).diff()
    change.index = college["nba_id"]

    out = pd.DataFrame(index=last.index)
    out["college_seasons"] = college.groupby("nba_id").size()
    out["power_conference"] = last["conference"].isin(POWER_CONFERENCES).astype(float).where(last["conference"].notna())
    out["college_games"] = last["games"]
    out["college_mpg"] = _divide(last["minutes"], last["games"])
    out["college_ppg"] = _divide(last["points"], last["games"])
    for stat in PER_40:
        out[f"{stat}_per40"] = _divide(last[stat] * 40, last["minutes"])
    for name, (made, attempted, prior, average) in SHOOTING.items():
        out[f"college_{name}"] = (last[made] + prior * average) / (last[attempted] + prior)
    out["college_ts"] = _divide(last["points"], 2 * (last["fga"] + 0.44 * last["fta"]))
    out["ast_to_tov"] = _divide(last["ast"], last["tov"])
    for column in ("usage_pct", "team_rating", "team_sos"):
        out[column] = last[column]
    out["ppg_change"] = change.groupby(level=0).tail(1)
    return out


def career_features(college, final):
    """Whole-career rates, and final-season numbers adjusted for opponents and age."""
    totals = college.groupby("nba_id")
    minutes = totals["minutes"].sum()
    out = pd.DataFrame({f"career_{stat}": _divide(totals[stat].sum() * 40, minutes) for stat in CAREER})
    out["career_ft_pct"] = (totals["ftm"].sum() + 30 * 0.71) / (totals["fta"].sum() + 30)
    out["career_fg3_pct"] = (totals["fg3m"].sum() + 60 * 0.34) / (totals["fg3a"].sum() + 60)
    out["career_minutes"] = minutes
    out["peak_ppg"] = _divide(college["points"], college["games"]).groupby(college["nba_id"]).max()
    for stat in ("points", "reb", "ast", "blk"):
        out[f"adj_{stat}"] = final[f"{stat}_per40"] * (1 + final["team_sos"] / 40)
    out["production"] = (final["points_per40"] + 1.2 * final["reb_per40"] + 1.5 * final["ast_per40"]
                         + 3 * final["stl_per40"] + 3 * final["blk_per40"] - final["tov_per40"])
    return out


def build_features(players, college):
    """One feature row per player. Players without a college season keep NaN college stats."""
    table = players.drop_duplicates("nba_id").set_index("nba_id")
    out = table[["name", "first_nba_season", "college_status", "years_since_college"]].copy()
    out["age"], out["height"], out["weight"] = table["age_at_season_start"], table["height_in"], table["weight_lb"].replace(0, np.nan)
    pick = pd.to_numeric(table["draft_pick"], errors="coerce")
    out["undrafted"] = pick.isna().astype(float)
    out["log_pick"] = np.log(pick.fillna(UNDRAFTED_PICK))
    position = table["position"].fillna("").astype(str).str.upper()
    known = position != ""
    out["is_guard"] = position.str.contains("G").astype(float).where(known)
    out["is_big"] = position.str.contains("C").astype(float).where(known)
    final = college_features(college)
    out = out.join(final).join(career_features(college, final))
    out["age_production"] = out["production"] - 3 * (out["age"] - 20)
    out["bmi"] = out["weight"] / out["height"] ** 2
    # "before_source" and "not_found" players did play in college: their stats are unknown, not absent.
    out["no_college"] = (out["college_status"] == "no_college").astype(float)
    return out.reset_index()


def rookie_targets(seasons):
    """NBA per-game stats in a player's first season in the dataset, keyed by (nba_id, first_nba_season)."""
    rows = []
    for season, players in seasons.items():
        for player in players:
            player_id = player.get("NBA_PLAYER_ID")
            if player_id is None or pd.isna(player_id):
                continue
            row = {"nba_id": int(player_id), "first_nba_season": int(season), "nba_games": player["GAMES_PLAYED_LAST"]}
            row.update({key: float(player[column]) for key, column in TARGET_SOURCE.items()})
            rows.append(row)
    return pd.DataFrame(rows)


def load_dataset(folder, data_path=DATA_PATH):
    """Return rookies with features and targets; players whose debut season has no stats yet have NaN targets."""
    folder = Path(folder)
    players = pd.read_csv(folder / "rookies_players.csv")
    college = pd.read_csv(folder / "rookies_college_seasons.csv")
    with open(data_path, "rb") as handle:
        seasons = pickle.load(handle)
    features = build_features(players, college)
    features = features.merge(pd.read_csv(folder / "rookies_nba_context.csv"), on="nba_id", how="left")
    return features.merge(rookie_targets(seasons), on=["nba_id", "first_nba_season"], how="left")
