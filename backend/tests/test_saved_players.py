"""/api/players/saved: whose list it is, what each card gets, and failures that must not look empty."""
import unittest
from unittest.mock import MagicMock, patch

from app import create_app, state
from app.db import get_saved_players

ROUTE = 'app.api.routes.saved_players'
AUTH = {'Authorization': 'Bearer token'}


def row(player_id, name='Saved Name', team='LAL', position='F'):
    return {'id': 900, 'user_id': 7, 'player_id': player_id, 'player_name': name, 'team': team,
            'position': position, 'saved_at': None}


def season_row(player_id, ppg, team='LAL', **extra):
    return {'PLAYER_ID': player_id, 'PLAYER_NAME': 'Test Player', 'TEAM': team, 'POSITION': 'F', 'AGE': 30,
            'PPG_LAST': ppg, 'APG_LAST': 5, 'RPG_LAST': 6, **extra}


class SavedPlayersTests(unittest.TestCase):
    def setUp(self):
        self.enterContext(patch('app.auth.validate_token', return_value=7))
        self.saved = self.enterContext(patch(f'{ROUTE}.get_saved_players', return_value=[]))
        self.save = self.enterContext(patch(f'{ROUTE}.save_player', return_value=(True, 'Player saved')))
        self.remove = self.enterContext(patch(f'{ROUTE}.remove_saved_player', return_value=(True, 'Player removed')))
        self.enterContext(patch.multiple(
            state, nba_data=[], multi_season_data={}, current_season_data=[], current_season_year=2027,
            current_player_teams=lambda: {}))
        app = create_app(load_data=False)
        app.config['TESTING'] = True
        self.client = app.test_client()

    def listed(self):
        response = self.client.get('/api/players/saved', headers=AUTH)
        self.assertEqual(response.status_code, 200)
        return response.get_json()['saved_players']

    def test_every_method_uses_the_token_owner(self):
        self.client.get('/api/players/saved', headers=AUTH)
        self.client.post('/api/players/saved', headers=AUTH,
                         json={'player_id': 2544, 'player_name': 'A', 'team': 'LAL', 'position': 'F', 'user_id': 1})
        self.client.delete('/api/players/saved/2544', headers=AUTH)
        self.saved.assert_called_once_with(7)
        self.save.assert_called_once_with(7, 2544, 'A', 'LAL', 'F')
        self.remove.assert_called_once_with(7, 2544)

    def test_signed_out_is_401(self):
        for method, path in (('get', ''), ('post', ''), ('delete', '/2544')):
            self.assertEqual(getattr(self.client, method)(f'/api/players/saved{path}').status_code, 401)
        self.saved.assert_not_called()

    def test_stats_come_from_the_newest_season_with_the_player(self):
        self.saved.return_value = [row(1), row(2), row(3)]
        with patch.multiple(state, current_season_data=[season_row(1, 30)], nba_data=[season_row(1, 20), season_row(2, 15)],
                            multi_season_data={2025: [season_row(1, 10), season_row(3, 8)], 2026: [season_row(1, 20)]}):
            players = self.listed()
        self.assertEqual([(p['player_id'], p['season'], p['stats']['ppg_last']) for p in players],
                         [(1, 2027, 30), (2, 2026, 15), (3, 2025, 8)])

    def test_player_without_stats_keeps_the_saved_details_and_no_invented_numbers(self):
        self.saved.return_value = [row(5, 'Rookie', 'BOS', 'G')]
        self.assertEqual(self.listed(), [{'player_id': 5, 'player_name': 'Rookie', 'team': 'BOS', 'position': 'G'}])

    def test_current_team_wins_and_unknown_position_does_not_replace_the_saved_one(self):
        self.saved.return_value = [row(1, team='SAC', position='G')]
        with patch.multiple(state, current_season_data=[season_row(1, 8, team='SAC', POSITION='UNK')],
                            current_player_teams=lambda: {1: 'OKC'}):
            player = self.listed()[0]
        self.assertEqual((player['team'], player['position']), ('OKC', 'G'))

    def test_failed_read_is_an_error_not_an_empty_list(self):
        self.saved.return_value = None
        response = self.client.get('/api/players/saved', headers=AUTH)
        self.assertEqual(response.status_code, 503)
        self.assertNotIn('saved_players', response.get_json())

    def test_text_and_number_ids_are_the_same_player(self):
        for value in (2544, '2544'):
            self.client.post('/api/players/saved', headers=AUTH, json={'player_id': value, 'player_name': 'A'})
        self.assertEqual([call.args[1] for call in self.save.call_args_list], [2544, 2544])

    def test_invalid_ids_are_rejected(self):
        for value in (None, 0, -1, True, 'abc', 25.5, [], 10 ** 12):
            with self.subTest(value=value):
                response = self.client.post('/api/players/saved', headers=AUTH, json={'player_id': value, 'player_name': 'A'})
                self.assertEqual(response.status_code, 400)
        self.save.assert_not_called()

    def test_failed_write_is_reported(self):
        self.save.return_value = self.remove.return_value = (False, 'Error')
        self.assertEqual(self.client.post('/api/players/saved', headers=AUTH, json={'player_id': 1}).status_code, 500)
        self.assertEqual(self.client.delete('/api/players/saved/1', headers=AUTH).status_code, 500)

    def test_the_live_site_may_send_delete(self):
        response = self.client.options('/api/players/saved/1', headers={
            'Origin': 'https://courtvision.works', 'Access-Control-Request-Method': 'DELETE',
            'Access-Control-Request-Headers': 'authorization'})
        self.assertIn('DELETE', response.headers.get('Access-Control-Allow-Methods', ''))


class GetSavedPlayersTests(unittest.TestCase):
    def test_empty_and_unreadable_lists_differ(self):
        conn = MagicMock()
        conn.execute.return_value.fetchall.return_value = []
        with patch('app.db.get_db', return_value=conn):
            self.assertEqual(get_saved_players(7), [])
        with patch('app.db.get_db', side_effect=RuntimeError('db down')):
            self.assertIsNone(get_saved_players(7))


if __name__ == '__main__':
    unittest.main()
