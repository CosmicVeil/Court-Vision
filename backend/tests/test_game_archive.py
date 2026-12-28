import unittest
from datetime import date, datetime, timezone
from unittest.mock import MagicMock, Mock, call, patch

import app.services.game_archive as game_archive
from app import create_app
from app.api.routes import games as games_routes
from app.api.routes import players as players_routes

KEYS = ["minutes", "points", "fieldGoalsMade-fieldGoalsAttempted",
        "threePointFieldGoalsMade-threePointFieldGoalsAttempted", "freeThrowsMade-freeThrowsAttempted",
        "rebounds", "assists", "turnovers", "steals", "blocks", "offensiveRebounds",
        "defensiveRebounds", "fouls", "plusMinus"]


def athlete(pid, name, stats, starter=False, dnp=False, reason=""):
    return {"athlete": {"id": str(pid), "displayName": name, "jersey": "1", "position": {"abbreviation": "G"}},
            "starter": starter, "didNotPlay": dnp, "reason": reason, "ejected": False, "stats": stats}


def summary(completed=True):
    return {
        "header": {
            "id": "401", "season": {"year": 2026, "type": 2},
            "competitions": [{
                "date": "2026-03-11T02:30Z", "neutralSite": False,
                "status": {"type": {"completed": completed}},
                "competitors": [
                    {"id": "13", "homeAway": "home", "winner": True, "score": "120",
                     "team": {"abbreviation": "LAL"}, "record": [{"summary": "40-25"}],
                     "linescores": [{"displayValue": "30"}] * 4},
                    {"id": "9", "homeAway": "away", "winner": False, "score": "110",
                     "team": {"abbreviation": "GS"}, "record": [{"summary": "33-31"}],
                     "linescores": [{"displayValue": "25"}] * 4 + [{"displayValue": "10"}]},
                ],
            }],
        },
        "gameInfo": {"attendance": 18997, "venue": {"fullName": "Crypto.com Arena", "address": {"city": "Los Angeles"}},
                     "officials": [{"displayName": "Ref One"}]},
        "pickcenter": [{"spread": -2.5, "overUnder": 229.5,
                        "homeTeamOdds": {"moneyLine": -140}, "awayTeamOdds": {"moneyLine": 120}}],
        "boxscore": {
            "teams": [{"homeAway": "home", "statistics": [
                {"name": "fieldGoalsMade-fieldGoalsAttempted", "displayValue": "45-90"},
                {"name": "offensiveRebounds", "displayValue": "12"},
                {"name": "pointsInPaint", "displayValue": "58"}]}],
            "players": [
                {"team": {"id": "13", "abbreviation": "LAL"}, "statistics": [{"keys": KEYS, "athletes": [
                    athlete(1, "Luka Dončić", ["38", "35", "12-24", "4-10", "7-8", "9", "11", "4", "2", "0", "1", "8", "3", "+12"], starter=True),
                    athlete(2, "Bench Guy", [], dnp=True, reason="COACH'S DECISION"),
                ]}]},
                {"team": {"id": "9", "abbreviation": "GS"}, "statistics": [{"keys": KEYS, "athletes": [
                    athlete(3, "Stephen Curry", ["36:30", "30", "10-20", "6-12", "4-4", "5", "6", "3", "1", "0", "0", "5", "2", "-8"], starter=True),
                ]}]},
            ],
        },
    }


class ParseSummaryTests(unittest.TestCase):
    def test_not_final_returns_none(self):
        self.assertIsNone(game_archive.parse_summary(summary(completed=False)))

    def test_game_row(self):
        game = game_archive.parse_summary(summary())["game"]
        self.assertEqual(game["game_id"], "401")
        self.assertEqual(game["season_label"], "2025-26")
        self.assertEqual(game["game_date"], date(2026, 3, 10))  # 02:30Z is the previous evening in ET
        self.assertEqual((game["home_team"], game["away_team"]), ("LAL", "GSW"))
        self.assertEqual(game["away_periods"], [25, 25, 25, 25, 10])
        self.assertEqual(game["num_periods"], 5)
        self.assertEqual((game["spread"], game["home_moneyline"], game["away_moneyline"]), (-2.5, -140, 120))
        self.assertEqual(game["officials"], ["Ref One"])

    def test_team_row(self):
        team = game_archive.parse_summary(summary())["teams"][0]
        self.assertEqual((team["team"], team["opponent"], team["is_home"], team["won"]), ("LAL", "GSW", True, True))
        self.assertEqual((team["fgm"], team["fga"], team["oreb"], team["paint_pts"]), (45, 90, 12, 58))

    def test_player_rows(self):
        players = {p["player_name"]: p for p in game_archive.parse_summary(summary())["players"]}
        luka = players["Luka Dončić"]
        self.assertEqual(luka["player_key"], "luka doncic")
        self.assertEqual(luka["nba_player_id"], 1629029)
        self.assertEqual(luka["espn_player_id"], 1)
        self.assertEqual((luka["team"], luka["opponent"], luka["is_home"], luka["starter"]), ("LAL", "GSW", True, True))
        self.assertEqual((luka["minutes"], luka["pts"], luka["fg3m"], luka["fg3a"], luka["oreb"], luka["dreb"], luka["pf"], luka["plus_minus"]),
                         (38.0, 35, 4, 10, 1, 8, 3, 12))
        self.assertEqual(players["Stephen Curry"]["minutes"], 36.5)
        self.assertEqual(players["Stephen Curry"]["plus_minus"], -8)
        bench = players["Bench Guy"]
        self.assertTrue(bench["did_not_play"])
        self.assertEqual(bench["dnp_reason"], "COACH'S DECISION")
        self.assertIsNone(bench["pts"])


class EspnSeasonTypeTest(unittest.TestCase):
    def test_display_names_map_to_season_types(self):
        cases = [
            ("2024-25 Preseason", 1),
            ("2024-25 Regular Season", 2),
            ("2024-25 Postseason", 3),
            ("2024-25 Playoffs", 3),
            ("2024-25 Play-In Tournament", 5),
            ("2024-25 Postseason Play-In", 5),
            ("2024-25 Playoff Play-In", 5),
            (None, 2),
            ("", 2),
            ("2024-25 All-Star", 2),
        ]
        for display_name, expected in cases:
            with self.subTest(display_name=display_name):
                self.assertEqual(game_archive._espn_season_type(display_name), expected)


class EspnAthleteGamelogTest(unittest.TestCase):
    def setUp(self):
        game_archive._espn_athlete_cache.clear()
        self.addCleanup(game_archive._espn_athlete_cache.clear)

    def test_season_types_use_display_names_without_ids(self):
        entries = [
            ("401", "2024-25 Postseason"),
            ("402", "2024-25 Regular Season"),
            ("403", "2024-25 Preseason"),
            ("404", "2024-25 Play-In Tournament"),
            ("405", None),
        ]
        payload = {
            "labels": ["MIN", "FG", "3PT", "FT", "REB", "AST", "BLK", "STL", "PF", "TO", "PTS"],
            "events": {
                eid: {"gameDate": "2025-04-20T19:00Z", "opponent": {"abbreviation": "BOS"},
                      "atVs": "vs", "gameResult": "W", "score": "110-100"}
                for eid, _ in entries
            },
            "seasonTypes": [
                {**({"displayName": name} if name is not None else {}),
                 "categories": [{"events": [{"eventId": eid,
                                             "stats": ["30", "8-16", "2-5", "4-4", "6", "7", "1", "2", "3", "2", "22"]}]}]}
                for eid, name in entries
            ],
        }
        with patch.object(game_archive.requests, "get", return_value=Mock(status_code=200, json=lambda: payload)) as get:
            result = game_archive._fetch_espn_athlete_gamelog(123, 2025)
        self.assertEqual({g["game_id"]: g["season_type"] for g in result},
                         {"401": 3, "402": 2, "403": 1, "404": 5, "405": 2})
        get.assert_called_once()


class EmptyConnection:
    def execute(self, *args):
        return self

    def fetchall(self):
        return []

    def close(self):
        pass


class GameLogFantasyTests(unittest.TestCase):
    """Each played game gets FanDuel fantasy points (fpts); DNPs get None and averages skip them."""

    @staticmethod
    def row(game_id, day, **stats):
        return {**dict.fromkeys(game_archive._LOG_FIELDS), "game_id": game_id,
                "game_date": date(2020, 1, day), "team": "GSW", "opponent": "BOS", "is_home": True,
                "home_score": 110, "away_score": 100, "season_type": 2, "did_not_play": False, **stats}

    def test_db_games_carry_fpts_and_averages(self):
        rows = [
            # 30 + 1.2*10 + 1.5*5 + 3*2 + 3*1 - 4 = 54.5
            self.row("403", 3, pts=30, reb=10, ast=5, stl=2, blk=1, tov=4),
            self.row("402", 2, did_not_play=True, dnp_reason="Rest"),
            # 10 + 1.2*4 + 1.5*1 - 1 = 15.3 (stl/blk missing count as 0)
            self.row("401", 1, pts=10, reb=4, ast=1, tov=1),
        ]

        class Connection(EmptyConnection):
            def fetchall(self):
                return rows

        result = game_archive.player_game_log(Connection(), 202691, season="2019-2020")
        self.assertEqual([g["fpts"] for g in result["games"]], [54.5, None, 15.3])
        # (54.5 + 15.3) / 2 = 34.9, the DNP not counted.
        self.assertEqual(result["averages"]["season"]["fpts"], 34.9)
        self.assertEqual(result["averages"]["last5"]["fpts"], 34.9)

    def test_espn_fallback_games_get_fpts_without_mutating_the_cache(self):
        espn_game = {"game_id": "501", "date": "2020-01-01", "team": "GSW", "season_type": 2,
                     "did_not_play": False, "pts": 20, "reb": 5, "ast": 5, "stl": 1, "blk": 0, "tov": 2,
                     "minutes": 30, "fgm": 8, "fga": 16, "fg3m": 2, "fg3a": 5, "ftm": 2, "fta": 2}
        with patch.object(game_archive, "_get_espn_athlete_id", return_value=6475), \
             patch.object(game_archive, "_fetch_espn_athlete_gamelog", return_value=[espn_game]):
            result = game_archive.player_game_log(EmptyConnection(), 202691, season="2019-2020")
        # 20 + 6 + 7.5 + 3 - 2 = 34.5
        self.assertEqual(result["games"][0]["fpts"], 34.5)
        self.assertNotIn("fpts", espn_game)


class HeadToHeadTests(unittest.TestCase):
    """A player's recent games against one team, across seasons, with their average."""

    @staticmethod
    def row(game_id, day, season_label="2025-26", is_home=True, **stats):
        return {**dict.fromkeys(game_archive._LOG_FIELDS), "game_id": game_id, "game_date": date(2026, 1, day),
                "season_label": season_label, "team": "DEN", "opponent": "UTA", "is_home": is_home,
                "home_score": 120, "away_score": 100, "season_type": 2, "did_not_play": False,
                "minutes": 34, "fgm": 0, "fga": 0, "fg3m": 0, "fg3a": 0, "ftm": 0, "fta": 0, **stats}

    def connection(self, rows):
        calls = []

        class Connection(EmptyConnection):
            def execute(self, sql, params=()):
                calls.append((sql, params))
                return self

            def fetchall(self):
                return rows

        return Connection(), calls

    def test_games_and_average_from_the_players_side(self):
        rows = [self.row("402", 9, pts=43, reb=9, ast=0, fgm=16, fga=25),
                # Away game: the player's team is the away side, so 100-120 is a loss.
                self.row("401", 2, season_label="2024-25", is_home=False, pts=30, reb=10, ast=10, fgm=11, fga=25)]
        conn, calls = self.connection(rows)
        result = game_archive.head_to_head(conn, 1627750, "UTA", limit=5)

        self.assertEqual(result["opponent"], "UTA")
        self.assertEqual([g["game_id"] for g in result["games"]], ["402", "401"])
        self.assertEqual([g["season"] for g in result["games"]], ["2025-26", "2024-25"])
        self.assertEqual([(g["result"], g["score"]) for g in result["games"]], [("W", "120-100"), ("L", "100-120")])
        self.assertEqual(result["games"][0]["fpts"], 43 + 1.2 * 9)
        avg = result["averages"]
        self.assertEqual((avg["games"], avg["pts"], avg["reb"], avg["ast"]), (2, 36.5, 9.5, 5.0))
        self.assertEqual(avg["fg_pct"], 54.0)  # 27 of 50

    def test_query_filters_player_team_and_played_games_with_the_limit(self):
        conn, calls = self.connection([])
        game_archive.head_to_head(conn, 1627750, "UTA", limit=3)
        sql, params = calls[0]
        self.assertEqual(params, (1627750, "UTA", 3))
        self.assertIn("p.opponent = %s", sql)
        self.assertIn("season_type <> 1", sql)  # no preseason
        self.assertIn("NOT p.did_not_play", sql)
        self.assertIn("LIMIT %s", sql)

    def test_no_meetings_returns_empty_games_and_no_average(self):
        conn, _ = self.connection([])
        result = game_archive.head_to_head(conn, 1627750, "UTA")
        self.assertEqual(result["games"], [])
        self.assertIsNone(result["averages"])

    def test_route_uppercases_team_clamps_limit_and_rejects_unknown_teams(self):
        client = create_app(load_data=False).test_client()
        with patch.object(players_routes.db, "get_db", return_value=EmptyConnection()), \
             patch.object(game_archive, "head_to_head", wraps=game_archive.head_to_head) as h2h:
            response = client.get("/api/players/1627750/vs/uta?limit=999")
            self.assertEqual(response.status_code, 200)
            self.assertEqual(response.get_json()["opponent"], "UTA")
            self.assertEqual(h2h.call_args.args[1:4], (1627750, "UTA", players_routes.MAX_H2H_LIMIT))

            self.assertEqual(client.get("/api/players/1627750/vs/XYZ").status_code, 400)

    def test_route_returns_503_when_the_database_is_down(self):
        client = create_app(load_data=False).test_client()
        with patch.object(players_routes.db, "get_db", side_effect=RuntimeError("no db")):
            response = client.get("/api/players/1627750/vs/UTA")
        self.assertEqual(response.status_code, 503)
        self.assertEqual(response.get_json()["games"], [])


class PastGamesTests(unittest.TestCase):
    """Archived games are rebuilt in the live-games shape, so the Games page renders both alike."""

    @staticmethod
    def game_row(**overrides):
        return {"game_id": "401", "game_date": date(2026, 3, 9), "tipoff": datetime(2026, 3, 10, 2, 30, tzinfo=timezone.utc),
                "home_team": "LAL", "away_team": "GSW", "home_score": 120, "away_score": 110,
                "home_periods": [30, 30, 30, 30], "away_periods": [25, 25, 25, 35], "num_periods": 4,
                "venue": "Crypto.com Arena", "home_record": "40-25", "away_record": "33-31", **overrides}

    @staticmethod
    def player_row(name, is_home, **overrides):
        stats = dict.fromkeys(("pts", "reb", "ast", "stl", "blk", "fgm", "fga", "fg3m", "fg3a", "ftm", "fta", "tov"), 0)
        return {"espn_player_id": 9, "nba_player_id": 201939, "player_name": name, "jersey": "30", "position": "G",
                "is_home": is_home, "did_not_play": False, "minutes": 36.5, "plus_minus": -8, **stats, **overrides}

    class Connection:
        """Answers each query from a list, in order, and records what was asked."""

        def __init__(self, *results):
            self.results = list(results)
            self.queries = []

        def execute(self, sql, params=()):
            self.queries.append((sql, params))
            return self

        def fetchone(self):
            return self.results.pop(0)

        fetchall = fetchone

    def test_card_matches_the_live_game_shape(self):
        card = game_archive._game_card(self.game_row())
        self.assertEqual((card["gameId"], card["status"], card["gameDate"]), ("401", 3, "20260309"))
        self.assertEqual(card["statusText"], "Final · Mar 9, 2026")
        self.assertEqual(card["arena"], "Crypto.com Arena")
        self.assertEqual(card["players"], {"home": [], "away": []})
        home = card["home"]
        self.assertEqual((home["tricode"], home["city"], home["name"], home["score"], home["record"]),
                         ("LAL", "Los Angeles", "Lakers", 120, "40-25"))
        self.assertIn("1610612747", home["logo"])
        self.assertEqual(card["away"]["quarters"][3], {"q": 4, "score": 35})

    def test_overtime_shows_in_the_status(self):
        for periods, expected in ((4, "Final"), (5, "Final/OT"), (6, "Final/2OT"), (None, "Final")):
            with self.subTest(periods=periods):
                text = game_archive._game_card(self.game_row(num_periods=periods))["statusText"]
                self.assertEqual(text.split(" · ")[0], expected)

    def test_unknown_team_and_missing_values_do_not_break_the_card(self):
        card = game_archive._game_card(self.game_row(home_team="SEA", home_score=None, home_periods=None,
                                                     home_record=None, venue=None, tipoff=None))
        self.assertEqual(card["home"], {"tricode": "SEA", "name": "SEA", "city": "", "score": 0, "logo": "",
                                        "quarters": [], "record": ""})
        self.assertEqual((card["arena"], card["gameTime"]), ("", ""))

    def test_past_games_pages_through_games_before_the_given_day(self):
        conn = self.Connection({"total": 45}, [self.game_row(), self.game_row(game_id="400")])
        games, total = game_archive.past_games(conn, limit=20, offset=40, before=date(2026, 3, 10))
        self.assertEqual(([g["gameId"] for g in games], total), (["401", "400"], 45))
        count_sql, count_params = conn.queries[0]
        page_sql, page_params = conn.queries[1]
        # Both queries exclude the given day itself: today's finals belong to the live slate.
        self.assertIn("game_date < %s", count_sql)
        self.assertEqual(count_params, (date(2026, 3, 10),))
        self.assertIn("ORDER BY game_date DESC", page_sql)
        self.assertEqual(page_params, (date(2026, 3, 10), 20, 40))

    def test_past_games_default_to_before_today_eastern(self):
        conn = self.Connection({"total": 0}, [])
        with patch.object(game_archive, "datetime") as clock:
            clock.now.return_value = datetime(2026, 3, 10, 0, 30, tzinfo=game_archive._ET)
            self.assertEqual(game_archive.past_games(conn, limit=20), ([], 0))
        clock.now.assert_called_once_with(game_archive._ET)
        self.assertEqual(conn.queries[0][1], (date(2026, 3, 10),))

    def test_archived_game_splits_the_box_score_by_side(self):
        rows = [
            # 30 + 1.2*5 + 1.5*6 + 3*1 - 3 = 45.0
            self.player_row("Stephen Curry", False, pts=30, reb=5, ast=6, stl=1, tov=3, fgm=10, fga=20),
            self.player_row("Bench Guy", True, espn_player_id=2, nba_player_id=None, did_not_play=True,
                            minutes=None, plus_minus=None, pts=None, reb=None),
        ]
        with patch.object(game_archive, "player_id_for", return_value=900000001) as fallback:
            game = game_archive.archived_game(self.Connection(self.game_row(), rows), 401)
        curry = game["players"]["away"][0]
        self.assertEqual({k: curry[k] for k in ("personId", "espnId", "name", "jerseyNum", "status", "min", "pts", "fga", "plusMinus", "fpts")},
                         {"personId": 201939, "espnId": 9, "name": "Stephen Curry", "jerseyNum": "30", "status": "ACTIVE",
                          "min": "36", "pts": 30, "fga": 20, "plusMinus": -8, "fpts": 45.0})
        bench = game["players"]["home"][0]
        # No NBA.com ID stored: falls back to the app-wide lookup. A DNP has zeros and no fantasy points.
        fallback.assert_called_once_with("Bench Guy")
        self.assertEqual({k: bench[k] for k in ("personId", "status", "min", "pts", "reb", "plusMinus", "fpts")},
                         {"personId": 900000001, "status": "DNP", "min": "0", "pts": 0, "reb": 0, "plusMinus": 0, "fpts": None})

    def test_archived_game_is_none_when_it_was_never_stored(self):
        conn = self.Connection(None)
        self.assertIsNone(game_archive.archived_game(conn, "999"))
        self.assertEqual(len(conn.queries), 1)


class EspnSeasonAbsenceTests(unittest.TestCase):
    def setUp(self):
        for name in ("_espn_absence_cache", "_espn_team_tricode_cache", "_espn_athlete_cache"):
            cache = patch.dict(getattr(game_archive, name, {}), clear=True)
            cache.start()
            self.addCleanup(cache.stop)
        for name, value in (("_get_espn_athlete_id", 6475), ("_fetch_espn_athlete_gamelog", [])):
            patcher = patch.object(game_archive, name, return_value=value)
            mocked = patcher.start()
            self.addCleanup(patcher.stop)
            if name == "_fetch_espn_athlete_gamelog":
                self.gamelog = mocked
        self.eventlog = {
            "teams": {"9": {"id": "9"}},
            "events": {"count": 63, "items": [
                {"competition": {"$ref": f"https://sports.core.api.espn.com/v2/sports/basketball/leagues/nba/events/{401 + i}/competitions/{401 + i}?lang=en"},
                 "teamId": "9", "played": False} for i in range(63)
            ]},
        }
        self.reasons = {}
        self.team_abbreviations = {"9": "GS", "17": "BKN", "99": "EAST", "10": "GS"}
        request = patch.object(game_archive.requests, "get", side_effect=self.fake_get)
        self.get = request.start()
        self.addCleanup(request.stop)

    def fake_get(self, url, params=None, timeout=None):
        if url.endswith("/eventlog"):
            payload = self.eventlog
        elif "/teams/" in url:
            payload = {"team": {"abbreviation": self.team_abbreviations.get(url.rsplit("/", 1)[-1], "")}}
        elif url == game_archive._SUMMARY:
            reason = self.reasons.get(params["event"], "LEFT ACL SURGERY")
            payload = {"boxscore": {"players": [{"statistics": [{"athletes": [
                athlete(1, "Other player", [], dnp=True, reason="REST"),
                athlete(6475, "Klay Thompson", [], dnp=True, reason=reason),
            ]}]}]}}
        else:
            raise AssertionError(f"Unexpected request: {url}")
        return Mock(status_code=200, json=lambda: payload)

    def log(self, season="2019-2020", conn=None):
        return game_archive.player_game_log(conn or EmptyConnection(), 202691, season=season)

    def summary_ids(self):
        return [call.kwargs["params"]["event"] for call in self.get.call_args_list
                if call.args[0] == game_archive._SUMMARY]

    def assert_no_absence(self, result):
        self.assertIn("absence", result)
        self.assertIsNone(result["absence"])
        self.assertEqual(result["teams"], [])

    def test_all_unplayed_season_returns_teams_and_absence(self):
        result = self.log()
        self.assertEqual(result["teams"], ["GSW"])
        self.assertEqual(result["games"], [])
        self.assertEqual(result["absence"], {"reason": "Left ACL surgery", "reasons": ["Left ACL surgery"], "games_missed": 63})
        self.assertLessEqual(len(self.summary_ids()), 3)
        self.get.assert_any_call(
            "https://sports.core.api.espn.com/v2/sports/basketball/leagues/nba/seasons/2020/athletes/6475/eventlog",
            params={"limit": 100}, timeout=6)
        self.assertTrue(all(call.kwargs["timeout"] == 6 for call in self.get.call_args_list))

    def test_samples_first_middle_last_unplayed_games(self):
        self.log()
        self.assertEqual(self.summary_ids(), ["401", "432", "463"])

    def test_changing_reasons_are_distinct_in_season_order(self):
        self.reasons["432"] = "RIGHT ACHILLES TENDON SURGERY"
        result = self.log()
        self.assertIn("absence", result)
        self.assertEqual(result["absence"]["reasons"], ["Left ACL surgery", "Right achilles tendon surgery"])
        self.assertEqual(result["absence"]["reason"], "Left ACL surgery")

    def test_player_not_on_team_has_no_absence(self):
        self.eventlog = {"teams": {}, "events": {"count": 0, "items": []}}
        self.assert_no_absence(self.log())
        self.get.assert_called_once()
        self.assertTrue(self.get.call_args.args[0].endswith("/eventlog"))
        self.assert_no_absence(self.log())
        self.get.assert_called_once()

    def test_roster_without_events_has_no_absence(self):
        self.eventlog["events"] = {"count": 0, "items": []}
        self.assert_no_absence(self.log())
        self.assert_no_absence(self.log())
        self.get.assert_called_once()

    def test_network_error_degrades_to_empty(self):
        self.get.side_effect = game_archive.requests.RequestException("offline")
        self.assert_no_absence(self.log())
        self.assertEqual(game_archive._espn_absence_cache, {})
        self.get.side_effect = self.fake_get
        self.assertEqual(self.log()["teams"], ["GSW"])

    def test_non_200_eventlog_degrades_to_empty(self):
        self.get.side_effect = None
        self.get.return_value = Mock(status_code=503)
        self.assert_no_absence(self.log())
        self.assertEqual(game_archive._espn_absence_cache, {})
        self.get.assert_called_once()

    def test_absence_cached_per_athlete_and_season(self):
        first = self.log()
        self.assertEqual(first["teams"], ["GSW"])
        calls = self.get.call_count
        self.assertEqual(self.log(), first)
        self.assertEqual(self.get.call_count, calls)
        self.log(season="2020-2021")
        self.assertEqual(self.get.call_count, calls + 4)  # Team lookup is reused across seasons.
        with patch.object(game_archive, "_get_espn_athlete_id", return_value=3202):
            self.log()
        self.assertEqual(self.get.call_count, calls + 8)

    def test_played_season_has_null_absence_and_skips_eventlog(self):
        self.gamelog.return_value = [{**dict.fromkeys(game_archive._LOG_FIELDS),
                                      "game_id": "401", "date": "2020-01-01", "team": "GSW", "season_type": 2}]
        result = self.log()
        self.assertIn("absence", result)
        self.assertIsNone(result["absence"])
        self.assertEqual(result["teams"], ["GSW"])
        self.get.assert_not_called()

    def test_db_games_skip_espn_lookup(self):
        class PlayedConnection(EmptyConnection):
            def fetchall(self):
                return [{**dict.fromkeys(game_archive._LOG_FIELDS), "game_id": "401",
                         "game_date": date(2020, 1, 1), "team": "GSW", "opponent": "BOS",
                         "is_home": True, "home_score": 110, "away_score": 100, "season_type": 2}]

        result = self.log(conn=PlayedConnection())
        self.assertIn("absence", result)
        self.assertIsNone(result["absence"])
        self.assertEqual(result["teams"], ["GSW"])
        self.gamelog.assert_not_called()
        self.get.assert_not_called()

    def test_mock_connection_skips_absence_lookup(self):
        conn = MagicMock()
        conn.execute.return_value.fetchall.return_value = []
        self.assert_no_absence(self.log(conn=conn))
        self.get.assert_not_called()

    def test_partial_season_has_no_absence(self):
        self.eventlog["events"]["items"][31]["played"] = True
        self.assert_no_absence(self.log())
        self.assertEqual(self.summary_ids(), [])
        self.assert_no_absence(self.log())
        self.get.assert_called_once()

    def test_non_nba_team_result_is_cached(self):
        self.team_abbreviations["9"] = "EAST"
        self.assert_no_absence(self.log())
        calls = self.get.call_count
        self.assertEqual(calls, 2)
        self.assert_no_absence(self.log())
        self.assertEqual(self.get.call_count, calls)

    def test_events_without_team_ids_result_is_cached(self):
        self.eventlog["teams"] = {}
        for item in self.eventlog["events"]["items"]:
            del item["teamId"]
        self.assert_no_absence(self.log())
        self.assert_no_absence(self.log())
        self.get.assert_called_once()

    def test_unsuccessful_team_responses_are_not_cached(self):
        for response in (Mock(status_code=503),
                         Mock(status_code=200, json=lambda: {"team": {}})):
            with self.subTest(response=response):
                def failing_team(url, **kwargs):
                    if "/teams/" in url:
                        return response
                    return self.fake_get(url, **kwargs)

                self.get.side_effect = failing_team
                self.assert_no_absence(self.log())
                self.assertEqual(game_archive._espn_absence_cache, {})
                self.assertEqual(game_archive._espn_team_tricode_cache, {})
        self.get.side_effect = self.fake_get
        self.assertEqual(self.log()["teams"], ["GSW"])

    def test_teams_follow_event_order_then_remaining_roster_teams(self):
        self.eventlog["teams"] = {key: {"id": key} for key in ("17", "9", "99", "10", "unknown")}
        self.eventlog["events"]["items"][31]["teamId"] = "17"
        self.assertEqual(self.log()["teams"], ["GSW", "BKN"])

    def test_short_eventlogs_sample_each_game_once_and_fall_back_to_item_count(self):
        self.eventlog["events"] = {"items": self.eventlog["events"]["items"][:2]}
        result = self.log()
        self.assertIn("absence", result)
        self.assertEqual(result["absence"]["games_missed"], 2)
        self.assertEqual(self.summary_ids(), ["401", "402"])

    def test_count_includes_events_beyond_first_page(self):
        self.eventlog["events"]["count"] = 110
        result = self.log()
        self.assertIn("absence", result)
        self.assertEqual(result["absence"]["games_missed"], 110)
        self.assertEqual(self.summary_ids(), ["401", "432", "463"])

    def test_missing_summary_reasons_preserve_known_team_and_count(self):
        self.reasons = dict.fromkeys(("401", "432", "463"))
        result = self.log()
        self.assertEqual(result["teams"], ["GSW"])
        self.assertEqual(result["absence"], {"reason": None, "reasons": [], "games_missed": 63})
        calls = self.get.call_count
        self.assertEqual(self.log(), result)
        self.assertEqual(self.get.call_count, calls)

    def test_partial_team_failure_is_not_cached(self):
        self.eventlog["teams"]["17"] = {"id": "17"}
        for failure in (Mock(status_code=503), game_archive.requests.RequestException("offline")):
            with self.subTest(failure=failure):
                game_archive._espn_absence_cache.clear()
                game_archive._espn_team_tricode_cache.clear()

                def failing_team(url, **kwargs):
                    if url.endswith("/teams/17"):
                        if isinstance(failure, Exception):
                            raise failure
                        return failure
                    return self.fake_get(url, **kwargs)

                self.get.side_effect = failing_team
                self.assertEqual(self.log()["teams"], ["GSW"])
                self.assertEqual(game_archive._espn_absence_cache, {})
                self.get.side_effect = self.fake_get
                self.assertEqual(self.log()["teams"], ["GSW", "BKN"])
                self.assertIn((6475, 2020), game_archive._espn_absence_cache)

    def test_partial_summary_failure_is_not_cached(self):
        self.reasons["432"] = "RIGHT ACHILLES TENDON SURGERY"

        def failing_summary(url, **kwargs):
            if url == game_archive._SUMMARY and kwargs["params"]["event"] == "432":
                return Mock(status_code=503)
            return self.fake_get(url, **kwargs)

        self.get.side_effect = failing_summary
        self.assertEqual(self.log()["absence"]["reasons"], ["Left ACL surgery"])
        self.assertEqual(game_archive._espn_absence_cache, {})
        self.get.side_effect = self.fake_get
        self.assertEqual(self.log()["absence"]["reasons"],
                         ["Left ACL surgery", "Right achilles tendon surgery"])
        self.assertIn((6475, 2020), game_archive._espn_absence_cache)

    def test_summary_failures_preserve_known_team_and_count(self):
        def failing_summary(url, **kwargs):
            if url == game_archive._SUMMARY:
                if kwargs["params"]["event"] == "401":
                    raise game_archive.requests.RequestException("offline")
                return Mock(status_code=503)
            return self.fake_get(url, **kwargs)

        self.get.side_effect = failing_summary
        result = self.log()
        self.assertEqual(result["teams"], ["GSW"])
        self.assertEqual(result["absence"], {"reason": None, "reasons": [], "games_missed": 63})
        self.assertEqual(game_archive._espn_absence_cache, {})
        self.get.side_effect = self.fake_get
        self.assertEqual(self.log()["absence"]["reason"], "Left ACL surgery")
        self.assertIn((6475, 2020), game_archive._espn_absence_cache)

    def test_summary_reason_requires_matching_athlete_and_dnp(self):
        def unrelated_summary(url, **kwargs):
            if url == game_archive._SUMMARY:
                return Mock(status_code=200, json=lambda: {"boxscore": {"players": [{"statistics": [{"athletes": [
                    athlete(1, "Other player", [], dnp=True, reason="REST"),
                    athlete(6475, "Klay Thompson", [], dnp=False, reason="LEFT ACL SURGERY"),
                ]}]}]}})
            return self.fake_get(url, **kwargs)

        self.get.side_effect = unrelated_summary
        result = self.log()
        self.assertIn("absence", result)
        self.assertEqual(result["absence"]["reasons"], [])

    def test_team_lookup_failures_are_not_cached(self):
        def failing_team(url, **kwargs):
            if "/teams/" in url:
                raise game_archive.requests.RequestException("offline")
            return self.fake_get(url, **kwargs)

        self.get.side_effect = failing_team
        self.assert_no_absence(self.log())
        self.assertEqual(game_archive._espn_team_tricode_cache, {})
        self.get.side_effect = self.fake_get
        self.assertEqual(self.log()["teams"], ["GSW"])

    def test_reason_casing(self):
        formatter = getattr(game_archive, "_format_dnp_reason", None)
        self.assertTrue(callable(formatter), "DNP reason formatter exists")
        for raw, expected in (("LEFT ACL SURGERY", "Left ACL surgery"),
                              ("RIGHT MCL SPRAIN", "Right MCL sprain"),
                              ("RIGHT ACHILLES TENDON SURGERY", "Right achilles tendon surgery"),
                              ("PCL AND LCL SPRAINS", "PCL and LCL sprains"), ("", None), (None, None)):
            with self.subTest(raw=raw):
                self.assertEqual(formatter(raw), expected)

    def test_route_network_error_returns_200_with_null_absence(self):
        client = create_app(load_data=False).test_client()
        self.get.side_effect = game_archive.requests.RequestException("offline")
        with patch.object(players_routes.db, "get_db", return_value=EmptyConnection()):
            response = client.get("/api/players/202691/games?season=2019-2020")
        self.assertEqual(response.status_code, 200)
        self.assert_no_absence(response.get_json())


class AutoArchiveTests(unittest.TestCase):
    def setUp(self):
        game_archive._seen.clear()
        self.addCleanup(setattr, game_archive, "auto_archive_enabled", False)

    def test_disabled_by_default(self):
        with patch.object(game_archive._executor, "submit") as submit:
            game_archive.archive_finished_games([{"gameId": "1", "status": 3}])
        submit.assert_not_called()

    def test_queues_each_final_game_once(self):
        game_archive.auto_archive_enabled = True
        games = [{"gameId": "1", "status": 3}, {"gameId": "2", "status": 2}, {"gameId": "3", "status": 1}]
        with patch.object(game_archive._executor, "submit") as submit:
            game_archive.archive_finished_games(games)
            game_archive.archive_finished_games(games)
        submit.assert_called_once_with(game_archive._archive_in_background, "1")

    def test_today_route_hands_games_to_archive(self):
        client = create_app(load_data=False).test_client()
        games = [{"gameId": "1", "status": 3}]
        slate = {"games": games, "stale": False, "updated_at": None}
        with patch.object(games_routes, "get_todays_slate", return_value=slate), \
             patch.object(games_routes, "archive_finished_games") as archive:
            self.assertEqual(client.get("/api/games/today").status_code, 200)
        archive.assert_called_once_with(games)


if __name__ == "__main__":
    unittest.main()


class PlayerBioTests(unittest.TestCase):
    def test_parse_full_payload(self):
        bio = game_archive.parse_player_bio({"dateOfBirth": "1984-12-30T08:00Z", "height": 81.0, "weight": 250.0})
        self.assertEqual(bio, {"birth_date": date(1984, 12, 30), "height_in": 81.0, "weight_lb": 250.0})

    def test_parse_missing_and_bad_fields(self):
        empty = {"birth_date": None, "height_in": None, "weight_lb": None}
        self.assertEqual(game_archive.parse_player_bio({}), empty)
        self.assertEqual(game_archive.parse_player_bio({"dateOfBirth": None, "height": None, "weight": None}), empty)
        for bad in ("not-a-date", 12345):
            bio = game_archive.parse_player_bio({"dateOfBirth": bad, "height": "80", "weight": 200})
            self.assertEqual(bio, {"birth_date": None, "height_in": 80.0, "weight_lb": 200.0})

    def test_age_on(self):
        born = date(2006, 10, 2)
        self.assertEqual(game_archive._age_on(born, date(2026, 10, 1)), 19)
        self.assertEqual(game_archive._age_on(born, date(2026, 10, 2)), 20)
        self.assertEqual(game_archive._age_on(born, date(2027, 1, 5)), 20)
        self.assertIsNone(game_archive._age_on(None, date(2026, 10, 2)))

    def test_fetch_uses_core_athlete_url(self):
        response = Mock()
        response.json.return_value = {"dateOfBirth": "2006-10-02T07:00Z", "height": 81, "weight": 220}
        with patch.object(game_archive.requests, "get", return_value=response) as get:
            bio = game_archive._fetch_player_bio(5105565)
        get.assert_called_once_with(f"{game_archive._ESPN_CORE}/athletes/5105565", timeout=6)
        self.assertEqual(bio["birth_date"], date(2006, 10, 2))
        response.raise_for_status.side_effect = RuntimeError("404")
        with patch.object(game_archive.requests, "get", return_value=response), self.assertRaises(RuntimeError):
            game_archive._fetch_player_bio(1)

    def test_view_form_windows_leave_out_preseason(self):
        schema = " ".join(game_archive.SCHEMA.split())
        self.assertIn("form AS (PARTITION BY espn_player_id, season_type = 1 ORDER BY game_date, game_id)", schema)
        self.assertIn("last5 AS (form ROWS BETWEEN 5 PRECEDING AND 1 PRECEDING)", schema)
        self.assertIn("last10 AS (form ROWS BETWEEN 10 PRECEDING AND 1 PRECEDING)", schema)
        self.assertIn("season_to_date AS (PARTITION BY espn_player_id, season, season_type = 1", schema)
        # Rest and games_before keep the window over every played game.
        self.assertIn("w AS (PARTITION BY espn_player_id ORDER BY game_date, game_id)", schema)

    def test_schema_includes_player_bios(self):
        schema = " ".join(game_archive.SCHEMA.split())
        self.assertIn("CREATE TABLE IF NOT EXISTS player_bios", schema)
        for column in ("espn_player_id BIGINT PRIMARY KEY", "birth_date DATE", "height_in REAL", "weight_lb REAL"):
            self.assertIn(column, schema)


class FillMissingBiosTests(unittest.TestCase):
    def setUp(self):
        from app import state
        self.enterContext(patch.object(state, "nba_data", [{"PLAYER_ID": 2544}]))
        self.enterContext(patch.object(game_archive.time, "sleep"))
        self.conn = MagicMock()

    def fill(self, candidates, fetch, **kwargs):
        self.conn.execute.return_value.fetchall.return_value = [
            {"espn_player_id": espn, "nba_player_id": nba} for espn, nba in candidates]
        with patch.object(game_archive, "_fetch_player_bio", side_effect=fetch) as fetcher, patch("builtins.print"):
            return game_archive.fill_missing_bios(self.conn, **kwargs), fetcher

    def inserts(self):
        return [c for c in self.conn.execute.call_args_list if "INSERT INTO player_bios" in c.args[0]]

    def test_query_skips_players_with_bios_and_pkl_players_are_not_fetched(self):
        bio = {"birth_date": None, "height_in": None, "weight_lb": None}
        count, fetcher = self.fill([(1966, 2544), (7, 1642000)], lambda espn_id: bio)
        sql = " ".join(self.conn.execute.call_args_list[0].args[0].split())
        for clause in ("LEFT JOIN player_bios b ON b.espn_player_id = p.espn_player_id",
                       "b.espn_player_id IS NULL", "p.nba_player_id IS NOT NULL",
                       "p.season_type = 2", "NOT p.did_not_play",
                       "p.season = (SELECT max(season) FROM player_game_stats)"):
            self.assertIn(clause, sql)
        fetcher.assert_called_once_with(7)
        self.assertEqual(count, 1)
        insert = self.inserts()[0]
        self.assertIn("ON CONFLICT (espn_player_id)", insert.args[0])
        self.assertEqual(insert.args[1][:4], [7, None, None, None])  # all-null bio still stored
        self.conn.commit.assert_called_once_with()

    def test_fetches_whole_backlog_in_one_run_with_pause(self):
        bio = {"birth_date": date(2006, 1, 1), "height_in": 80.0, "weight_lb": 200.0}
        count, fetcher = self.fill([(i, 1642000 + i) for i in range(59)], lambda espn_id: bio)
        self.assertEqual((count, fetcher.call_count, len(self.inserts())), (59, 59, 59))
        self.assertEqual(game_archive.time.sleep.call_args_list, [call(0.3)] * 59)
        self.conn.commit.assert_called_once_with()

    def test_one_failed_fetch_is_skipped(self):
        def fetch(espn_id):
            if espn_id == 1:
                raise RuntimeError("timeout")
            return {"birth_date": None, "height_in": None, "weight_lb": None}
        count, fetcher = self.fill([(1, 10), (2, 20)], fetch)
        self.assertEqual((count, fetcher.call_count), (1, 2))
        self.assertEqual([c.args[1][0] for c in self.inserts()], [2])
