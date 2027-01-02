# CourtVision

CourtVision is a full-stack NBA analytics site for live scores, player and team statistics, standings, season projections, and next-game predictions. It pairs a React interface with a Flask API, PostgreSQL storage for accounts, favourites, the game archive and prediction history, and two separately evaluated machine-learning pipelines: an XGBoost season model and a hybrid XGBoost per-game model.

[Open the live site](https://courtvision.works) | [Read the backend and model documentation](backend/README.md) | [View the frontend design handoff](docs/frontend-redesign/README.md)

## What the site offers

- **Home page:** Signed-out visitors get an animated intro with player search. Signed-in users get a compact "Today in the NBA" summary with search instead. Both then see links to every feature and five sections: today's games with the week's best points-rebounds-assists line, favourites (signed in only), next-game projections, season leaders, and the season report card. A **Customize** panel lets you drag sections into a new order, with mouse, touch, or keyboard. You can also let the page put the areas you open most first, based on the last two weeks of visits kept on the device. A signed-in user's chosen order is saved to the account.
- **Games:** Today's slate, upcoming games, and past results. Before tip-off, a game page shows a **preview**: win predictor, season series, projected leaders and player projections, season team stats, each team's last five games, injuries, and standings. Once a game starts, **Live Court** shows an animated shot chart beside the play-by-play, the players on the court and game leaders, a win-probability chart, and team stat comparisons. Every game has a box score with period scoring.
- **Players:** Search, filter, sort, and page through current and historical player statistics in table or card view. A player page has tabs for current stats, game log, season predictions, next-game projections, and career history. The next-game tab also lists the player's last five games against his next opponent.
- **Standings and teams:** Both conferences with playoff and play-in seeding. Each team page shows the roster, team leaders, and games.
- **Season predictions:** Projected per-game points, rebounds, assists, steals, blocks, turnovers, minutes, shooting percentages, and fantasy points for every player, next to what he averages now.
- **Next-game predictions:** Projected lines for the next three NBA game days, built from recent form, opponent, rest, schedule, betting lines, and players ruled out. Each team's projections are scaled to a 240-minute game, so team totals stay realistic.
- **Recommendations:** Breakout candidates for points, rebounds, assists, PRA, and fantasy points, plus per-game picks of players projected to beat or fall short of their recent form.
- **Season report card:** The home page compares this season's predictions with the games played so far, against the baseline of each player repeating last season, and highlights the closest calls. It only appears once enough players have been scored.
- **Accounts:** Sign up, log in and return to the page you came from, reset a forgotten password by email, and delete the account and all its data. Favourites are stored on the account, so they follow you to every device. Choose light or dark appearance, and FanDuel, DraftKings, ESPN Points, Yahoo High Score, or custom fantasy scoring.
- **Search engines and accessibility:** Key pages are prerendered with real data for crawlers and visitors without JavaScript. The build generates a sitemap, JSON-LD, and `llms.txt`, and notifies search engines of changes through IndexNow. The interface supports keyboard navigation, visible focus states, reduced-motion preferences, and responsive layouts.

Statistics, games, standings, team pages, the report card, and a 12-player preview of each prediction list are public. A free account unlocks the full prediction lists, per-player predictions, recommendations and game picks, and favourites. The [privacy page](https://courtvision.works/privacy) describes what is stored and the one analytics tool (Google Analytics) the site uses.

## Project achievements

The model results below come from locally generated evaluation reports: the season model on November 10, 2026, and the per-game model on December 29, 2026. The reports are git-ignored; the commands to regenerate them are under [Model evaluation and maintenance](#model-evaluation-and-maintenance).

- **Two production prediction systems:** one forecasts a player's season per-game averages; the other forecasts eight statistics for each upcoming game.
- **Season model beats its baseline:** the walk-forward report scores 1,366 held-out player-seasons across 2023-24, 2024-25, and 2025-26. Its mean MAE ratio is `0.873`, about **12.7% lower error** than predicting that every player repeats the previous season, and it beats that baseline on all ten statistics.
- **Per-game model improves on recent form:** the default `hybrid` architecture was evaluated on 35,260 archived player-games (October 21, 2025 to December 27, 2026) across five chronological folds. On 15,809 held-out games per statistic, its headline MAE ratio is `0.949`, about **5.1% lower error** than each player's previous-ten-game average, and it beats that baseline on all eight statistics.
- **Realistic team totals:** scaling each team's projections to 240 minutes cut the average miss on a team's score from 16.1 to 10.1 points across 258 games, while points MAE for the same players moved from 4.65 to 4.60.
- **Automated checks:** the repository has **785 backend tests** and **756 frontend tests**, covering API behavior, authentication, password reset, model safeguards, data-leakage prevention, predictions, games, standings, teams, fantasy scoring, the home page, responsive behavior, accessibility, and SEO.
- **Automated data delivery:** a daily GitHub Actions workflow refreshes season statistics and prediction caches. It retrains and rebuilds the per-game cache when it has access to the PostgreSQL game archive. A second daily workflow submits changed pages to IndexNow.
- **Production deployment:** the React site is deployed at [courtvision.works](https://courtvision.works) on Netlify, and the Flask API runs on Render with a health check at `/healthz`.

Model results are snapshots, not guarantees. See the evaluation methodology in [backend/README.md](backend/README.md#evaluating-the-model-mae) before interpreting or comparing the numbers.

## How CourtVision compares

CourtVision combines two forecasting horizons in one application: season averages for longer-term player evaluation and individual game lines for upcoming matchups. Its strengths are inspectable model code, chronological evaluation, a public record of how this season's predictions are doing, and projections connected to player history and configurable fantasy scoring.

### Comparison with existing products

Product descriptions were checked on November 16, 2026. This is a comparison of purpose and capabilities; CourtVision has not run a matched accuracy benchmark against these providers.

| Forecasting use case | Existing system | CourtVision's approach and strength |
|---|---|---|
| Season player projections | [FantasyPros consensus projections](https://www.fantasypros.com/nba/projections/avg-overall.php) provide average and total projections across common fantasy statistics, including games played. | CourtVision's season model predicts ten per-game statistics from historical season transitions. Its training and evaluation code can be inspected and rerun, and projections connect directly to season history, breakout comparisons, and custom fantasy scoring. It does not provide the same season-total or games-played forecasts. |
| Daily player and game forecasting | [Dunks & Threes](https://dunksandthrees.com/about/epm) combines player skill and impact estimates with expected minutes to produce game predictions, box score projections, and season simulations, updated nightly. | CourtVision's per-game model forecasts eight box score statistics using recent performance, matchup context, rest, and known absences, with a cache covering the next three game days and team totals balanced to 240 minutes. Users can compare projections with recent averages and past games against the same opponent, and inspect the feature pipeline. CourtVision focuses on player stat lines; it does not offer an equivalent player-impact rating or playoff simulation system. |

### Measured strengths against reproducible alternatives

The local reports compare methods on the same held-out examples. Mean absolute error (MAE) measures the average size of a prediction's miss; lower is better.

| CourtVision model | Comparison method | Recorded result |
|---|---|---|
| Season XGBoost | Predict each player's previous-season averages again | Mean per-stat MAE ratio of **0.873** across ten targets, about **12.7% below baseline**. Points-per-game MAE is **2.316**, versus **2.534** for the baseline. |
| Per-game hybrid | Predict each player's previous-ten-game averages | Mean per-stat MAE ratio of **0.949** across eight targets, about **5.1% below baseline**. Points MAE is **4.582**, versus **4.768** for the baseline. |
| Per-game hybrid | CourtVision's other architectures on the same five chronological folds | The hybrid records **0.949**, versus **0.953** for plain XGBoost, **0.953** for residual XGBoost, and **0.986** for Random Forest. It combines the two XGBoost variants, taking each statistic from the one that did better in evaluation. |

These improvements were measured on held-out data: 1,366 player-seasons for the season model and 15,809 player-games for the per-game model. Headline percentages are the mean reduction in normalized MAE across targets. They describe performance against the named baselines, not a head-to-head benchmark against commercial providers.

See the [season evaluation](backend/app/ml/model_evaluation.py), [per-game evaluation](backend/app/ml/game_model_evaluation.py), and [model documentation](backend/README.md) for the implementation and reproduction steps.

## Technology stack

| Area | Technology |
|---|---|
| Frontend | React 19, React Router 7, Vite 7, JavaScript, CSS |
| Backend | Python, Flask, Gunicorn, Flask-CORS |
| Data and accounts | PostgreSQL, pandas, cached pickle and JSON artifacts |
| Machine learning | XGBoost, scikit-learn, walk-forward evaluation |
| External data | ESPN, NBA.com, Basketball Reference |
| Email and analytics | Resend (password reset email), Google Analytics |
| Deployment | Netlify frontend (a `vercel.json` is also provided), Render backend |
| Automation | GitHub Actions |
| Testing | Node's built-in test runner, Python `unittest` |

## How the data moves through the system

```text
NBA.com / Basketball Reference ----> season datasets ----> season XGBoost model
                                               |                    |
                                               |                    v
                                               |           predictions_cache.json
                                               v                    |
ESPN schedule, scores and injuries ----> PostgreSQL game archive    |
                                               |                    |
                                               v                    |
                                      per-game hybrid model         |
                                               |                    |
                                               v                    v
                                      game_predictions_cache.json -> Flask API -> React UI
                                                                        |
                                    PostgreSQL prediction log <---------+
                                    (season report card)
```

Production serves precomputed prediction caches so the web process does not need to train models or hold the full model pipeline in memory. The trade-off is that projections update on the cache schedule rather than after every source-data change. Live scores, play-by-play, and injuries come from ESPN when a page asks for them. The API logs each new set of season predictions once, so the report card always scores the predictions that were actually published.

## Repository structure

```text
CourtVision/
|-- backend/
|   |-- app/
|   |   |-- api/routes/        Flask blueprints for auth, players, games, teams, standings,
|   |   |                       predictions, game predictions, profile, saved players, health
|   |   |-- ml/                Season and per-game models, features, and evaluation
|   |   |-- services/          Live games, injuries, standings, game archive, game predictions,
|   |   |                       prediction accuracy, recommendations, email, password reset
|   |   |-- scraping/          Basketball Reference and NBA.com collection
|   |   `-- db.py              PostgreSQL accounts, saved players, and preferences
|   |-- data/                  Datasets, trained artifacts, caches, and evaluation reports
|   |-- experiments/rookies/   Experimental rookie model (not used by the site)
|   |-- scripts/               Scrape, train, evaluate, archive, cache, and accuracy commands
|   |-- tests/                 Offline backend and model tests
|   `-- main.py                Development and Gunicorn entry point
|-- frontend/
|   |-- public/                robots.txt, llms.txt, images
|   |-- scripts/               Prerendering, crawlability check, and IndexNow submission
|   |-- src/
|   |   |-- pages/             Route-level React views
|   |   |-- components/        Shared cards, scoreboards, Live Court, home sections, and shell
|   |   |-- config/            API, prediction-stat, and SEO configuration
|   |   `-- utils/             Auth, fantasy, game, player, team, and UI helpers
|   |-- tests/                 Frontend behavior and source-contract tests
|   `-- package.json
|-- docs/                      Frontend redesign briefs and reference material
|-- .github/workflows/         Daily statistics and prediction refresh, daily IndexNow
|-- .ai-workflow/              Local Claude plan-and-code, Codex review pipeline
|-- netlify.toml               Frontend build, prerendered routes, and headers
|-- start_app.sh               Combined macOS/Linux development launcher
`-- start_app.bat              Combined Windows development launcher
```

## Local development

### Prerequisites

- Node.js 20.19 or newer, as required by Vite 7
- Python 3.11 or newer
- PostgreSQL
- Git LFS for the tracked model and dataset artifacts
- On macOS, OpenMP support for XGBoost (`brew install libomp`); `start_app.sh` attempts this automatically when Homebrew is available

### 1. Clone and configure PostgreSQL

```bash
git clone https://github.com/CosmicVeil/Court-Vision.git
cd Court-Vision
git lfs pull

createdb courtvision
cp backend/.env.example backend/.env
```

The default configuration uses `postgresql:///courtvision`. Edit `backend/.env` when your PostgreSQL user, password, host, port, or database name differs. The application creates its required tables and game-archive view when it starts.

The example file sets `EMAIL_TO_CONSOLE=true`, which prints password reset emails, link included, to the backend log instead of sending them. Never set it on a deployed server. To send real email, set `RESEND_API_KEY` instead.

### 2. Start both applications

On macOS or Linux:

```bash
./start_app.sh
```

On Windows:

```bat
start_app.bat --install
```

The frontend runs at [http://localhost:5173](http://localhost:5173) and the API runs at [http://localhost:5001](http://localhost:5001). The macOS/Linux launcher installs missing dependencies on first use and stops both processes with `Ctrl+C`.

### 3. Run each service separately

Backend:

```bash
cd backend
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
python main.py
```

On Windows, activate the environment with `.venv\Scripts\Activate.ps1`.

Frontend, in a second terminal:

```bash
cd frontend
npm install
npm run dev
```

The Vite development server proxies `/api` requests to the Flask server on port `5001`. Set `VITE_API_URL` when the frontend should use a different API origin.

## Testing and quality checks

Frontend, from `frontend/`:

```bash
npm test
npm run lint
npm run build              # Vite build, then prerendering
npm run check:crawlable    # after a build: checks the prerendered pages
```

Backend, from `backend/`:

```bash
.venv/bin/python -m unittest discover -s tests -t .
```

The automated tests use synthetic fixtures and mocked responses; they do not require network access or modify the production datasets.

## Model evaluation and maintenance

From `backend/`:

```bash
# Walk-forward evaluation of the season model
.venv/bin/python scripts/evaluate_model.py --fast

# Retrain the season model and rebuild its production cache
.venv/bin/python scripts/retrain_nba_ai.py
.venv/bin/python scripts/generate_predictions_cache.py

# Evaluate, train, and cache the per-game model; DATABASE_URL is required
.venv/bin/python scripts/evaluate_game_model.py
.venv/bin/python scripts/train_game_model.py --arch hybrid
.venv/bin/python scripts/generate_game_predictions_cache.py

# Compare this season's logged predictions with the games played; DATABASE_URL is required
.venv/bin/python scripts/accuracy_report.py
```

Walk-forward evaluation preserves chronology: every fold trains only on data earlier than the period it scores. This avoids future-data leakage and gives a more honest result than measuring a model on rows it has already seen.

For script options, endpoint access rules, database tables, feature construction, cache behavior, and detailed model methodology, see the [backend documentation](backend/README.md). The experimental rookie model, which predicts a player's first NBA season from college statistics, has its own [README](backend/experiments/rookies/README.md).

## Deployment

- `netlify.toml` builds the frontend, serves the prerendered pages at their canonical URLs, falls back to the single-page app for every other route, and skips builds when nothing the build reads has changed. `frontend/vercel.json` provides equivalent rewrites for Vercel.
- `backend/render.yaml` defines the Render API, PostgreSQL database, production environment, health check, keepalive, and the `RESEND_API_KEY` used for password reset email.
- `VITE_API_URL` selects the production API origin at frontend build time.
- Render uses low-memory mode and serves precomputed prediction caches instead of loading the full season model.
- `.github/workflows/update_stats.yml` refreshes the data and caches daily at 08:00 UTC, and `.github/workflows/indexnow.yml` notifies search engines at 10:00 UTC.

Do not commit `backend/.env` or any other credentials. Configure `DATABASE_URL`, `RESEND_API_KEY`, and other secrets in the hosting provider or GitHub Actions settings.

To report a security vulnerability, see [SECURITY.md](SECURITY.md). Please don't open a public issue.

## Data and prediction disclaimer

CourtVision is an independent analytics project and is not affiliated with the NBA, its teams, ESPN, NBA.com, or Basketball Reference. Statistics and predictions may be delayed, incomplete, or incorrect. The site is for informational and educational use and should not be treated as financial or betting advice.
