"""Dev replay mode: get_playbyplay(upto=N) keeps only the first N plays. Offline, synthetic data."""
import unittest
from unittest.mock import patch

import app.services.live_games as live_games


def _play(n, home_score):
    return {
        "id": str(n),
        "sequenceNumber": n,
        "type": {"text": "Jump Shot"},
        "text": f"Play {n}",
        "period": {"number": 1, "displayValue": "1st Quarter"},
        "clock": {"displayValue": f"{12 - n}:00"},
        "homeScore": home_score,
        "awayScore": 0,
    }


SUMMARY = {"header": {"competitions": [{"competitors": []}]},
           "boxscore": {"players": []},
           "plays": [_play(n, n * 2) for n in range(1, 6)]}


class PlayByPlayReplayTests(unittest.TestCase):
    def setUp(self):
        self.enterContext(patch.object(live_games, "_get", return_value=SUMMARY))

    def test_without_upto_returns_every_play(self):
        data = live_games.get_playbyplay("1")
        self.assertEqual([p["id"] for p in data["plays"]], ["1", "2", "3", "4", "5"])
        self.assertEqual(data["totalPlays"], 5)

    def test_upto_keeps_only_the_first_plays_and_reports_the_total(self):
        data = live_games.get_playbyplay("1", upto=2)
        self.assertEqual([p["id"] for p in data["plays"]], ["1", "2"])
        self.assertEqual(data["plays"][-1]["homeScore"], 4)  # score as of play 2, not the final
        self.assertEqual(data["totalPlays"], 5)

    def test_upto_past_the_end_returns_the_whole_game(self):
        self.assertEqual(len(live_games.get_playbyplay("1", upto=99)["plays"]), 5)

    def test_upto_zero_or_negative_means_no_plays_yet(self):
        self.assertFalse(live_games.get_playbyplay("1", upto=0)["available"])
        self.assertFalse(live_games.get_playbyplay("1", upto=-3)["available"])


if __name__ == "__main__":
    unittest.main()
