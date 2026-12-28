"""Password reset: emailed single-use links.

Only a hash of each link's token is stored, as for sign-in tokens, so a leaked database can't be
used to take over accounts.
"""
import hashlib
import secrets
import threading
from typing import Dict, Optional

from werkzeug.security import generate_password_hash

from app.config import PASSWORD_RESET_EMAIL_LIMIT, PASSWORD_RESET_EXPIRY_MINUTES, site_url
from app.db import get_db
from app.services.email import send_email
from app.utils.rate_limit import RateLimiter

# Per account, on top of the route's per-IP limit, so nobody can flood someone else's inbox.
email_limiter = RateLimiter(*PASSWORD_RESET_EMAIL_LIMIT)


def _hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def find_account(email: str) -> Optional[Dict]:
    """The account's id, email and password hash, or None. Raises when the database can't say, so an outage isn't
    reported as "check your inbox"."""
    conn = get_db()
    try:
        return conn.execute('SELECT id, email, password FROM users WHERE email = %s', (email,)).fetchone()
    finally:
        conn.close()


def create_reset_token(user_id: int, password_hash: str) -> Optional[str]:
    """None if the password is no longer `password_hash`, the one when the link was asked for: a reset ends
    every link asked for before it, including one still being made. Until then earlier links stay valid,
    as emails can arrive out of order."""
    token = secrets.token_urlsafe(32)
    conn = get_db()
    try:
        # Locked and rechecked first, like create_token in app/auth.py.
        if not conn.execute(
            'SELECT 1 FROM users WHERE id = %s AND password = %s FOR SHARE', (user_id, password_hash)
        ).fetchone():
            return None
        conn.execute('DELETE FROM password_reset_tokens WHERE expires_at <= NOW()')
        conn.execute(
            'INSERT INTO password_reset_tokens (token_hash, user_id, expires_at) '
            'VALUES (%s, %s, NOW() + make_interval(mins => %s))',
            (_hash_token(token), user_id, PASSWORD_RESET_EXPIRY_MINUTES)
        )
        conn.commit()
        return token
    finally:
        conn.close()


def send_reset_email(user_id: int, email: str, password_hash: str) -> None:
    try:
        token = create_reset_token(user_id, password_hash)
        if not token:
            return
        # After #, so the token is never sent to a web server, its logs or a Referer header. The site
        # address comes from config: building it from the request would let a forged Host pick it.
        link = f'{site_url()}/reset-password#token={token}'
        expiry = f'It works once and expires in {PASSWORD_RESET_EXPIRY_MINUTES} minutes.'
        ignore = "If you didn't ask for this, ignore this email and your password stays the same."
        send_email(
            email,
            'Reset your CourtVision password',
            f'Choose a new CourtVision password here:\n\n{link}\n\n{expiry}\n\n{ignore}\n',
            f'<p>Choose a new CourtVision password:</p><p><a href="{link}">Reset password</a></p>'
            f'<p>{expiry}</p><p>{ignore}</p>',
        )
    except Exception as e:
        print(f"Error sending password reset email: {e}")


def request_reset(email: str) -> None:
    """Email a reset link if `email` has an account. Raises only when the database is unavailable.

    The slow part runs in the background, so response time doesn't reveal whether the account exists.
    """
    account = find_account(email)
    if account and email_limiter.hit(str(account['id']))[0]:
        threading.Thread(target=send_reset_email,
                         args=(account['id'], account['email'], account['password'])).start()


def reset_password(token: str, password: str) -> bool:
    """Set a new password and sign the account out everywhere. False when the link is unknown, used or
    expired. One transaction: a failure part-way leaves the old password and the link working."""
    conn = get_db()
    try:
        row = conn.execute(
            'SELECT user_id FROM password_reset_tokens WHERE token_hash = %s AND expires_at > NOW()',
            (_hash_token(token),)
        ).fetchone()
        if not row:
            return False
        user_id = row['user_id']
        # Lock the account before touching its tokens, so resets (even with different links) take turns
        # instead of deadlocking.
        conn.execute('SELECT 1 FROM users WHERE id = %s FOR NO KEY UPDATE', (user_id,))
        # Check again now that it's our turn: DELETE ... RETURNING tests and uses up the link in one step.
        if not conn.execute(
            'DELETE FROM password_reset_tokens WHERE token_hash = %s AND expires_at > NOW() RETURNING user_id',
            (_hash_token(token),)
        ).fetchone():
            return False
        conn.execute('UPDATE users SET password = %s WHERE id = %s',
                     (generate_password_hash(password, method='pbkdf2:sha256'), user_id))
        # Live tokens only: expired ones are useless, and the routine clean-ups that delete those could
        # otherwise deadlock with this.
        conn.execute('DELETE FROM password_reset_tokens WHERE user_id = %s AND expires_at > NOW()', (user_id,))
        conn.execute('DELETE FROM auth_tokens WHERE user_id = %s AND expires_at > NOW()', (user_id,))
        conn.commit()
        return True
    finally:
        conn.close()
