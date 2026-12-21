"""Account settings: the signed-in user's fantasy scoring and the order of their Home sections."""
from flask import Blueprint, jsonify, request

from app.auth import require_auth
from app.db import get_user_by_id, set_fantasy_scoring, set_home_order
from app.utils.fantasy import PER_GAME_KEYS, SCORING_PRESETS, describe_setting, normalize_setting
from app.utils.home_order import normalize_home_order

bp = Blueprint('profile', __name__, url_prefix='/api/profile')


def _presets():
    return [{'id': preset_id, **preset} for preset_id, preset in SCORING_PRESETS.items()]


@bp.route('/scoring', methods=['GET'])
@require_auth
def get_scoring():
    user = get_user_by_id(request.user_id) or {}
    return jsonify({
        'scoring': describe_setting(user.get('fantasy_scoring')),
        'presets': _presets(),
        'stats': list(PER_GAME_KEYS),
    }), 200


@bp.route('/scoring', methods=['PUT'])
@require_auth
def put_scoring():
    setting = normalize_setting(request.get_json(silent=True))
    if setting is None:
        return jsonify({'success': False, 'message': 'Choose a preset or send custom weights'}), 400
    if not set_fantasy_scoring(request.user_id, setting):
        return jsonify({'success': False, 'message': 'Could not save your scoring'}), 500
    return jsonify({'success': True, 'scoring': describe_setting(setting)}), 200


@bp.route('/home-order', methods=['GET'])
@require_auth
def get_home_order():
    user = get_user_by_id(request.user_id)
    # Not "automatic": the browser would replace its copy of the real order with that.
    if user is None:
        return jsonify({'success': False, 'message': 'Could not load your home page order'}), 500
    return jsonify({'order': normalize_home_order(user.get('home_order'))}), 200


@bp.route('/home-order', methods=['PUT'])
@require_auth
def put_home_order():
    """{"order": [every section id once]} saves an order; {"order": null} goes back to automatic."""
    body = request.get_json(silent=True)
    if not isinstance(body, dict) or 'order' not in body:
        return jsonify({'success': False, 'message': 'Send an order, or null for automatic'}), 400
    order = normalize_home_order(body['order'])
    if order is None and body['order'] is not None:
        return jsonify({'success': False, 'message': 'List every home page section exactly once'}), 400
    if not set_home_order(request.user_id, order):
        return jsonify({'success': False, 'message': 'Could not save your home page order'}), 500
    return jsonify({'success': True, 'order': order}), 200
