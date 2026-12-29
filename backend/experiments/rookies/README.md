# Rookie model (testing only)

Predicts a player's first NBA season. The main model can't: its inputs are the previous NBA season.
Nothing in `app/` or `scripts/` imports this folder, and `tests/test_rookie_model.py` fails if that changes.

There are two models, and they answer different questions:
- **Pre-season** (`models.preseason`): full-season averages from college stats, body, draft pick and the team they join.
- **After N games** (`models.after_games`): averages for the rest of the season, once the rookie has played 5 or 10 games.

```
rookies_players.csv + rookies_college_seasons.csv ─┐
NBA box scores ─> nba_games.py ─> rookies_nba_context.csv ─┼─> dataset.py ─> models.py ─> evaluate.py
nba_multi_season_data.pkl (first NBA season = targets) ────┘
```

## Run it
From `backend/`, with the three CSV files in one folder (they are kept out of the repo):
```bash
.venv/bin/python -m experiments.rookies.evaluate --data-dir <folder>
.venv/bin/python -m experiments.rookies.evaluate --data-dir <folder> --predict rookies_2027.csv
.venv/bin/python -m experiments.rookies.nba_games --box-dir <parquet folder> --data-dir <folder>  # rebuilds the context file, needs pyarrow
```
College stats and NBA box scores: SportsDataverse hoopR (ESPN), CC BY 4.0.

## How it is tested
Walk-forward: each class is predicted by a model trained only on earlier classes. Ideas were compared on
the 2013-2020 classes only. The 2021-2026 classes were scored once with the first version and once at the
end with the final one, never to choose between ideas. The main model is scored the same way on other players.

## Final results (28 December 2026), classes 2021-2026
Mean absolute error, percentages in points. "Versus others" averages error / main-model error over the seven
counting stats, so 1.00 would be equal accuracy.

| | PPG | APG | RPG | MPG | FG% | 3P% | FT% | Versus others | R² PPG |
|---|---|---|---|---|---|---|---|---|---|
| Main model, all 2,684 other players | 2.29 | 0.61 | 0.87 | 4.02 | 4.7 | 6.6 | 9.3 | 1.00 | 0.81 |
| **Pre-season**, 608 rookies | 2.50 | 0.64 | 1.12 | 5.77 | 9.5 | 10.5 | 20.0 | 1.21 | 0.36 |
| Guessing the typical rookie | 3.13 | 0.81 | 1.39 | 7.23 | 10.3 | 12.3 | 21.1 | 1.51 | -0.10 |
| | | | | | | | | | |
| Main model, 2,295 others with 20+ games | 2.24 | 0.60 | 0.82 | 3.73 | 3.5 | 5.2 | 6.0 | 1.00 | 0.81 |
| **After 5 games**, 379 rookies | 2.18 | 0.57 | 0.95 | 4.46 | 5.6 | 7.1 | 10.0 | 1.07 | 0.53 |
| **After 10 games**, 333 rookies | 2.12 | 0.55 | 0.90 | 4.28 | 5.2 | 6.8 | 8.7 | 1.05 | 0.57 |

The after-games rows are compared with a main model that sees no games from the season, so the other
players would improve too if they were updated the same way. R² shows the rest of the gap: rookies vary
less, so the same miss in points explains less about who is better than whom.

## What was tried
"Versus others" on the 2013-2020 classes, where smaller is better.

| Idea | Versus others | Kept |
|---|---|---|
| First version: college, body, draft pick | 1.09 | |
| + team situation: last season's margin, teammates' minutes, same-position crowding | 1.05 | yes |
| + minutes first, then per-minute rates times minutes | 1.04 | yes |
| + whole college career, opponent- and age-adjusted stats | 1.03 | yes |
| + other rookies on the same team | no gain | no |
| Weighting recent classes more | no gain | no |
| Deeper or more regularised trees, squared error | no gain or worse | no |
| Ridge, extra trees, SVM, similar-players (kNN), and blends of the first three | worse, or under 1% better | no |
| Leaving out the draft pick | 1.11 | no |
| Update after 5 games | 0.90 | yes, as its own model |
| Update after 10 games | 0.92 | yes, as its own model |

## EuroLeague stats (separate private test)
`euroleague.py` downloads EuroLeague and EuroCup season totals once, and `evaluate --euroleague-dir <folder>`
tests whether they help. The normal run and `--predict` never use them. For rookies with no college stats, they fill
the college columns, with counting stats scaled by 1.4. Average error on the rookies who played there:

| Classes | Rookies | PPG without / with | APG | 3P% | Seven counting stats |
|---|---|---|---|---|---|
| 2013-2020 (method chosen here) | 100 | 2.03 / 1.83 | 0.61 / 0.49 | 10.6 / 8.7 | 10% lower |
| 2021-2026 | 39 | 2.98 / 2.93 | 0.90 / 0.67 | 9.5 / 7.7 | 8% lower |

Over all 608 rookies of 2021-2026 the change is too small to measure.

Source: [euroleague.net](https://www.euroleaguebasketball.net). Its [terms](https://id.euroleague.net/terms) allow private,
non-commercial use with credit, and bar fantasy games and regularly updated databases without consent. The data
file must stay out of this public repository, and nothing built from it may go on the site without permission.

## What limits the rest
- **Playing time.** Minutes are the largest counting-stat gap before the season, and points follow minutes.
- **Few shots.** A rookie with 20+ games takes a median of 46 free throws and 90 threes. Luck alone would then make a perfect model miss by about 6 points on each.
- **Harder classes.** The same model scored 1.03 on 2013-2020 and 1.21 on 2021-2026.

## Known limits
- The team is the one the rookie first played for, so a mid-season signing is treated as if it were known in October.
- Height and weight for 834 players come from a later profile, so they leak slightly.
- About 14% of the rookies never played in college, so the model only has their pick, body and team.
- NBA targets record 0% for a player with no attempts, which inflates the percentage errors for low-minute players.
