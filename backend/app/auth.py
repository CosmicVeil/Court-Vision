"""Bearer tokens stored hashed in Postgres and the @require_auth route decorator."""
import hashlib
import secrets
from functools import wraps
from typing import Optional

from flask import jsonify, request

from app.config import TOKEN_EXPIRY_HOURS
from app.db import get_db


def _hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def create_token(user_id: int, password_hash: Optional[str] = None) -> Optional[str]:
    """Start a session. With `password_hash` (the hash login checked the password against), returns None
    if the password has changed since, so a login can't outlive a password reset it overlapped with."""
    token = secrets.token_urlsafe(32)
    conn = None
    try:
        conn = get_db()
        # FOR SHARE makes a password reset wait until this token is saved, so it deletes it too; if the
        # reset came first, this waits and then finds the new hash. First statement, so that nothing is
        # locked while waiting.
        if password_hash is not None and not conn.execute(
            'SELECT 1 FROM users WHERE id = %s AND password = %s FOR SHARE', (user_id, password_hash)
        ).fetchone():
            return None
        conn.execute('DELETE FROM auth_tokens WHERE expires_at <= NOW()')
        conn.execute(
            'INSERT INTO auth_tokens (token_hash, user_id, expires_at) '
            'VALUES (%s, %s, NOW() + make_interval(hours => %s))',
            (_hash_token(token), user_id, TOKEN_EXPIRY_HOURS)
        )
        conn.commit()
        return token
    finally:
        if conn:
            conn.close()


def validate_token(token: str) -> Optional[int]:
    """The token's user id, or None when it is unknown or expired. Raises when the database can't
    say: that is not the same as a bad token, and must not sign anyone out."""
    conn = None
    try:
        conn = get_db()
        row = conn.execute(
            'SELECT user_id FROM auth_tokens WHERE token_hash = %s AND expires_at > NOW()',
            (_hash_token(token),)
        ).fetchone()
        return row['user_id'] if row else None
    finally:
        if conn:
            conn.close()


def invalidate_token(token: str):
    conn = None
    try:
        conn = get_db()
        conn.execute('DELETE FROM auth_tokens WHERE token_hash = %s', (_hash_token(token),))
        conn.commit()
    except Exception as e:
        print(f"Error in invalidate_token: {e}")
    finally:
        if conn:
            conn.close()


def require_auth(f):
    @wraps(f)
    def decorated_function(*args, **kwargs):
        auth_header = request.headers.get('Authorization')
        if not auth_header or not auth_header.startswith('Bearer '):
            return jsonify({'success': False, 'message': 'No token provided'}), 401

        token = auth_header.split(' ')[1]
        try:
            user_id = validate_token(token)
        except Exception as e:
            print(f"Error in validate_token: {e}")
            return jsonify({'success': False, 'message': 'Accounts are temporarily unavailable'}), 503

        if not user_id:
            return jsonify({'success': False, 'message': 'Invalid or expired token'}), 401

        request.user_id = user_id
        return f(*args, **kwargs)

    return decorated_function


def optional_auth(f):
    """Attach request.user_id when a valid Bearer token is present, else leave it None.

    Unlike require_auth this never rejects the request, so a route can serve a
    limited public preview to signed-out callers and the full data to signed-in
    ones by branching on request.user_id.
    """
    @wraps(f)
    def decorated_function(*args, **kwargs):
        request.user_id = None
        auth_header = request.headers.get('Authorization')
        if auth_header and auth_header.startswith('Bearer '):
            token = auth_header.split(' ')[1]
            try:
                request.user_id = validate_token(token)
            except Exception as e:
                print(f"Error in validate_token: {e}")
        return f(*args, **kwargs)

    return decorated_function
