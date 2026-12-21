import unittest
from unittest.mock import patch

from app.services import standings

CONFERENCES = {
    "east": [{"rank": 1, "team": "Boston Celtics"}],
    "west": [{"rank": 1, "team": "Denver Nuggets"}],
}


class BuildSourceOrderTests(unittest.TestCase):
    """ESPN is the primary source; nba_api is only tried when ESPN fails."""

    @patch.object(standings, "_fetch_from_nba_api")
    @patch.object(standings, "_fetch_from_espn", return_value=CONFERENCES)
    def test_espn_success_never_calls_nba_api(self, espn, nba_api):
        data = standings._build(2017)

        espn.assert_called_once_with(2017)
        nba_api.assert_not_called()
        self.assertEqual(data["source"], "espn")
        self.assertEqual(data["season_label"], "2016-17")
        self.assertEqual(data["east"], CONFERENCES["east"])

    @patch.object(standings, "_fetch_from_nba_api", return_value=CONFERENCES)
    @patch.object(standings, "_fetch_from_espn", return_value=None)
    def test_falls_back_to_nba_api_when_espn_fails(self, espn, nba_api):
        data = standings._build(2017)

        nba_api.assert_called_once_with("2016-17")
        self.assertEqual(data["source"], "nba_api")

    @patch.object(standings, "_fetch_from_nba_api", return_value=None)
    @patch.object(standings, "_fetch_from_espn", return_value=None)
    def test_raises_when_both_sources_fail(self, espn, nba_api):
        with self.assertRaises(RuntimeError):
            standings._build(2017)


def _espn_entry(abbr, wins, losses, ppg=None, opp_ppg=None):
    stats = [{"name": "wins", "value": wins}, {"name": "losses", "value": losses},
             {"name": "playoffSeed", "value": 1}]
    if ppg is not None:
        stats += [{"name": "avgPointsFor", "value": ppg}, {"name": "avgPointsAgainst", "value": opp_ppg}]
    return {"team": {"abbreviation": abbr, "displayName": abbr}, "stats": stats}


class _Response:
    def __init__(self, payload):
        self.payload = payload

    def raise_for_status(self):
        pass

    def json(self):
        return self.payload


class EspnPointsPerGameTests(unittest.TestCase):
    """Each row carries points scored and allowed per game, for the game preview's score prediction."""

    def _fetch(self, east, west):
        payload = {"children": [
            {"name": "Eastern Conference", "standings": {"entries": east}},
            {"name": "Western Conference", "standings": {"entries": west}},
        ]}
        with patch.object(standings.requests, "get", return_value=_Response(payload)):
            return standings._fetch_from_espn(2027)

    def test_points_per_game_are_read_and_rounded(self):
        data = self._fetch([_espn_entry("PHI", 19, 9, 111.33333, 112.06667)], [_espn_entry("DEN", 20, 8, 118.0, 110.5)])
        self.assertEqual(data["east"][0]["ppg"], 111.3)
        self.assertEqual(data["east"][0]["opp_ppg"], 112.1)
        self.assertEqual(data["west"][0]["ppg"], 118.0)

    def test_missing_points_per_game_are_none_not_zero(self):
        data = self._fetch([_espn_entry("PHI", 19, 9)], [_espn_entry("DEN", 20, 8)])
        self.assertIsNone(data["east"][0]["ppg"])
        self.assertIsNone(data["east"][0]["opp_ppg"])


if __name__ == "__main__":
    unittest.main()
