import { useEffect, useState } from 'react';
import { buildApiUrl } from '../config/api';
import { authHeaders, expireSession, getAuthToken, isAuthenticated } from '../utils/auth';

/**
 * Every player's projected line for one game, from the per-game model's daily cache
 * (/api/game-predictions?game_id=…). Signed-in only, like the full predictions list: the API
 * gives signed-out visitors a short preview, so this reports 'locked' instead.
 *
 * One request feeds both places that show projections (the Matchup and Projections sub-tabs),
 * which is why it lives in a hook the preview calls once rather than inside each card.
 *
 * Returns { status: 'locked' | 'loading' | 'ready' | 'unavailable' | 'error', rows? }
 */
const LIMIT = 40; // a whole game is about 30 rows

export function useGameProjections(gameId) {
  const signedIn = isAuthenticated();
  const [state, setState] = useState({ status: signedIn ? 'loading' : 'locked' });

  useEffect(() => {
    if (!signedIn) {
      setState({ status: 'locked' });
      return undefined;
    }
    const controller = new AbortController();
    const token = getAuthToken();
    const params = new URLSearchParams({ game_id: String(gameId), limit: String(LIMIT), sort_by: 'predicted_pts', sort_order: 'desc' });
    setState({ status: 'loading' });
    fetch(buildApiUrl(`game-predictions?${params}`), { signal: controller.signal, headers: authHeaders() })
      .then(async response => {
        if (response.status === 503) return setState({ status: 'unavailable' });
        if (!response.ok) throw new Error('Failed to load projections');
        const body = await response.json();
        if (controller.signal.aborted) return undefined;
        // A stored token the server rejected has expired: drop it and show the sign-in card.
        if (body.preview && expireSession(token)) return setState({ status: 'locked' });
        return setState({ status: 'ready', rows: body.predictions || [] });
      })
      .catch(() => { if (!controller.signal.aborted) setState({ status: 'error' }); });
    return () => controller.abort();
  }, [gameId, signedIn]);

  return state;
}
