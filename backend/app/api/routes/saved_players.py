from flask import Blueprint, jsonify, request

from app import state
from app.api.helpers import get_player_stats_summary, request_weights, sanitize_string
from app.auth import require_auth
from app.db import get_saved_players, remove_saved_player, save_player
from app.utils.player_names import fix_mojibake

bp = Blueprint('saved_players', __name__, url_prefix='/api/players/saved')

MAX_PLAYER_ID = 999_999_999


def _player_id(value):
    """An NBA.com person ID from JSON (2544 or "2544"), or None when it isn't one."""
    if isinstance(value, bool) or not isinstance(value, (int, str)):
        return None
    try:
        player_id = int(value)
    except ValueError:
        return None
    return player_id if 0 < player_id <= MAX_PLAYER_ID else None


def _latest_rows(player_ids):
    """{player id: (season end year, stats row)} from each player's most recent season."""
    latest = {}
    seasons = state.multi_season_data or {}
    newest = max(seasons, default=None)
    sources = [(year, seasons[year]) for year in sorted(seasons)]
    sources += [(newest, state.nba_data or []), (state.current_season_year, state.current_season_data or [])]
    for year, rows in sources:
        for row in rows:
            if row.get('PLAYER_ID') in player_ids:
                latest[row['PLAYER_ID']] = (year, row)
    return latest


@bp.route('', methods=['GET'])
@require_auth
def get_saved():
    """Saved players joined with today's stats. Only who was saved is stored, so the numbers are
    never older than the rest of the site; a player we have no stats for comes back without them."""
    players = get_saved_players(request.user_id)
    if players is None:
        return jsonify({'success': False, 'message': 'Could not load your saved players'}), 503
    latest = _latest_rows({player['player_id'] for player in players})
    teams = state.current_player_teams()
    weights = request_weights()
    result = []
    for player in players:
        player_id = player['player_id']
        entry = {
            'player_id': player_id,
            'player_name': fix_mojibake(player['player_name']),
            'team': player['team'],
            'position': player['position'],
        }
        if player_id in latest:
            season, row = latest[player_id]
            summary = get_player_stats_summary(row, weights)
            entry.update({key: summary[key] for key in ('age', 'stats', 'trends')}, season=season)
            entry.update({key: summary[key] for key in ('team', 'position') if summary[key] not in (None, '', 'UNK')})
        entry['team'] = teams.get(player_id, entry['team'])
        result.append(entry)
    return jsonify({'success': True, 'saved_players': result}), 200


@bp.route('', methods=['POST'])
@require_auth
def add_saved():
    data = request.get_json(silent=True)
    if not isinstance(data, dict) or not data:
        return jsonify({'success': False, 'message': 'No data provided'}), 400
    player_id = _player_id(data.get('player_id'))
    if player_id is None:
        return jsonify({'success': False, 'message': 'A valid player_id is required'}), 400
    name, team, position = (sanitize_string(data.get(key)) for key in ('player_name', 'team', 'position'))
    success, message = save_player(request.user_id, player_id, name, team, position)
    return jsonify({'success': success, 'message': message}), 200 if success else 500


@bp.route('/<int:player_id>', methods=['DELETE'])
@require_auth
def delete_saved(player_id):
    success, message = remove_saved_player(request.user_id, player_id)
    return jsonify({'success': success, 'message': message}), 200 if success else 500
