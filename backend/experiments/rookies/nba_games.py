"""Build rookies_nba_context.csv from NBA box scores: each rookie's team situation and first games.

Needs pyarrow and SportsDataverse's box scores (hoopR-nba-data on GitHub, nba/player_box/parquet,
CC BY 4.0), one player_box_<year>.parquet per season from 2003 on. Run from backend/:
    python -m experiments.rookies.nba_games --box-dir <parquet folder> --data-dir <folder with the CSV files>

Seasons are named by their ending year. Team columns describe the rookie's first team using only last
season's numbers and the players listed for that team's first game. `e5_*` columns are averages over the
rookie's first 5 games and `r5_*` over the rest of that season (same for 10).
"""

import argparse
from pathlib import Path

import numpy as np
import pandas as pd

EARLY_GAMES = (5, 10)
REGULAR_SEASON = 2
RENAME = {
    "minutes": "min", "points": "ppg", "assists": "apg", "rebounds": "rpg", "steals": "spg", "blocks": "bpg",
    "turnovers": "tov", "fouls": "pf", "field_goals_made": "fgm", "field_goals_attempted": "fga",
    "three_point_field_goals_made": "fg3m", "three_point_field_goals_attempted": "fg3a",
    "free_throws_made": "ftm", "free_throws_attempted": "fta",
}
COUNTING = ("ppg", "apg", "rpg", "spg", "bpg", "tov")
SHOTS = {"fg_pct": ("fgm", "fga"), "fg3_pct": ("fg3m", "fg3a"), "ft_pct": ("ftm", "fta")}
POSITION_GROUP = {"PG": "G", "SG": "G", "G": "G", "SF": "F", "PF": "F", "F": "F", "C": "C"}
ROTATION_MINUTES = 18


def load_box_scores(folder):
    columns = ["season_type", "game_id", "game_date", "athlete_id", "team_id", "starter",
               "athlete_position_abbreviation", "team_score", "opponent_team_score", *RENAME]
    frames = []
    for path in sorted(Path(folder).glob("player_box_*.parquet")):
        frames.append(pd.read_parquet(path, columns=columns).assign(season=int(path.stem.split("_")[-1])))
    games = pd.concat(frames)
    games = games[(games["season_type"] == REGULAR_SEASON) & games["team_id"].between(1, 30)]  # drops All-Star teams
    games = games.drop_duplicates(["game_id", "athlete_id"]).rename(columns=RENAME)
    for column in (*RENAME.values(), "team_score", "opponent_team_score"):
        games[column] = pd.to_numeric(games[column], errors="coerce").astype(float)
    games["starter"] = games["starter"].fillna(False).astype(float)
    return games.sort_values(["game_date", "game_id"])


def early_and_rest(games, count):
    """Averages over a player's first `count` games, and over the games after them."""
    early, rest = games.head(count), games.iloc[count:]
    row = {f"e{count}_{name}": early[name].mean() for name in RENAME.values()}
    row[f"e{count}_last3_min"] = early["min"].tail(3).mean()
    row[f"e{count}_starts"] = early["starter"].mean()
    row[f"r{count}_games"] = len(rest)
    if len(rest):
        row.update({f"r{count}_{name}": rest[name].mean() for name in COUNTING})
        row[f"r{count}_mpg"] = rest["min"].mean()
        for name, (made, attempted) in SHOTS.items():
            attempts = rest[attempted].sum()
            row[f"r{count}_{name}"] = rest[made].sum() / attempts if attempts else 0.0  # as the NBA dataset does
    return row


def team_situation(position, mates):
    """How crowded the team already is. `mates` holds last season's numbers for the other players."""
    same = mates[mates["position"] == position]
    return {
        "mates_mpg": mates["mpg"].sum(), "mates_rotation": float((mates["mpg"] >= ROTATION_MINUTES).sum()),
        "same_position_mpg": same["mpg"].sum(), "same_position_top2_mpg": same["mpg"].nlargest(2).sum(),
        "mates_ppg": (mates["ppg"] * mates["games"].clip(upper=60) / 60).sum(),
        "mates_top3_ppg": mates["ppg"].nlargest(3).sum(),
    }


def build_context(players, games):
    played = games[games["min"] > 0]
    by_player = dict(tuple(played.groupby(["season", "athlete_id"])))
    last_season = played.groupby(["season", "athlete_id"]).agg(
        games=("min", "size"), mpg=("min", "mean"), ppg=("ppg", "mean"),
        position=("athlete_position_abbreviation", "last"))
    last_season["position"] = last_season["position"].map(POSITION_GROUP)
    team_games = games.drop_duplicates(["season", "team_id", "game_id"])
    margin = (team_games["team_score"] - team_games["opponent_team_score"]).groupby(
        [team_games["season"], team_games["team_id"]]).mean()
    openers = team_games.drop_duplicates(["season", "team_id"])[["season", "team_id", "game_id"]]
    listed = dict(tuple(games.merge(openers, on=["season", "team_id", "game_id"]).groupby(["season", "team_id"])))

    rows = []
    for player in players.itertuples():
        season = player.first_nba_season
        mine = by_player.get((season, player.espn_nba_id))
        if mine is None:
            continue
        team = mine["team_id"].iloc[0]
        row = {"nba_id": player.nba_id, "team_margin_last_season": margin.get((season - 1, team), np.nan)}
        keys = [(season - 1, mate) for mate in listed[season, team]["athlete_id"] if mate != player.espn_nba_id]
        mates = last_season.loc[last_season.index.intersection(keys)]
        if len(mates):
            row.update(team_situation(POSITION_GROUP.get(mine["athlete_position_abbreviation"].iloc[0]), mates))
        for count in EARLY_GAMES:
            row.update(early_and_rest(mine, count))
        rows.append(row)
    return pd.DataFrame(rows)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--box-dir", required=True)
    parser.add_argument("--data-dir", required=True)
    args = parser.parse_args(argv)
    folder = Path(args.data_dir)
    context = build_context(pd.read_csv(folder / "rookies_players.csv"), load_box_scores(args.box_dir))
    context.round(4).to_csv(folder / "rookies_nba_context.csv", index=False)
    print(f"Wrote {len(context)} rookies to {folder / 'rookies_nba_context.csv'}")


if __name__ == "__main__":
    main()
