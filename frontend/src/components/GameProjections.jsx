import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import LockIcon from './LockIcon';
import PlayerHeadshot from './PlayerHeadshot';
import TeamLogo from './TeamLogo';
import { buildApiUrl } from '../config/api';
import { authHeaders, expireSession, getAuthToken, isAuthenticated } from '../utils/auth';
import { teamNickname } from '../utils/broadcast';
import { playerPath } from '../utils/playerPage';
import { projectionsByTeam } from '../utils/preview';

/**
 * Each player's projected line for this one game, from the per-game model's daily cache
 * (/api/game-predictions?game_id=…). Signed-in only, like the full predictions list: the API
 * gives signed-out visitors a short preview, so this card asks them to log in instead.
 * Players ruled out are already left off by the API.
 */
const COLUMNS = [['minutes', 'MIN'], ['pts', 'PTS'], ['reb', 'REB'], ['ast', 'AST'], ['fg3m', '3PM']];
const LIMIT = 40; // a whole game is about 30 rows

const oneDecimal = value => (Number.isFinite(Number(value)) && value !== null ? Number(value).toFixed(1) : '–');

export default function GameProjections({ gameId, awayTri, homeTri }) {
  const { pathname } = useLocation();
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

  return (
    <section className="gp-proj" aria-label="Projected player stats">
      <h3 className="gc-card-title">Projected player stats</h3>
      {state.status === 'locked' && (
        <div className="gp-locked">
          <span className="gp-locked-icon"><LockIcon size={28} /></span>
          <p>Log in to see every player&rsquo;s projected line for this game.</p>
          <div className="gp-locked-actions">
            <Link to="/login" state={{ from: pathname }} className="empty-cta">Log In</Link>
            <Link to="/create-account" state={{ from: pathname }} className="empty-cta prediction-auth-secondary">Create Account</Link>
          </div>
        </div>
      )}
      {state.status === 'loading' && <p className="gp-empty">Loading projections…</p>}
      {state.status === 'error' && <p className="gp-empty">Could not load the projections.</p>}
      {state.status === 'unavailable' && <p className="gp-empty">Projections are not available right now.</p>}
      {state.status === 'ready' && (
        state.rows.length ? (
          <>
            <div className="gp-proj-teams">
              <TeamTable tricode={awayTri} rows={projectionsByTeam(state.rows, awayTri, homeTri).away} />
              <TeamTable tricode={homeTri} rows={projectionsByTeam(state.rows, awayTri, homeTri).home} />
            </div>
            <p className="gp-note">From the per-game model, which updates daily. Players ruled out are left off.</p>
          </>
        ) : <p className="gp-empty">Projections for this game are published the day before tip-off.</p>
      )}
    </section>
  );
}

function TeamTable({ tricode, rows }) {
  return (
    <div className="gp-proj-team">
      <span className="gp-teamhead"><TeamLogo tricode={tricode} />{teamNickname(tricode)}</span>
      {rows.length ? (
        <table>
          <thead>
            <tr><th>Player</th>{COLUMNS.map(([key, label]) => <th key={key}>{label}</th>)}</tr>
          </thead>
          <tbody>
            {rows.map(row => (
              <tr key={row.id || row.name}>
                <td>
                  <Link to={playerPath(row)} className="gp-proj-player">
                    <PlayerHeadshot playerId={row.id} name={row.name} />
                    <span>{row.name}</span>
                  </Link>
                </td>
                {COLUMNS.map(([key]) => (
                  <td key={key} data-numeric className={key === 'pts' ? 'is-key' : ''}>{oneDecimal(row[`predicted_${key}`])}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      ) : <p className="gp-empty">No projections for this team.</p>}
    </div>
  );
}
