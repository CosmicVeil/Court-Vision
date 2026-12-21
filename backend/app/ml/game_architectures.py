"""Swappable model architectures for the per-game stat model.

An architecture is a zero-argument factory returning an unfitted estimator that follows
scikit-learn's contract: fit(X, y) and predict(X), with X of shape (rows, features) that
may contain NaN and y of shape (rows, targets). Each architecture owns whatever
preprocessing it needs (for example imputing NaN), so the rest of the code can treat
them all the same.

To add one, write a factory and decorate it with @register("name"). Nothing else changes:
GameStatModel, the evaluation and both scripts look architectures up by name.
"""
import os
from typing import Callable, Dict, List

import numpy as np
from sklearn.ensemble import RandomForestRegressor
from sklearn.impute import SimpleImputer
from sklearn.multioutput import MultiOutputRegressor
from sklearn.pipeline import make_pipeline
from xgboost import XGBRegressor

from app import config
from app.ml.game_features import FEATURE_COLUMNS, TARGET_COLUMNS, TARGETS

ARCHITECTURES: Dict[str, Callable] = {}


def register(name: str):
    def decorator(factory: Callable) -> Callable:
        if name in ARCHITECTURES:
            raise ValueError(f"Architecture {name!r} is already registered")
        ARCHITECTURES[name] = factory
        return factory
    return decorator


def available() -> List[str]:
    return sorted(ARCHITECTURES)


def default_architecture() -> str:
    return os.environ.get(config.GAME_MODEL_ARCHITECTURE_ENV) or config.DEFAULT_GAME_MODEL_ARCHITECTURE


def build(name: str):
    """Return a fresh, unfitted estimator for the named architecture."""
    try:
        factory = ARCHITECTURES[name]
    except KeyError:
        raise ValueError(
            f"Unknown architecture {name!r}; available: {', '.join(available())}"
        ) from None
    return factory()


@register("xgboost")
def _xgboost():
    # Gradient boosting: trees are built one after another, each correcting the errors of
    # the ones before. Handles NaN natively. One booster per target stat.
    return MultiOutputRegressor(XGBRegressor(
        n_estimators=300,
        max_depth=4,
        learning_rate=0.05,
        subsample=0.8,
        colsample_bytree=0.8,
        objective='reg:absoluteerror',
        random_state=42,
        n_jobs=1,
    ))


# Each target's season-average column, where there is one.
SEASON_AVERAGES = {"pts": "pts_season_avg", "reb": "reb_season_avg",
                   "ast": "ast_season_avg", "minutes": "min_season_avg"}
_FORM_STEMS = ("pts", "reb", "ast", "min")
_SHOT_COLUMNS = ("fg3m_last10", "fga_last10", "fta_last10")


def form_deviations(X):
    """Re-express recent form relative to the player's own level, for the residual model.

    pts/reb/ast/min last-5 and last-10 averages become deviations from that stat's season
    average, and the last-10 shot volumes become shares of last-10 points. A star scoring at
    his usual level then looks like "no streak" instead of "unusually high numbers", so the
    model regresses players towards their own average rather than the league's.
    """
    X = np.array(X, dtype=float)
    index = FEATURE_COLUMNS.index
    points = X[:, index("pts_last10")].copy()
    for stem in _FORM_STEMS:
        season = X[:, index(f"{stem}_season_avg")]
        for window in ("last5", "last10"):
            X[:, index(f"{stem}_{window}")] -= season
    with np.errstate(divide="ignore", invalid="ignore"):
        for column in _SHOT_COLUMNS:
            X[:, index(column)] = np.where(points > 0, X[:, index(column)] / points, np.nan)
    return X


class ResidualRegressor:
    """Wrap an estimator so it learns the change from the player's last-10 average.

    The inner estimator is trained on y - last10 instead of y, and predict() adds the
    last-10 average back. Each target's baseline column is already one of the features,
    so the baseline is read straight out of the raw X. A missing baseline falls back to that
    stat's training mean. `transform`, if given, reshapes X before the inner estimator sees it.
    """

    def __init__(self, estimator, transform=None):
        self.estimator = estimator
        self.transform = transform
        self.baseline_index = [FEATURE_COLUMNS.index(TARGETS[target]) for target in TARGET_COLUMNS]

    def _baseline(self, X):
        baseline = np.asarray(X, dtype=float)[:, self.baseline_index]
        return np.where(np.isnan(baseline), self.fallback, baseline)

    def _inputs(self, X):
        return self.transform(X) if self.transform else X

    def fit(self, X, y):
        y = np.asarray(y, dtype=float)
        self.fallback = np.mean(y, axis=0)
        self.estimator.fit(self._inputs(X), y - self._baseline(X))
        return self

    def predict(self, X):
        return self._baseline(X) + self.estimator.predict(self._inputs(X))


class PerTargetRegressor:
    """One estimator per target column, built by factory(target), so each can differ."""

    def __init__(self, factory):
        self.factory = factory

    def fit(self, X, y):
        y = np.asarray(y, dtype=float)
        self.estimators_ = [self.factory(target).fit(X, y[:, column])
                            for column, target in enumerate(TARGET_COLUMNS)]
        return self

    def predict(self, X):
        return np.column_stack([estimator.predict(X) for estimator in self.estimators_])


def _residual_booster(target):
    # Monotone: with the streak (form_deviations) held fixed, a higher season average may not
    # lower the adjustment, i.e. better players never regress harder than worse ones.
    monotone = [0] * len(FEATURE_COLUMNS)
    if target in SEASON_AVERAGES:
        monotone[FEATURE_COLUMNS.index(SEASON_AVERAGES[target])] = 1
    return XGBRegressor(
        # Slow learning and a large minimum leaf weight keep adjustments small where data is
        # thin (stars): a handful of rows cannot move a prediction far from the baseline.
        n_estimators=600,
        max_depth=4,
        learning_rate=0.02,
        min_child_weight=50,
        subsample=0.8,
        colsample_bytree=0.8,
        objective='reg:absoluteerror',
        monotone_constraints=tuple(monotone),
        random_state=42,
        n_jobs=1,
    )


@register("xgboost_residual")
def _xgboost_residual():
    # Boosting on the change from the player's recent average, with form measured against his
    # own season average, so stars are not dragged towards the league mean.
    return ResidualRegressor(PerTargetRegressor(_residual_booster), transform=form_deviations)


class StatPicker:
    """Fit two models and take each target column from whichever is better at that stat.

    Not an average: the residual model's per-stat advantage is mostly in removing a bias for
    high scorers, and averaging would bring half of that bias back.
    """

    def __init__(self, normal, residual, residual_targets):
        self.normal = normal
        self.residual = residual
        self.use_residual = np.array([target in residual_targets for target in TARGET_COLUMNS])

    def fit(self, X, y):
        self.normal.fit(X, y)
        self.residual.fit(X, y)
        return self

    def predict(self, X):
        return np.where(self.use_residual, self.residual.predict(X), self.normal.predict(X))


# Stats where xgboost_residual beat xgboost in walk-forward evaluation (chosen on earlier folds,
# stable across all of them). The plain model keeps reb, ast, tov and minutes.
HYBRID_RESIDUAL_TARGETS = ("pts", "stl", "blk", "fg3m")


@register("hybrid")
def _hybrid():
    # Both boosters, each answering for the stats it predicts best.
    return StatPicker(_xgboost(), _xgboost_residual(), HYBRID_RESIDUAL_TARGETS)


@register("random_forest")
def _random_forest():
    # Bagging: deep trees are grown independently on random samples of rows and features,
    # then averaged. Older scikit-learn forests reject NaN, so missing values (no betting
    # line, short history) are filled with the training median first. One forest per
    # target stat, so points do not dominate the splits for blocks or steals.
    return make_pipeline(
        SimpleImputer(strategy="median", keep_empty_features=True),
        MultiOutputRegressor(RandomForestRegressor(
            n_estimators=200,
            min_samples_leaf=20,
            max_features=0.5,
            max_samples=0.5,
            random_state=42,
            n_jobs=-1,
        )),
    )
