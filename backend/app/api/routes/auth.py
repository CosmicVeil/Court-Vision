from flask import Blueprint, jsonify, request

from app.auth import create_token, invalidate_token, require_auth
from app.config import LOGIN_RATE_LIMIT, PASSWORD_RESET_RATE_LIMIT, SIGNUP_RATE_LIMIT
from app.db import (
    authenticate_user_from_json, check_password_for_user, create_user_from_json, delete_user, get_user_by_id,
    parse_signup_json,
)
from app.services.email import can_send_email
from app.services.password_reset import request_reset, reset_password as set_password_from_link
from app.utils.fantasy import describe_setting
from app.utils.home_order import normalize_home_order
from app.utils.rate_limit import RateLimiter, rate_limit

bp = Blueprint('auth', __name__, url_prefix='/api/auth')

# Per-IP limits that slow password guessing and mass account creation. Login counts only failed
# attempts; signup counts every attempt that reaches the database (new accounts and taken emails,
# which would otherwise let anyone probe which emails are registered), but not invalid input.
login_limiter = RateLimiter(*LOGIN_RATE_LIMIT)
signup_limiter = RateLimiter(*SIGNUP_RATE_LIMIT)
# Account deletion re-checks the password, so wrong guesses there are limited like failed logins.
delete_limiter = RateLimiter(*LOGIN_RATE_LIMIT)
forgot_limiter = RateLimiter(*PASSWORD_RESET_RATE_LIMIT)
reset_limiter = RateLimiter(*LOGIN_RATE_LIMIT)


def _public_user(user):
    """The user as sent to the browser, with their fantasy scoring spelled out (label + weights) and
    a Home order the frontend can use as it is (or None for automatic). Never the password hash."""
    return {**{k: v for k, v in user.items() if k != 'password'}, 'fantasy_scoring': describe_setting(user.get('fantasy_scoring')),
            'home_order': normalize_home_order(user.get('home_order'))}


@bp.route('/signup', methods=['POST'])
@rate_limit(signup_limiter, counts=lambda status: status != 422)
def signup():
    try:
        valid, _, message = parse_signup_json()
        if not valid:
            return jsonify({'success': False, 'message': message}), 422
        success, user, message = create_user_from_json()
        if success:
            token = create_token(user['id'])
            return jsonify({'success': True, 'user': _public_user(user), 'token': token, 'message': message}), 201
        return jsonify({'success': False, 'message': message}), 400
    except Exception as e:
        print(f"Signup error: {e}")
        return jsonify({'success': False, 'message': 'Error creating account'}), 500


@bp.route('/login', methods=['POST'])
@rate_limit(login_limiter, counts=lambda status: status != 200)
def login():
    try:
        success, user, message = authenticate_user_from_json()
        if success:
            token = create_token(user['id'], user['password'])
            if not token:
                return jsonify({'success': False, 'message': 'Your password was just changed. Log in again.'}), 401
            return jsonify({'success': True, 'user': _public_user(user), 'token': token, 'message': message}), 200
        return jsonify({'success': False, 'message': message}), 401
    except Exception as e:
        print(f"Login error: {e}")
        return jsonify({'success': False, 'message': 'Error logging in'}), 500


@bp.route('/forgot-password', methods=['POST'])
@rate_limit(forgot_limiter, counts=lambda status: status == 200)
def forgot_password():
    """Email a reset link. The answer is the same whether or not the address has an account."""
    data = request.get_json(silent=True)
    email = data.get('email') if isinstance(data, dict) else None
    if not isinstance(email, str) or '@' not in email:
        return jsonify({'success': False, 'message': 'Valid email is required'}), 422
    if not can_send_email():
        print('Forgot password error: RESEND_API_KEY is not set (EMAIL_TO_CONSOLE=true for local development)')
        return jsonify({'success': False, 'message': "Password reset isn't available right now"}), 503
    try:
        request_reset(email.strip())
    except Exception as e:
        print(f"Forgot password error: {e}")
        return jsonify({'success': False, 'message': 'Accounts are temporarily unavailable'}), 503
    return jsonify({'success': True, 'message': 'If that email has an account, a reset link is on its way.'}), 200


@bp.route('/reset-password', methods=['POST'])
@rate_limit(reset_limiter, counts=lambda status: status == 400)
def reset_password():
    data = request.get_json(silent=True)
    data = data if isinstance(data, dict) else {}
    token, password = data.get('token'), data.get('password')
    # Stripped like signup and login do, or a password with outer spaces could never log in.
    password = password.strip() if isinstance(password, str) else ''
    if len(password) < 6:
        return jsonify({'success': False, 'message': 'Password must be at least 6 characters'}), 422
    try:
        done = isinstance(token, str) and set_password_from_link(token, password)
    except Exception as e:
        print(f"Reset password error: {e}")
        return jsonify({'success': False, 'message': 'Accounts are temporarily unavailable'}), 503
    if not done:
        return jsonify({'success': False, 'message': 'This reset link has expired or was already used'}), 400
    return jsonify({'success': True, 'message': 'Password changed'}), 200


@bp.route('/logout', methods=['POST'])
@require_auth
def logout():
    auth_header = request.headers.get('Authorization')
    if auth_header and auth_header.startswith('Bearer '):
        token = auth_header.split(' ')[1]
        invalidate_token(token)
    return jsonify({'success': True, 'message': 'Logged out successfully'}), 200


@bp.route('/verify', methods=['GET'])
@require_auth
def verify():
    user = get_user_by_id(request.user_id)
    if user:
        return jsonify({'authenticated': True, 'user': _public_user(user)}), 200
    return jsonify({'authenticated': False, 'message': 'User not found'}), 401


@bp.route('/account', methods=['DELETE'])
@require_auth
@rate_limit(delete_limiter, counts=lambda status: status == 403)
def delete_account():
    """Permanently delete the signed-in user's account and everything stored with it.

    The token proves who is asking; the password re-confirms it's really them, so a leaked or
    stolen token (it lives in localStorage) can't erase an account on its own.
    """
    password = (request.get_json(silent=True) or {}).get('password')
    if not isinstance(password, str) or not password:
        return jsonify({'success': False, 'message': 'Enter your password to delete your account'}), 400
    if not check_password_for_user(request.user_id, password):
        return jsonify({'success': False, 'message': 'Incorrect password'}), 403
    if not delete_user(request.user_id):
        return jsonify({'success': False, 'message': 'Could not delete your account'}), 500
    return jsonify({'success': True, 'message': 'Your account has been deleted'}), 200
