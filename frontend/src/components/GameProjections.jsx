import { Link, useLocation } from 'react-router-dom';
import LeadersCompare from './LeadersCompare';
import LockIcon from './LockIcon';
import PlayerHeadshot from './PlayerHeadshot';
import TeamLogo from './TeamLogo';
import { teamNickname } from '../utils/broadcast';
import { projectedLeaderRows } from '../utils/leaders';
import { playerPath } from '../utils/playerPage';
import { projectionsByTeam } from '../utils/preview';
import { getTeamPath } from '../utils/team';

/**
 * The per-game model's projections for this game, in two sizes. Both take the state from
 * useGameProjections (one request, owned by the preview):
 *
 *   <ProjectedLeaders>  each team's top projected scorer, rebounder, passer and shooter (Matchup tab)
 *   <GameProjections>   every player's projected line, team by team (Projections tab)
 *
 * Players ruled out are already left off by the API.
 */
const COLUMNS = [['minutes', 'MIN'], ['pts', 'PTS'], ['reb', 'REB'], ['ast', 'AST'], ['fg3m', '3PM']];

const oneDecimal = value => (Number.isFinite(Number(value)) && value !== null ? Number(value).toFixed(1) : '–');

function Locked() {
  const { pathname } = useLocation();
  return (
    <div className="gp-locked">
      <span className="gp-locked-icon"><LockIcon size={28} /></span>
      <p>Log in to see every player&rsquo;s projected line for this game.</p>
      <div className="gp-locked-actions">
        <Link to="/login" state={{ from: pathname }} className="empty-cta">Log In</Link>
        <Link to="/create-account" state={{ from: pathname }} className="empty-cta prediction-auth-secondary">Create Account</Link>
      </div>
    </div>
  );
}

// Loading, locked and failure states are the same for both cards.
function Status({ state }) {
  if (state.status === 'locked') return <Locked />;
  if (state.status === 'loading') return <p className="gp-empty">Loading projections…</p>;
  if (state.status === 'error') return <p className="gp-empty">Could not load the projections.</p>;
  if (state.status === 'unavailable') return <p className="gp-empty">Projections are not available right now.</p>;
  if (!state.rows?.length) return <p className="gp-empty">Projections for this game are published the day before tip-off.</p>;
  return null;
}

export function ProjectedLeaders({ state, awayTri, homeTri }) {
  const ready = state.status === 'ready' && state.rows?.length;
  return (
    <section className="gp-proj" aria-label="Projected leaders">
      {ready ? (
        <LeadersCompare rows={projectedLeaderRows(state.rows, awayTri, homeTri)} awayTricode={awayTri} homeTricode={homeTri}
          title="Projected leaders" middle="This game" />
      ) : (
        <>
          <h3 className="gc-card-title">Projected leaders</h3>
          <Status state={state} />
        </>
      )}
      {ready && <p className="gp-note">Each team&rsquo;s highest projection for this game, from the per-game model.</p>}
    </section>
  );
}

export default function GameProjections({ state, awayTri, homeTri }) {
  const ready = state.status === 'ready' && state.rows?.length;
  const byTeam = ready ? projectionsByTeam(state.rows, awayTri, homeTri) : null;
  return (
    <section className="gp-proj" aria-label="Projected player stats">
      <h3 className="gc-card-title">Projected player stats</h3>
      {ready ? (
        <>
          <div className="gp-proj-teams">
            <TeamTable tricode={awayTri} rows={byTeam.away} />
            <TeamTable tricode={homeTri} rows={byTeam.home} />
          </div>
          <p className="gp-note">From the per-game model, which updates daily. Players ruled out are left off.</p>
        </>
      ) : <Status state={state} />}
    </section>
  );
}

function TeamTable({ tricode, rows }) {
  return (
    <div className="gp-proj-team">
      <Link to={getTeamPath(tricode)} className="gp-teamhead"><TeamLogo tricode={tricode} />{teamNickname(tricode)}</Link>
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
