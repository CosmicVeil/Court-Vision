# CourtVision

CourtVision is a full-stack NBA analytics platform for live scores, player and team statistics, standings, season projections, and next-game predictions. It combines a responsive React interface with a Flask API, PostgreSQL-backed accounts and game history, and two independently evaluated XGBoost prediction pipelines.

[Open the live site](https://courtvision.works) | [Read the backend and model documentation](backend/README.md) | [View the frontend design handoff](docs/frontend-redesign/README.md)

## What the site offers

- **Player database:** Search, filter, sort, and paginate current and historical player statistics. Switch between table and card views and open a player page for season averages, career history, game logs, injuries, and available projections. Signed-in users also see the player's next-game prediction and past games against that opponent, when the archive has them.
- **Live and historical games:** Follow today's slate, upcoming games, and past results. Game pages include status-aware scoreboards, period scoring, player box scores, leaders, fantasy points, venue information, and linked team pages.
- **Live Court:** Started games have a court view with a shot chart, play-by-play, the players on the floor, team stats, and a win probability chart. Before tip-off, the same tab previews the matchup with a predicted score, season stats, recent form, injuries, standings, and, for signed-in users, projected player lines. These estimates are simple formulas, not output of the XGBoost models: the live win probability uses the score and time left, and the predicted score uses what each team scores and allows plus home court.
- **Standings and team pages:** Browse both conferences for the current or a past season. Team pages cover the current season: roster, record, recent form, leaders, game results, and player statistics.
- **Season predictions:** Explore projected per-game averages for points, rebounds, assists, steals, blocks, turnovers, minutes, shooting percentages, and fantasy points.
- **Next-game predictions:** Review projected player lines for up to three upcoming NBA game days within the next week. Predictions incorporate recent form, opponent context, rest, schedule, betting lines, and known absences. When a team's projected minutes add up to more than the 240 in a regulation game, the API trims the end of the bench and scales the remaining players' minutes and stats down to fit.
- **Recommendations:** Compare projected leaders, breakout candidates, and players expected to finish above or below their recent averages.
- **Accounts and personalization:** Create an account to unlock full prediction data, save favourite players, and use FanDuel, DraftKings, Yahoo, ESPN, or custom fantasy scoring. Scoring uses six stats (points, rebounds, assists, steals, blocks, and turnovers), so the DraftKings, Yahoo, and ESPN presets are approximate, and season breakout recommendations always use FanDuel scoring. Favourites, scoring, and a custom home page order are saved to the account. You can reset a forgotten password by email or delete the account from the Profile page. Light and dark appearance work with or without an account.
- **Search and discovery:** Find any player from the home page and see live games, upcoming matchups, the week's best PRA performance, and model highlights.
- **Responsive and accessible UI:** The shared application shell supports keyboard navigation, visible focus states, reduced-motion preferences, responsive layouts, route-level metadata, canonical URLs, a generated sitemap, and prerendered versions of the home page and the main game and prediction pages for search engines.

Some prediction details and recommendation views require a free account. Public statistics, standings, games, team pages, and a limited prediction preview remain available without signing in.

## Project achievements

The following results are backed by locally generated evaluation reports (season: November 10, 2026; per-game: November 13, 2026) and test runs on December 30, 2026. Evaluation reports are git-ignored and can be regenerated using the commands below.

- **Two production prediction systems:** one forecasts a player's season-level per-game averages; the other forecasts eight statistics for an individual upcoming game.
- **Season model beats its baseline:** the latest walk-forward report evaluates 1,366 held-out player-seasons across 2023-24, 2024-25, and 2025-26. Its mean MAE ratio is `0.873`, or about **12.7% lower error** than predicting that every player repeats the previous season. It beats that baseline across all ten reported statistics.
- **Per-game model improves on recent form:** the `xgboost` architecture, the default at the time, was evaluated on 31,314 archived player-game rows across five chronological folds. Across 13,739 held-out examples per target, its headline MAE ratio is `0.930`, or about **7.0% lower error** than using each player's previous-ten-game average. This result predates the current `hybrid` default; see the [note below](#measured-strengths-against-reproducible-alternatives).
- **More than 1,500 automated checks:** the repository passes **772 backend tests** and **757 frontend tests**, covering API behavior, authentication, model safeguards, data leakage prevention, predictions, games, standings, teams, fantasy scoring, responsive behavior, accessibility, and SEO.
- **Automated data delivery:** a scheduled GitHub Actions workflow rebuilds the prediction caches every day. The season cache comes from the stored season datasets, and the per-game cache is rebuilt when the workflow has access to the PostgreSQL game archive. The running API archives finished games itself and calculates current-season averages from them.
- **Production deployment:** the React site is deployed at [courtvision.works](https://courtvision.works), with the Flask API hosted separately on Render and health-checked at `/healthz`.

Model results are snapshots, not guarantees. The evaluation scripts write their JSON reports to `backend/data/`. See the evaluation methodology in [backend/README.md](backend/README.md#evaluating-the-model-mae) before interpreting or comparing the numbers.

## How CourtVision compares

CourtVision combines two forecasting horizons in one application: season averages for longer-term player evaluation and individual game lines for upcoming matchups. Its strengths are inspectable model code, chronological evaluation, and projections connected to player history and configurable fantasy scoring.

### Comparison with existing products

Product descriptions were checked on November 16, 2026. This is a comparison of purpose and capabilities; CourtVision has not run a matched accuracy benchmark against these providers.

| Forecasting use case | Existing system | CourtVision's approach and strength |
|---|---|---|
| Season player projections | [FantasyPros consensus projections](https://www.fantasypros.com/nba/projections/avg-overall.php) provide average and total projections across common fantasy statistics, including games played. | CourtVision's season model predicts ten per-game statistics from historical season transitions. Its training and evaluation code can be inspected and rerun, and projections connect directly to season history, breakout comparisons, and custom fantasy scoring. It does not provide the same season-total or games-played forecasts. |
| Daily player and game forecasting | [Dunks & Threes](https://dunksandthrees.com/about/epm) combines player skill and impact estimates with expected minutes to produce game predictions, box score projections, and season simulations, updated nightly. | CourtVision's per-game model forecasts eight box score statistics using recent performance, matchup context, rest, and known absences, with a cache covering up to three upcoming game days. Users can compare projections with recent averages and inspect the feature pipeline. CourtVision focuses on player stat lines; it does not offer an equivalent player-impact rating or playoff simulation system. |


### Measured strengths against reproducible alternatives

The local reports provide direct comparisons on the same held-out examples. Mean absolute error (MAE) measures the average size of a prediction's miss; lower is better.

| CourtVision model | Comparison method | Recorded result |
|---|---|---|
| Season XGBoost (November 10, 2026) | Predict each player's previous-season averages again | Mean per-stat MAE ratio of **0.873** across ten targets, approximately **12.7% below baseline**. Points-per-game MAE is **2.316**, versus **2.534** for the baseline. |
| Per-game `xgboost` (November 13, 2026) | Predict each player's previous-ten-game averages | Mean per-stat MAE ratio of **0.930** across eight targets, approximately **7.0% below baseline**. Points MAE is **4.561**, versus **4.760** for the baseline. |
| Per-game `xgboost` (November 13, 2026) | CourtVision's Random Forest implementation on the same five chronological folds | XGBoost records a headline ratio of **0.930**, versus **0.986** for Random Forest, and lower MAE on each of the eight targets. This supports choosing XGBoost over Random Forest for this dataset and configuration. |

These improvements were measured on held-out data: 1,366 player-seasons for the season model and 13,739 player-games for the per-game model. Headline percentages represent the mean reduction in normalized MAE across targets. They describe performance against the named baselines, not a head-to-head benchmark against commercial providers.

The per-game numbers describe the plain `xgboost` architecture, not exactly what the site serves today. Since that report, the default became `hybrid`: it takes points, steals, blocks, and three-pointers made from an XGBoost model that predicts the change from a player's last-ten-game average, and the other four statistics from the plain model. Preseason games no longer count towards recent form, and the API now scales down teams whose projected minutes exceed 240. Run `scripts/evaluate_game_model.py` to compare the current architectures; it scores the model's raw output, before that adjustment.

See the [season evaluation](backend/app/ml/model_evaluation.py), [per-game evaluation](backend/app/ml/game_model_evaluation.py), and [model documentation](backend/README.md) for the implementation and reproduction steps.

## Technology stack

| Area | Technology |
|---|---|
| Frontend | React 19, React Router 7, Vite 7, JavaScript, CSS |
| Backend | Python, Flask, Gunicorn, Flask-CORS |
| Data and accounts | PostgreSQL, pandas, cached pickle and JSON artifacts |
| Email | Resend, for password reset links |
| Machine learning | XGBoost, scikit-learn, walk-forward evaluation |
| External data | ESPN, NBA.com, Basketball Reference |
| Deployment | Vercel or Netlify-compatible frontend, Render backend |
| Automation | GitHub Actions |
| Testing | Node's built-in test runner, Python `unittest` |

## How the data moves through the system

```text
NBA.com / Basketball Reference          ESPN finished games
              |                                  |
              v                                  v
       season datasets                PostgreSQL game archive ----------+
              |                                  |                      |
              v                                  v                      |
     season XGBoost model             per-game XGBoost model <--+       |
              |                                  |              |       |
              |                                  |     ESPN schedule,   |
              |                                  |     betting lines    |
              |                                  |     and injuries     |
              v                                  v                      v
   predictions_cache.json       game_predictions_cache.json      season averages,
              |                                  |               past games, form
              |                                  |                      |
              +----------------------------------+----------------------+
                                                 |
                                                 v
              ESPN live scores ------------> Flask API ------------> React UI
```

Production serves precomputed prediction caches so the web process does not need to train models or hold the full model pipeline in memory. The trade-off is that projections update on the cache schedule rather than after every source-data change.

The two caches behave differently:

- **Season predictions:** production loads `predictions_cache.json` once at startup. A local backend uses the full model instead, unless you set `LOW_MEMORY=true`. Restart the backend after retraining the model or rebuilding this cache.
- **Per-game predictions:** every environment serves `game_predictions_cache.json` and re-reads it when the file changes, without a restart. Before responding, the API drops past days, removes players who have since been ruled out, and adjusts team minutes. If every day in the cache has passed, it keeps the old games and marks them as stale.

## Repository structure

```text
Court-Vision/
|-- backend/
|   |-- app/
|   |   |-- api/routes/        Flask blueprints for auth, players, games, teams,
|   |   |                       standings, stats, predictions, profiles, and saved players
|   |   |-- ml/                Season and per-game models, features, and evaluation
|   |   |-- services/          Live data, injuries, standings, archives, recommendations, and email
|   |   |-- scraping/          Basketball Reference and NBA.com collection
|   |   |-- utils/             Player names and IDs, fantasy scoring, and rate limiting
|   |   `-- db.py              PostgreSQL account and saved-player storage
|   |-- data/                  Datasets, trained artifacts, caches, and evaluation reports
|   |-- scripts/               Scrape, train, evaluate, archive, and cache commands
|   |-- tests/                 Offline backend and model tests
|   `-- main.py                Development and Gunicorn entry point
|-- frontend/
|   |-- src/
|   |   |-- pages/             Route-level React views
|   |   |-- components/        Shared cards, filters, scoreboards, court view, and shell
|   |   |-- config/            API, prediction-stat, and SEO configuration
|   |   |-- hooks/             Shared React hooks for sessions, favourites, and live data
|   |   `-- utils/             Auth, fantasy, game, player, team, and UI helpers
|   |-- scripts/               Prerendering, crawlability check, and IndexNow submission
|   |-- tests/                 Frontend behavior and source-contract tests
|   `-- package.json
|-- docs/                      Frontend redesign briefs, design specs, and plans
|-- .github/workflows/         Tests, daily prediction refresh, and search engine notification
|-- start_app.sh               Combined macOS/Linux development launcher
`-- start_app.bat              Combined Windows development launcher
```

## Local development

### Prerequisites

- Node.js 20.19 or a newer 20.x release, or 22.12 or newer, as required by Vite 7
- Python 3.11 or newer
- PostgreSQL
- Git LFS for the trained season model (`backend/data/nba_ai_model.pkl`)
- On macOS, OpenMP support for XGBoost (`brew install libomp`); `start_app.sh` attempts this automatically when Homebrew is available

### 1. Clone and configure PostgreSQL

```bash
git clone https://github.com/CosmicVeil/Court-Vision.git
cd Court-Vision
git lfs pull

createdb courtvision
cp backend/.env.example backend/.env
```

The default configuration uses `postgresql:///courtvision`. Edit `backend/.env` when your PostgreSQL user, password, host, port, or database name differs. The application creates its required tables and game-archive view when it starts. The example file also sets `EMAIL_TO_CONSOLE=true`, which prints password reset emails to the backend's log instead of sending them, as long as `RESEND_API_KEY` is not set. Use it for local development only.

In Windows PowerShell, copy the file with `Copy-Item backend\.env.example backend\.env` instead, and use the password-based `DATABASE_URL` example in it.

A new database starts empty, and the backend only archives the last few days of games by itself. See [model evaluation and maintenance](#model-evaluation-and-maintenance) to load whole seasons.

### 2. Start both applications

On macOS or Linux:

```bash
./start_app.sh
```

On Windows:

```powershell
.\start_app.bat --install
```

The frontend runs at [http://localhost:5173](http://localhost:5173) and the API runs at [http://localhost:5001](http://localhost:5001). The macOS/Linux launcher installs missing dependencies on first use and stops both processes with `Ctrl+C`.

### 3. Run each service separately

Backend, on macOS or Linux:

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
python main.py
```

In Windows PowerShell, create the environment with `python -m venv .venv` and activate it with `.venv\Scripts\Activate.ps1`.

Frontend, in a second terminal:

```bash
cd frontend
npm install
npm run dev
```

The Vite development server proxies `/api` requests to the Flask server on port `5001`. Set `VITE_API_URL`, including the `/api` suffix, when the frontend should use a different API.

## Testing and quality checks

Frontend, from `frontend/`:

```bash
npm run lint
npm run build
npm test
```

Backend, from `backend/`:

```bash
.venv/bin/python -m unittest discover -s tests -t .
```

The automated tests use synthetic fixtures and mocked responses; they do not require network access or modify the production datasets. Build before testing the frontend: one test checks the built pages and is skipped without them.

The backend commands here and below use the macOS/Linux path. On Windows, replace `.venv/bin/python` with `.venv\Scripts\python.exe`.

`.github/workflows/tests.yml` runs all of the above on every pull request and every push to `main`, except the daily automated cache commit, which does not start it. It can also be started by hand from the Actions tab.

## Model evaluation and maintenance

From `backend/`:

```bash
# Walk-forward evaluation of the season model
.venv/bin/python scripts/evaluate_model.py

# Retrain the season model and rebuild its production cache
.venv/bin/python scripts/retrain_nba_ai.py
.venv/bin/python scripts/generate_predictions_cache.py

# Load past games into the archive first (uses the network and can take a while)
.venv/bin/python scripts/archive_games.py --season 2025-26
.venv/bin/python scripts/archive_games.py --season 2026-27

# Evaluate, train, and cache the per-game model; DATABASE_URL is required
.venv/bin/python scripts/evaluate_game_model.py
.venv/bin/python scripts/train_game_model.py --arch hybrid
.venv/bin/python scripts/generate_game_predictions_cache.py
```

`evaluate_model.py` uses the production settings; add `--fast` to try ideas with a smaller model. The per-game commands need the archived games, because a player must have at least five earlier games before a row is used. The backfill also fills in past games, team results, and current-season averages on a local site.

Walk-forward evaluation preserves chronology: every fold trains only on data earlier than the period it scores. This avoids future-data leakage and gives a more honest result than measuring a model on rows it has already seen.

For script options, endpoint access rules, database tables, feature construction, cache behavior, and detailed model methodology, see the [backend documentation](backend/README.md).

## Deployment

- `frontend/vercel.json` and `netlify.toml` provide single-page application rewrites for the React frontend and serve its prerendered pages.
- `npm run build` writes those pages from the prediction caches in `backend/data/`. Without those files the build still succeeds, but the pages get only a generic summary.
- `backend/render.yaml` defines the Render API, PostgreSQL database, production environment, and health check.
- `VITE_API_URL` selects the production API at frontend build time; `frontend/.env.production` holds the default.
- To deploy the frontend on another domain, also set `CORS_ORIGINS` on the API so browsers there may call it, and `SITE_URL` so password reset links point there. Canonical URLs, the sitemap, and IndexNow use the `SITE_URL` constant in `frontend/src/config/seo.js`.
- Render uses low-memory mode and serves precomputed prediction caches instead of loading the full season model.
- `.github/workflows/update_stats.yml` rebuilds and commits the prediction caches every day.
- `.github/workflows/indexnow.yml` sends the site's page URLs to IndexNow each day, so participating search engines know to re-crawl them.
- Password reset emails need `RESEND_API_KEY` on the API host. The other settings are described in the [backend documentation](backend/README.md#password-reset).

Do not commit `backend/.env` or any other credentials. Configure `DATABASE_URL` and deployment secrets in the hosting provider or GitHub Actions settings.

To report a security vulnerability, see [SECURITY.md](SECURITY.md). Please don't open a public issue.

## Data and prediction disclaimer

CourtVision is an independent analytics project and is not affiliated with the NBA, its teams, ESPN, NBA.com, or Basketball Reference. Statistics and predictions may be delayed, incomplete, or incorrect. The site is for informational and educational use and should not be treated as financial or betting advice.
