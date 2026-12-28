"""The Home section order a user chose: validation, storage, the profile endpoints and the login answer."""
import unittest
from unittest.mock import MagicMock, patch

from psycopg.types.json import Jsonb

from app import db
from app.utils.home_order import HOME_SECTIONS, normalize_home_order
from tests.test_current_season import SeasonRouteTestCase

ORDER = ['leaders', 'games', 'reportCard', 'favourites', 'nextGame']
AUTH = {'Authorization': 'Bearer test'}
UNUSABLE = ('games', {}, 5, [], ORDER[:4], ORDER + ['games'], ORDER[:4] + ['leaders'], ORDER[:4] + ['stats'],
            ORDER[:4] + [None], ORDER[:4] + [{}], ['games', 'favourites', 'nextGame', 'leaders'])


class NormalizeHomeOrderTests(unittest.TestCase):
    def test_any_order_of_every_section_is_kept(self):
        self.assertEqual(normalize_home_order(ORDER), ORDER)
        self.assertEqual(normalize_home_order(list(HOME_SECTIONS)), list(HOME_SECTIONS))

    def test_anything_else_means_automatic(self):
        for value in (None, *UNUSABLE):
            with self.subTest(value=value):
                self.assertIsNone(normalize_home_order(value))


class SetHomeOrderTests(unittest.TestCase):
    def save(self, order, rowcount=1):
        conn = MagicMock()
        conn.execute.return_value.rowcount = rowcount
        with patch.object(db, 'get_db', return_value=conn):
            return db.set_home_order(7, order), conn

    def test_saves_for_that_user_only(self):
        saved, conn = self.save(ORDER)
        self.assertTrue(saved)
        sql, (value, user_id) = conn.execute.call_args.args
        self.assertIn('WHERE id = %s', sql)
        self.assertIsInstance(value, Jsonb)
        self.assertEqual((value.obj, user_id), (ORDER, 7))
        conn.commit.assert_called_once_with()
        conn.close.assert_called_once_with()

    def test_reset_stores_sql_null_not_json_null(self):
        _, conn = self.save(None)
        self.assertEqual(conn.execute.call_args.args[1], (None, 7))

    def test_reports_failure_when_the_account_no_longer_exists(self):
        self.assertFalse(self.save(ORDER, rowcount=0)[0])


class ProfileHomeOrderRouteTests(SeasonRouteTestCase):
    def put(self, json, saved=True):
        with patch('app.api.routes.profile.set_home_order', return_value=saved) as save:
            return self.client.put('/api/profile/home-order', headers=AUTH, json=json), save

    def test_get_returns_the_saved_order_or_null(self):
        for stored, expected in ((ORDER, ORDER), (None, None), (['games'], None)):
            with self.subTest(stored=stored), \
                 patch('app.api.routes.profile.get_user_by_id', return_value={'id': 1, 'home_order': stored}):
                self.assertEqual(self.get_json('/api/profile/home-order'), {'order': expected})

    def test_get_does_not_report_a_database_failure_as_automatic(self):
        with patch('app.api.routes.profile.get_user_by_id', return_value=None):
            self.assertEqual(self.client.get('/api/profile/home-order', headers=AUTH).status_code, 500)

    def test_put_saves_an_order_and_null_resets_it(self):
        for order in (ORDER, None):
            with self.subTest(order=order):
                response, save = self.put({'order': order})
                self.assertEqual((response.status_code, response.get_json()), (200, {'success': True, 'order': order}))
                save.assert_called_once_with(1, order)

    def test_put_rejects_unusable_orders_without_saving(self):
        for body in (None, [], ORDER, {}, *({'order': value} for value in UNUSABLE)):
            with self.subTest(body=body):
                response, save = self.put(body)
                self.assertEqual(response.status_code, 400)
                save.assert_not_called()

    def test_put_reports_a_failed_save(self):
        self.assertEqual(self.put({'order': ORDER}, saved=False)[0].status_code, 500)

    def test_both_need_a_signed_in_user(self):
        self.assertEqual(self.client.get('/api/profile/home-order').status_code, 401)
        self.assertEqual(self.client.put('/api/profile/home-order', json={'order': ORDER}).status_code, 401)

    def test_login_and_verify_send_the_order_with_the_user(self):
        user = {'id': 1, 'email': 'a@example.test', 'password': 'hash', 'fantasy_scoring': None}
        for stored, expected in ((ORDER, ORDER), (None, None), ('junk', None)):
            row = {**user, 'home_order': stored}
            with self.subTest(stored=stored), \
                 patch('app.api.routes.auth.authenticate_user_from_json', return_value=(True, row, 'ok')), \
                 patch('app.api.routes.auth.create_token', return_value='t'), \
                 patch('app.api.routes.auth.get_user_by_id', return_value=row):
                self.assertEqual(self.client.post('/api/auth/login', json={}).get_json()['user']['home_order'], expected)
                self.assertEqual(self.get_json('/api/auth/verify')['user']['home_order'], expected)


if __name__ == '__main__':
    unittest.main()
