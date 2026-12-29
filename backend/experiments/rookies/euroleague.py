"""Download EuroLeague and EuroCup season totals once, for private testing only.

Source: euroleague.net. Its terms (id.euroleague.net/terms) allow private, non-commercial use with
credit, and bar fantasy games and regularly updated databases without consent. So the files stay out of
this public repository, are not refreshed on a schedule, and nothing built from them goes on the site.

Run once from backend/:  python -m experiments.rookies.euroleague --data-dir <private folder>
"""

import argparse
import time
from pathlib import Path

import numpy as np
import pandas as pd
import requests

from app.utils.player_names import normalize_player_name
from experiments.rookies.dataset import PRESEASON_FEATURES, career_features, college_features

URL = "https://api-live.euroleague.net/v3/competitions/{code}/statistics/players/traditional"
FIRST_SEASON = {"E": 2000, "U": 2002}  # starting year; E is EuroLeague, U is EuroCup
COLUMNS = {
    "gamesPlayed": "games", "gamesStarted": "starts", "minutesPlayed": "minutes", "pointsScored": "points",
    "offensiveRebounds": "oreb", "totalRebounds": "reb", "assists": "ast", "steals": "stl", "blocks": "blk",
    "turnovers": "tov", "foulsCommited": "pf", "twoPointersMade": "fg2m", "twoPointersAttempted": "fg2a",
    "threePointersMade": "fg3m", "threePointersAttempted": "fg3a", "freeThrowsMade": "ftm", "freeThrowsAttempted": "fta",
}
FILE_NAME = "euroleague_player_seasons.csv"
MAX_BIRTH_YEAR_GAP = 2  # EuroLeague gives an age, not a birth date
NAME_SUFFIXES = {"jr", "sr", "ii", "iii", "iv"}

# EuroLeague games are slower and stronger than college ones, so equal per-minute numbers mean more.
# 1.4 was the better of the two values tried (1.0 and 1.4) on the 2013-2020 classes.
LEVEL = 1.4
SCALED = ("points_per40", "reb_per40", "ast_per40", "stl_per40", "blk_per40", "career_points", "career_reb",
          "career_ast", "career_stl", "career_blk", "college_ppg", "production",
          "adj_points", "adj_reb", "adj_ast", "adj_blk")
NOT_COMPARABLE = ("usage_pct", "team_rating", "team_sos", "power_conference")


def parse(payload, code, start):
    """One row per player, with the season named by its ending year like the other rookie files."""
    rows = []
    for item in payload["players"]:
        player = item["player"]
        rows.append({"euroleague_code": player["code"], "name": player["name"], "age": player["age"],
                     "team": player["team"]["name"], "competition": code, "season": start + 1,
                     **{ours: item[theirs] for theirs, ours in COLUMNS.items()}})
    table = pd.DataFrame(rows)
    if len(table):
        table["fgm"], table["fga"] = table["fg2m"] + table["fg3m"], table["fg2a"] + table["fg3a"]
    return table


def download(last_season, pause=1.0):
    frames = []
    for code, first in FIRST_SEASON.items():
        for start in range(first, last_season + 1):
            response = requests.get(URL.format(code=code), timeout=60, params={
                "SeasonMode": "Single", "SeasonCode": f"{code}{start}", "statisticMode": "Accumulated", "limit": 1000})
            response.raise_for_status()
            payload = response.json()
            table = parse(payload, code, start)
            if len(table) != payload["total"]:
                raise RuntimeError(f"{code}{start}: got {len(table)} of {payload['total']} players")
            frames.append(table)
            time.sleep(pause)
    return pd.concat(frames, ignore_index=True)


def _key(name):
    return " ".join(word for word in normalize_player_name(name).split() if word not in NAME_SUFFIXES)


def match(players, seasons):
    """EuroLeague seasons played before each rookie's NBA debut, with their nba_id. Drops ambiguous names."""
    seasons = seasons.assign(
        key=seasons["name"].map(lambda name: _key(" ".join(reversed(name.split(", ", 1))))),
        born=seasons["season"] - 1 - seasons["age"])
    people = seasons.groupby("euroleague_code").agg(key=("key", "last"), born=("born", "median")).reset_index()
    rookies = players.assign(key=players["name"].map(_key), year=pd.to_datetime(players["birth_date"]).dt.year)
    pairs = rookies[["nba_id", "first_nba_season", "key", "year"]].merge(people, on="key")
    pairs = pairs[(pairs["year"] - pairs["born"]).abs() <= MAX_BIRTH_YEAR_GAP]
    pairs = pairs[~pairs["nba_id"].duplicated(keep=False)]
    matched = seasons.merge(pairs[["nba_id", "first_nba_season", "euroleague_code"]], on="euroleague_code")
    return matched[(matched["season"] < matched["first_nba_season"]) & (matched["minutes"] > 0)]


def add_euroleague(features, players, seasons):
    """Fill the empty college columns with EuroLeague numbers, for rookies who have no college stats.

    The same columns are reused, rather than new ones added, because only about ten rookies a class
    come from there: too few to teach the model a separate set of rules.
    """
    matched = match(players, seasons)
    totals = [*COLUMNS.values(), "fgm", "fga"]
    totals = [name for name in totals if name not in ("fg2m", "fg2a")]
    yearly = matched.groupby(["nba_id", "season"], as_index=False)[totals].sum()
    yearly = yearly.assign(conference=None, usage_pct=np.nan, team_rating=np.nan, team_sos=0.0)
    final = college_features(yearly)
    table = final.join(career_features(yearly, final))
    debut = matched.groupby("nba_id")["first_nba_season"].first()
    table["years_since_college"] = debut - yearly.groupby("nba_id")["season"].max()
    table[list(SCALED)] *= LEVEL
    table = table[[name for name in table if name in PRESEASON_FEATURES and name not in NOT_COMPARABLE]]

    out = features.set_index("nba_id").copy()
    out["has_euroleague"] = out.index.isin(table.index).astype(float)
    empty = out.index[out["college_games"].isna()].intersection(table.index)
    out.loc[empty, table.columns] = table.loc[empty].astype(float)
    out["age_production"] = out["production"] - 3 * (out["age"] - 20)
    return out.reset_index()


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data-dir", required=True, help="a private folder outside the repository")
    parser.add_argument("--last-season", type=int, default=2025, help="starting year of the last season")
    args = parser.parse_args(argv)
    table = download(args.last_season)
    table.to_csv(Path(args.data_dir) / FILE_NAME, index=False)
    print(f"Wrote {len(table)} player seasons, {table['season'].min()} to {table['season'].max()}")


if __name__ == "__main__":
    main()
