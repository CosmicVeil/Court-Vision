# Court-Vision Backend

Flask API and ML engine. To start the backend and frontend together, run `./start_app.sh` from the
repository root (see the main [README](../README.md)). To run only the backend, from `backend/`:

```bash
.venv/bin/python main.py
```

## Public vs account-gated predictions

A limited preview of predictions is public so visitors see the product; the
detailed features require a free account. The gate is enforced on the server
(`app/api/routes/predictions.py`), not just the UI, so gated data is never sent
to signed-out clients.

| Endpoint | Access | Behaviour |
|---|---|---|
| `GET /api/ai-predictions` | Public | Top-N bundle preview. |
| `GET /api/predictions` | Public preview / full | Signed out: first `PUBLIC_PREVIEW_LIMIT` players only, `page` forced to 1, response flagged `"preview": true`. Signed in: full searchable, sortable, paginated list. |
| `GET /api/player-prediction/<name>` | Account | `require_auth` → 401 without a valid token. |
| `GET /api/recommendations/<stat>` | Account | `require_auth` → 401 without a valid token. |
| `GET /api/game-predictions` | Public preview / full | Per-game predictions for the next few game days, one row per player: his nearest game, with any later ones in `later_games` (`search`, `team`, `game_id`, `date` = `YYYY-MM-DD` or `next`, `sort_by`, `sort_order`, `page`, `limit`). Same preview rule as `/api/predictions`. 503 when there is no `game_predictions_cache.json`. |
| `GET /api/game-recommendations` | Account | Per-game picks for one day (`date`, default the nearest): `{top, over, fade}` × stat, `limit` per list (default 5, max 20). |
| `GET /api/players/search-all`, `/api/players/<id>` | Public / full | Player stats and history are public. The per-player prediction (`ml_stats`) is only included with a valid token; signed out it is `null` with `"predictions_locked": true`. |
| `GET /api/players`, `/api/stats/*`, `/api/games/*` | Public | Live games and season stats stay open. |

Auth helpers live in `app/auth.py`: `require_auth` rejects missing/invalid/expired
tokens with 401; `optional_auth` attaches `request.user_id` when a valid token is
present but still serves signed-out callers (used by `/api/predictions` and the player
endpoints to choose preview vs full). The frontend's fetch wrapper (`src/main.jsx`) sends
the token with every request to this API, so signed-in users get the full data on every page. Responses are built per request with no user-keyed cache, so a
gated payload can never be cached and served to an anonymous caller. Email
verification is not yet required (see issue #80); the gate only checks for a valid
session token. Tests: `tests/test_prediction_gating.py`.

## Password reset

`POST /api/auth/forgot-password` emails a link that works once, for 30 minutes;
`POST /api/auth/reset-password` takes the link's token and the new password, and signs the account
out everywhere. Code: `app/services/password_reset.py`; tests: `tests/test_password_reset.py`.

Emails go through [Resend](https://resend.com) over HTTPS (Render's free plan blocks SMTP). In
production, verify the sending domain in Resend and set `RESEND_API_KEY` on Render; until then the
route answers 503. Optional: `EMAIL_FROM` and `SITE_URL`. Locally, set
`EMAIL_TO_CONSOLE=true` in `backend/.env` to print the email and its link to the backend's log instead.

## Scripts

Command-line tools in `scripts/`. Run them from `backend/`:

| Command | What it does |
|---|---|
| `.venv/bin/python scripts/evaluate_model.py --fast` | Walk-forward MAE report for the model settings (see [Evaluating the model](#evaluating-the-model-mae)). |
| `.venv/bin/python scripts/scrape_training_data.py [--output PATH] [--seasons YEARS...]` | Fetch multi-season training data. This is the only model-pipeline script that uses the network and the only model-pipeline step that creates or refreshes `data/nba_multi_season_data.pkl`. The intended exception is the manual maintenance tool `scripts/repair_player_names.py`, which rewrites that file in place to fix garbled names (after making a backup) and never scrapes. |
| `.venv/bin/python scripts/retrain_nba_ai.py [--data PATH] [--output PATH]` | Retrain offline from cached data, print elapsed time, and save to the requested path (default `data/nba_ai_model.pkl`). The existing model does not need to be deleted. |
| `.venv/bin/python scripts/generate_predictions_cache.py` | Rebuild `data/predictions_cache.json` (what Render serves) from the saved model. Run after retraining. |
| `.venv/bin/python scripts/repair_player_names.py --dry-run` | Report garbled accented player names in the data files; drop `--dry-run` to fix them (writes a backup first). |
| `.venv/bin/python scripts/scrape_season_stats.py` | Load or refresh the current-season stats (the daily GitHub Action runs this). |
| `.venv/bin/python scripts/evaluate_game_model.py [--arch NAME] [--folds N]` | Walk-forward MAE comparison of the per-game model architectures (see [Per-game stat model](#per-game-stat-model)). Reads the game archive, so it needs `DATABASE_URL`. |
| `.venv/bin/python scripts/train_game_model.py [--arch NAME] [--output PATH]` | Train the per-game model on every archived game and save it to `data/nba_game_model_<arch>.pkl` (git-ignored). |
| `.venv/bin/python scripts/generate_game_predictions_cache.py [--arch NAME] [--date YYYY-MM-DD] [--days N]` | Predict the next `N` game days (default 3; the first days from `--date`, default today ET, with unstarted games, within a week) and write `data/game_predictions_cache.json`, which the API serves. Needs `DATABASE_URL` and a trained model. |
| `.venv/bin/python scripts/archive_games.py` | Store finished games (yesterday + today) in PostgreSQL. `--date`, `--start/--end` or `--season 2025-26` to backfill. |

## Game archive

Finished games are stored in PostgreSQL for training a per-game model (`app/services/game_archive.py`).
The running backend archives each game in the background once `/api/games/today` sees it go final,
and catches up on games from the last 3 days at startup, every 24 hours, and at most hourly from that feed.
`scripts/archive_games.py` catches up on anything older and backfills past seasons.

To backfill a deployed server without running the script, set `ARCHIVE_BACKFILL_START=YYYY-MM-DD`
(e.g. `2026-10-01`) and restart: the startup catch-up then reaches back to that date. Stored games are
skipped, so it is safe to leave set, but each restart re-checks every day since then.

| Table / view | One row per |
|---|---|
| `games` | game: date, teams, final and per-quarter score, overtime, venue, attendance, officials, closing spread/total/moneylines |
| `team_game_stats` | team per game: shooting, rebounds, turnovers, fouls, points in the paint / off turnovers / fast break, largest lead |
| `player_game_stats` | player per game: full box score, minutes, starter, DNP and reason, ejection |
| `game_raw_summaries` | game: trimmed ESPN JSON incl. play-by-play, for extracting new features later |
| `player_game_features` (view) | played game, plus rest days, back-to-back, and last-5 / last-10 / season-to-date averages from *earlier* games only |

`GET /api/players/<id>/games?limit=10` serves a player's latest-season game log with last-5 / last-10 /
season averages. The limit defaults to 10 and is clamped to 200; the player popup requests 200 so its
**Game Log** tab can show the full season.

## Player IDs

Every player is identified by their **NBA.com person ID** (LeBron James = 2544) in the season data,
API responses, predictions, live box scores (`personId`; ESPN's ID is kept as `espnId`) and the game
archive (`nba_player_id`). `app/utils/player_ids.py` resolves names using the NBA.com IDs in the
multi-season data first, then `nba_api`'s bundled player list. Names it cannot resolve get a stable
fallback ID of 900,000,000 or more; add a spelling to `NAME_ALIASES` to fix one.

## Model tests

The backend (API routes, the ML model in `app/ml/nba_ai_system.py`, and the scraper features it
depends on) is covered by offline `unittest` suites in `tests/`. They use small synthetic datasets and a small XGBoost
model, so they need no network access, never touch the real `.pkl` files, and the
whole set finishes in about a second.

Run everything from `backend/` with the virtual environment's Python:

```bash
.venv/bin/python -m unittest discover -s tests -t .
```

Run a single suite, class or test:

```bash
.venv/bin/python -m unittest tests.test_model_evaluation
.venv/bin/python -m unittest tests.test_nba_ai_model.TrainingTests
.venv/bin/python -m unittest tests.test_nba_ai_model.TrainingTests.test_beats_naive_mean_baseline
```

Add `-v` to list each test as it runs. Add `-W ignore` to hide the expected
`RuntimeWarning`s from fixtures that leave a feature column empty.

| Suite | Tests | What it checks |
|---|---|---|
| `test_nba_ai_model.py` | 64 | Season-to-season training pairs: back-to-back seasons only, players matched across seasons, bad targets dropped. Feature preparation and that training and inference build identical feature vectors. Clamping predictions to valid ranges. Training learns a real signal, beats a mean baseline, and is deterministic. Improvement and PRA calculations, breakout and top-N rankings, single-player lookup. Save/load round-trips and rejection of outdated or corrupt model files. Startup and retraining flows (run in a temp folder). |
| `test_training_pipeline.py` | 18 | Offline acquisition/training/loading separation, scraper isolation, acquisition CLI behavior, alternate and default retraining outputs, missing-data errors, startup helpers, `NBA_MODEL_FILE` candidate models, and `save_model` creating missing model folders. |
| `test_model_evaluation.py` | 8 | The MAE evaluator itself: it never trains on the season it scores or any later season, 2025-26 is evaluated by default, MAE/RMSE/R²/baseline match a hand-checked example, percentages are reported in points, the JSON report shape is correct, CLI flags override hyperparameters, the model beats the "same as last season" baseline on learnable data, and production training uses every row. |
| `test_rookie_model.py` | 16 | The experimental rookie model in `experiments/rookies/`: features come from the final college season, players without college are kept and flagged, it never trains on the class it scores, a first-games update never sees the later games, and nothing in the API or the daily scripts imports it. |
| `test_scraper_features.py` | 16 | NBA.com feature enrichment, using mocked responses: name matching (accents, suffixes, garbled Basketball Reference names), last-10 averages, trends, std devs, consistency, height/weight, previous-season stats, and that unmatched players get missing values rather than made-up defaults. |
| `test_expanded_predictions.py` | 8 | The 10-stat prediction schema, prediction payloads, and the in-sample per-season report. |
| `test_predictions_cache.py` | 1 | The recommendations included in `predictions_cache.json`. |
| `test_weekly_pra.py` | 10 | Week's Best PRA: Monday–Sunday Eastern week bounds (including DST), only started games count, best single game wins, tie-breaks, preseason included, caching, and the `/api/stats/top-pra` response shape. |
| `test_player_names.py` | 5 | Repairing garbled accented names, idempotence, scraper output, and `scripts/repair_player_names.py` on temp copies. |
| `test_game_detail_api.py` | 3 | `/api/games/<id>` finds today's and upcoming games, and returns 404 for unknown ids. |
| `test_game_predictions.py` | 25 | Per-game serving: the view's rolling windows rebuilt for an unplayed game (no games on or after the slate), rosters (active, enough history, not ruled out), ruled-out players as missing minutes, spread per side, ESPN scoreboard parsing, the cache shape, PRA/fantasy/diffs, pick ranking, the rotation rule, NULL `did_not_play`, accuracy carry-over, reloading a rewritten cache, the stale flag, and the `/api/game-predictions` preview gate and `/api/game-recommendations` auth. |

API tests build the app with `create_app(load_data=False)`, so they need no data files,
model or database.

## Evaluating the model (MAE)

The unit tests check that the code is correct. `scripts/evaluate_model.py` measures how
accurate the model is, which is the number to optimize.

It runs a walk-forward backtest. For each of the last three seasons (2023-24,
2024-25 and 2025-26), it trains a fresh model with the current settings in
`_build_xgboost_model`, using only earlier seasons. It then predicts that season
and compares the predictions with what players actually did. This is the best
estimate of how accurate the model shown to users will be on 2026-27. The saved
`data/nba_ai_model.pkl` can't be scored this way, because it has already trained on
every past season.

Run from `backend/`:

```bash
.venv/bin/python scripts/evaluate_model.py --fast
.venv/bin/python scripts/evaluate_model.py
.venv/bin/python scripts/evaluate_model.py --fast --n-estimators 500 --max-depth 6 --learning-rate 0.05
.venv/bin/python scripts/evaluate_model.py --seasons 5
```

- `--fast` uses a small model (about a minute). Use it for quick iteration.
- With no flags it uses the production settings (every setting in `_build_xgboost_model`, including the objective and regularization). This takes about 20 seconds.
- `--n-estimators`, `--max-depth`, `--learning-rate`, `--subsample` and `--colsample-bytree` try other settings without editing code. They can be combined with `--fast`.
- `--seasons N` changes how many recent seasons are scored.
- `--data PATH` and `--output PATH` point at a different dataset or report location.

For each stat, and for each season plus the average, it prints:

- **MAE**: average miss. Percentages (`fg_pct`, `fg3_pct`, `ft_pct`) are in percentage points.
- **RMSE**: like MAE, but punishes big misses more.
- **R²**: how much of the variation the model explains (1 is perfect).
- **Naive MAE**: the MAE of simply predicting "same as last season".
- **Δ% vs naive**: how much better the model is than that baseline.

The **headline ratio** at the bottom is the average of MAE ÷ naive MAE across all
10 stats. Lower is better, and below 1 means the model beats "same as last season".
That is the single number to push down when tuning. When a setting improves it,
put that setting in `_build_xgboost_model` and run `scripts/retrain_nba_ai.py`, then `scripts/generate_predictions_cache.py`.

Set `NBA_MODEL_FILE=/path/to/candidate.pkl` to load a candidate model in the app
without replacing the production model. If that path does not exist, startup trains it
from the cached multi-season data; startup never scrapes.

The evaluator only reads `data/nba_multi_season_data.pkl` and never writes a pickle.
Each run also writes `data/model_evaluation_report.json`, which is git-ignored.

Note: `print_season_accuracies()` and the metrics printed during training are
in-sample, because they score seasons the model trained on. Use
`scripts/evaluate_model.py` for real accuracy.

## Per-game stat model

A second, separate model predicts a player's line for one game (points, rebounds,
assists, steals, blocks, turnovers, threes, minutes). It trains on the
`player_game_features` view of the game archive, so it runs only where the archive
database is available.

Absent players are read from the box score's did-not-play reason, as a stand-in for the
pre-game injury report. Coach's-decision DNPs are ignored because they are not known
before tip-off. When serving, the same numbers come from ESPN's injury report
(`app/services/injuries.py`): players listed Out or suspended count as absent.

| File | Role |
|---|---|
| `app/ml/game_features.py` | Feature and target columns; loads the view, team box scores and box-score appearances into one DataFrame. |
| `app/ml/game_context_features.py` | Team context computed in pandas: the team's offence and the opponent's defence over their previous 10 games, and the usual minutes of players sitting out. |
| `app/ml/game_architectures.py` | Registry of architectures: `hybrid` (default), `xgboost`, `xgboost_residual`, `random_forest`. |
| `app/ml/game_model.py` | `GameStatModel`: fit, predict, save and load, the same for every architecture. |
| `app/ml/game_model_evaluation.py` | Walk-forward evaluation by game date. |
| `app/ml/game_upcoming.py` | Feature rows for games not played yet (see below). |
| `app/services/game_predictions.py` | Builds the served cache; adds PRA, fantasy points and the "vs average" diffs per request and ranks the picks. |
| `app/api/routes/game_predictions.py` | `/api/game-predictions` and `/api/game-recommendations`. |

To switch architecture, pass `--arch` to either script or set `GAME_MODEL_ARCHITECTURE`
(default `hybrid`). `xgboost_residual` predicts the change from the player's last-10 average,
with recent form measured against his own season average, so high scorers are not pulled
towards the league mean. `hybrid` trains both boosters and takes pts, stl, blk and fg3m from
`xgboost_residual` and the other stats from `xgboost`, whichever was better in walk-forward evaluation. To add one, write a factory in `game_architectures.py` that returns
an unfitted estimator with scikit-learn's `fit(X, y)` / `predict(X)` and decorate it with
`@register("name")`. The scripts and the evaluation pick it up by name.

`scripts/evaluate_game_model.py` trains on the first half of the archive's game dates,
then walks through the second half in consecutive blocks, retraining before each block
on everything earlier. It prints MAE per stat for each architecture next to the naive
baseline (the player's average over the previous 10 games) and writes
`data/game_model_evaluation_report.json`, which is git-ignored.

### Serving per-game predictions

```
ESPN scoreboard (next 3 game days) ─┐
ESPN injury report (Out players) ───┼─> scripts/generate_game_predictions_cache.py
Postgres game archive ──────────────┘      app/ml/game_upcoming.py  (features)
                                           GameStatModel.predict()
                                                │
                              data/game_predictions_cache.json
                                                │
                    app/state.py ─> /api/game-predictions, /api/game-recommendations
                                                │
                    /predictions/games, /recommendations/games, home page section
```

Production cannot run the model (no archive, low memory), so it is run once a day and the
API reads the result, the same pattern as `predictions_cache.json`. The trade-off is
staleness: a lineup change after the run is not reflected until the next one.

Each run covers the next 3 game days, so a late or failed run still leaves the following
days on the site: the routes drop days that have passed (US Eastern) per request
(`game_predictions.upcoming()`). Every day is predicted from form as of the first one, since
the earlier games in the window have not been played; rest days and back-to-backs are
counted per game from the schedule. The run repeats daily, so a day is re-predicted with
fresher form as it gets closer.

`game_upcoming.py` rebuilds the `player_game_features` windows in pandas over everything
archived before the slate date, and reuses `add_context()` unchanged by giving each
upcoming game a placeholder team row and each ruled-out player a synthetic did-not-play
row. Rebuilding a past day this way (from earlier games only) matches the view's rows
feature for feature, so the model sees the same inputs it was trained on.

The model predicts each player on his own, as if he will play, but about 1 in 6 listed
players then sits. Added up, the raw lines gave a team 282 minutes and 124 points, when
teams really scored 112. So `game_predictions.balance_teams()` makes each team add up to a
240-minute game per request, after ruled-out players are dropped: it keeps the players with
the most projected minutes until they reach 260, then trims the rest of the excess, mostly
from the middle of the rotation. Because it runs per request, a late scratch brings the next
bench player back in. Checked against 258 played games (Nov 14 - Dec 26, 2026):

| | Before | After |
|---|---|---|
| Minutes per team (real: 241) | 282.4 | 239.9 |
| Points per team (real: 111.7) | 123.8 | 113.0 |
| Average miss on a team's score | 16.1 | 10.1 |
| Points MAE, same players | 4.65 | 4.60 |
| Minutes MAE, same players | 4.64 | 4.65 |

The trade-off is coverage: 7% of the players who then played lose their line, but only 2% of
those who played 15 minutes or more. `prerender.mjs` mirrors the function for the static pages.

A player is predicted if his latest league game was for one of the slate's teams within
the last 30 days, he played in at least one of that team's last 3 games, he has at least 5
archived games, and he is not ruled out. The "last 3 games" rule drops deep-bench players
the model was never trained on (it only sees games a player played): on 10 archived days
it kept 96% of the players who then played, and the share of predicted players who
actually played rose from 66% to 76%. The
recommendations' above/below-average lists skip players averaging under 15 minutes.

The daily GitHub Action runs `train_game_model.py` and this script only when the
repository has a `DATABASE_URL` secret (the trained model is git-ignored, so it is
retrained each run); without it, regenerate the cache locally and commit it. The evaluation
report is git-ignored too, so a run without it keeps the previous cache's accuracy numbers
(same architecture only).

The API re-reads the cache whenever the file changes, so no restart is needed, and flags
it `"stale": true` once its slate day (US Eastern) has passed. The pages then say so,
and the home page hides the player cards rather than showing old games as upcoming.
