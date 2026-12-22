"""Live Court freshness: play-by-play reads ESPN through a short cache. Offline, no network."""
import unittest
from unittest.mock import patch

import app.services.live_games as live_games


class PlayByPlayCacheTests(unittest.TestCase):
    def test_playbyplay_uses_the_short_live_cache(self):
        with patch.object(live_games, "_get", return_value=None) as fake_get:
            live_games.get_playbyplay("401")
        self.assertEqual(fake_get.call_args.kwargs.get("ttl"), live_games.PBP_CACHE_TTL)
        # Shorter than the page's 8s poll would be pointless; longer than the default cache defeats the purpose.
        self.assertLess(live_games.PBP_CACHE_TTL, live_games.CACHE_TTL)

    def test_cached_response_expires_after_the_given_ttl(self):
        url, params = "https://example.test/summary", {"event": "401"}
        key = url + str(sorted(params.items()))
        live_games._cache[key] = {"data": {"cached": True}, "ts": 1000.0}
        try:
            with patch.object(live_games.time, "time", return_value=1005.0), \
                    patch.object(live_games.requests, "get") as fake_request:
                self.assertEqual(live_games._get(url, params, ttl=8), {"cached": True})
                fake_request.assert_not_called()
                fake_request.return_value.json.return_value = {"cached": False}
                self.assertEqual(live_games._get(url, params, ttl=4), {"cached": False})
        finally:
            live_games._cache.pop(key, None)


if __name__ == "__main__":
    unittest.main()
