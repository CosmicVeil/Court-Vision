"""Password reset routes, service and email sending. The database and Resend are faked."""
import os
import unittest
from unittest.mock import MagicMock, patch

from werkzeug.security import check_password_hash

from app import create_app
from app.api.routes import auth as auth_route
from app.config import PASSWORD_RESET_EMAIL_LIMIT, PASSWORD_RESET_RATE_LIMIT
from app.services import email as email_service
from app.services import password_reset
from app.services.password_reset import _hash_token

ACCOUNT = {'id': 1, 'email': 'alice@example.com'}
LOCAL = {'EMAIL_TO_CONSOLE': 'true', 'RESEND_API_KEY': '', 'SITE_URL': ''}


class FakeConnection:
    """One user and their tokens; writes count only once committed, as in a real transaction."""

    def __init__(self, db):
        self.db = db
        self.state = {**db.state, 'reset': dict(db.state['reset'])}

    def execute(self, sql, params=()):
        sql = ' '.join(sql.split())
        if self.db.fail_on and sql.startswith(self.db.fail_on):
            raise RuntimeError('db down')
        result = MagicMock()
        reset = self.state['reset']
        if sql.startswith('SELECT id, email, password FROM users'):
            found = params[0] == ACCOUNT['email']
            result.fetchone.return_value = {**ACCOUNT, 'password': self.state['password']} if found else None
        elif sql == 'SELECT 1 FROM users WHERE id = %s AND password = %s FOR SHARE':
            result.fetchone.return_value = {'?column?': 1} if params[1] == self.state['password'] else None
        elif sql.startswith('SELECT user_id FROM password_reset_tokens WHERE token_hash = %s AND expires_at > NOW()'):
            result.fetchone.return_value = {'user_id': reset[params[0]]} if params[0] in reset else None
        elif sql == 'SELECT 1 FROM users WHERE id = %s FOR NO KEY UPDATE':
            if self.db.on_lock:
                self.db.on_lock(reset)
        elif sql.startswith('DELETE FROM password_reset_tokens WHERE token_hash = %s AND expires_at > NOW()'):
            user_id = reset.pop(params[0], None)
            result.fetchone.return_value = {'user_id': user_id} if user_id else None
        elif sql.startswith('DELETE FROM password_reset_tokens WHERE user_id'):
            self.state['reset'] = {h: u for h, u in reset.items() if u != params[0]}
        elif sql.startswith('DELETE FROM password_reset_tokens WHERE expires_at <= NOW()'):
            pass
        elif sql.startswith('INSERT INTO password_reset_tokens'):
            reset[params[0]] = params[1]
        elif sql.startswith('UPDATE users SET password'):
            self.state['password'] = params[0]
        elif sql.startswith('DELETE FROM auth_tokens WHERE user_id'):
            self.state['signed_in'] = False
        else:
            raise AssertionError(f'Unexpected SQL: {sql}')
        return result

    def commit(self):
        self.db.state = self.state

    def close(self):
        pass


class FakeDb:
    def __init__(self):
        self.state = {'reset': {}, 'password': 'old', 'signed_in': True}
        self.fail_on = None
        self.on_lock = None  # called with the reset tokens once the account is locked


class NowThread:
    """threading.Thread that runs its work at start(), so tests see the result."""

    def __init__(self, target, args):
        self.start = lambda: target(*args)


class PasswordResetTestCase(unittest.TestCase):
    def setUp(self):
        self.db = FakeDb()
        self.enterContext(patch.dict(os.environ, LOCAL))
        self.enterContext(patch.object(password_reset, 'get_db', side_effect=lambda: FakeConnection(self.db)))
        self.enterContext(patch.object(password_reset.threading, 'Thread', NowThread))
        self.send = self.enterContext(patch.object(password_reset, 'send_email'))
        self.enterContext(patch('builtins.print'))
        for limiter in (auth_route.forgot_limiter, auth_route.reset_limiter, password_reset.email_limiter):
            limiter.reset()
            self.addCleanup(limiter.reset)
        self.client = create_app(load_data=False).test_client()

    def forgot(self, email='alice@example.com'):
        return self.client.post('/api/auth/forgot-password', json={'email': email})

    def reset(self, token, password='new-password'):
        return self.client.post('/api/auth/reset-password', json={'token': token, 'password': password})

    def emailed_token(self):
        return self.send.call_args.args[2].split('#token=')[1].split()[0]


class ForgotPasswordTests(PasswordResetTestCase):
    def test_emails_the_account_a_link_and_stores_only_its_hash(self):
        self.assertEqual(self.forgot(' alice@example.com ').status_code, 200)

        to, _, text, html = self.send.call_args.args
        token = self.emailed_token()
        self.assertEqual(to, 'alice@example.com')
        self.assertIn(f'https://courtvision.works/reset-password#token={token}', text)
        self.assertIn(token, html)
        self.assertEqual(self.db.state['reset'], {_hash_token(token): 1})

    def test_no_link_if_the_password_changed_before_it_was_made(self):
        class LateThread(NowThread):
            def __init__(thread, target, args):
                def run():
                    self.db.state['password'] = 'changed-by-another-link'
                    target(*args)
                thread.start = run

        with patch.object(password_reset.threading, 'Thread', LateThread):
            self.assertEqual(self.forgot().status_code, 200)
        self.assertEqual(self.db.state['reset'], {})
        self.send.assert_not_called()

    def test_unknown_email_gets_the_same_answer_and_no_email(self):
        known, unknown = self.forgot(), self.forgot('nobody@example.com')

        self.assertEqual((known.status_code, known.get_json()), (unknown.status_code, unknown.get_json()))
        self.send.assert_called_once()

    def test_link_ignores_the_request_host(self):
        self.client.post('/api/auth/forgot-password', json={'email': 'alice@example.com'},
                         headers={'Host': 'evil.example', 'Origin': 'https://evil.example'})
        self.assertNotIn('evil.example', self.send.call_args.args[2])

    def test_a_failed_send_is_not_revealed(self):
        self.send.side_effect = RuntimeError('resend down')
        self.assertEqual(self.forgot().status_code, 200)

    def test_database_outage_is_503_for_everyone(self):
        self.db.fail_on = 'SELECT'
        self.assertEqual(self.forgot().status_code, 503)

    def test_without_a_key_or_console_opt_in_is_503(self):
        with patch.dict(os.environ, {'EMAIL_TO_CONSOLE': ''}):
            self.assertEqual(self.forgot().status_code, 503)
        self.send.assert_not_called()

    def test_invalid_input_is_422(self):
        for body in ({}, [], {'email': 5}, {'email': 'nope'}):
            with self.subTest(body=body):
                self.assertEqual(self.client.post('/api/auth/forgot-password', json=body).status_code, 422)

    def test_limited_per_ip(self):
        statuses = [self.forgot('nobody@example.com').status_code for _ in range(PASSWORD_RESET_RATE_LIMIT[0] + 1)]
        self.assertEqual(statuses, [200] * PASSWORD_RESET_RATE_LIMIT[0] + [429])

    def test_emails_limited_per_account_without_saying_so(self):
        for _ in range(PASSWORD_RESET_EMAIL_LIMIT[0] + 2):
            auth_route.forgot_limiter.reset()  # as if each came from another IP
            self.assertEqual(self.forgot().status_code, 200)
        self.assertEqual(self.send.call_count, PASSWORD_RESET_EMAIL_LIMIT[0])


class ResetPasswordTests(PasswordResetTestCase):
    def setUp(self):
        super().setUp()
        self.forgot()
        self.token = self.emailed_token()

    def test_changes_the_password_and_signs_out_everywhere(self):
        self.assertEqual(self.reset(self.token, ' new-password ').status_code, 200)

        # Stripped, as login strips what it checks.
        self.assertTrue(check_password_hash(self.db.state['password'], 'new-password'))
        self.assertFalse(self.db.state['signed_in'])

    def test_using_one_link_ends_them_all(self):
        self.forgot()
        self.assertEqual(self.reset(self.token).status_code, 200)

        self.assertEqual(self.reset(self.token).status_code, 400)
        self.assertEqual(self.reset(self.emailed_token()).status_code, 400)

    def test_link_used_up_while_waiting_for_the_account_is_400(self):
        self.db.on_lock = lambda tokens: tokens.clear()

        self.assertEqual(self.reset(self.token).status_code, 400)
        self.assertEqual(self.db.state['password'], 'old')

    def test_unknown_or_malformed_token_is_400(self):
        for token in ('wrong', '', None, 5):
            with self.subTest(token=token):
                self.assertEqual(self.reset(token).status_code, 400)
        self.assertEqual(self.db.state['password'], 'old')

    def test_short_password_keeps_the_link_usable(self):
        for password in ('12345', '  123  ', None, 123456):
            with self.subTest(password=password):
                self.assertEqual(self.reset(self.token, password).status_code, 422)
        self.assertEqual(self.reset(self.token).status_code, 200)

    def test_failure_part_way_changes_nothing(self):
        self.db.fail_on = 'DELETE FROM auth_tokens'
        self.assertEqual(self.reset(self.token).status_code, 503)
        self.assertEqual(self.db.state['password'], 'old')

        self.db.fail_on = None
        self.assertEqual(self.reset(self.token).status_code, 200)

    def test_wrong_links_are_rate_limited(self):
        statuses = [self.reset('wrong').status_code for _ in range(11)]
        self.assertEqual(statuses, [400] * 10 + [429])


class SendEmailTests(unittest.TestCase):
    MESSAGE = ('alice@example.com', 'Subject', 'secret link', '<p>secret link</p>')

    def test_posts_to_resend(self):
        with patch.dict(os.environ, {'RESEND_API_KEY': 'key', 'EMAIL_FROM': ''}), \
                patch.object(email_service.requests, 'post') as post:
            email_service.send_email(*self.MESSAGE)

        self.assertEqual(post.call_args.args, ('https://api.resend.com/emails',))
        self.assertEqual(post.call_args.kwargs['headers'], {'Authorization': 'Bearer key'})
        self.assertEqual(post.call_args.kwargs['json'], {
            'from': 'CourtVision <noreply@courtvision.works>', 'to': ['alice@example.com'],
            'subject': 'Subject', 'text': 'secret link', 'html': '<p>secret link</p>'})
        post.return_value.raise_for_status.assert_called_once_with()

    def test_without_a_key_prints_only_when_opted_in(self):
        with patch.dict(os.environ, LOCAL), patch('builtins.print') as printed:
            email_service.send_email(*self.MESSAGE)
            self.assertIn('secret link', printed.call_args.args[0])
            printed.reset_mock()
            with patch.dict(os.environ, {'EMAIL_TO_CONSOLE': ''}), self.assertRaises(RuntimeError):
                email_service.send_email(*self.MESSAGE)
            printed.assert_not_called()


if __name__ == '__main__':
    unittest.main()
