import { teamColor } from '../utils/teamColors';
import { lastName } from '../utils/shotFilters';

/**
 * OnCourt — the current five on the floor for each team, with a possession
 * marker. Away on the left, home on the right, matching the court ends.
 * Class names and the --team variable match the styles in LiveGames.css.
 *
 * Props:
 *   onCourt     — { away: [player], home: [player] }, player { id, name, position }
 *   teams       — { away, home } tricodes
 *   possession  — tricode of the team with the ball (or '')
 */
export default function OnCourt({ onCourt = {}, teams = {}, possession = '' }) {
  const away = onCourt.away || [];
  const home = onCourt.home || [];
  if (!away.length && !home.length) return null;

  return (
    <div className="oncourt">
      <TeamColumn
        side="away"
        tricode={teams.away}
        players={away}
        hasBall={Boolean(possession) && possession === teams.away}
      />
      <TeamColumn
        side="home"
        tricode={teams.home}
        players={home}
        hasBall={Boolean(possession) && possession === teams.home}
      />
    </div>
  );
}

function TeamColumn({ side, tricode, players, hasBall }) {
  const color = teamColor(tricode);
  return (
    <div className={`oncourt-team side-${side} ${hasBall ? 'has-ball' : ''}`}
      style={{ '--team': color }}>
      <div className="oncourt-head">
        <span className="oncourt-tri">{tricode || '—'}</span>
        {hasBall && <span className="oncourt-ball">● BALL</span>}
      </div>
      {players.length ? (
        <ul className="oncourt-list">
          {players.map(player => (
            <li key={player.id || player.name} className="oncourt-player">
              {player.position && <span className="oncourt-pos">{player.position}</span>}
              <span className="oncourt-name">{displayName(player.name)}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="oncourt-empty">Lineup not available</p>
      )}
    </div>
  );
}

// "LeBron James" -> "L. James" to keep the column compact.
function displayName(name = '') {
  const parts = String(name).trim().split(/\s+/);
  if (parts.length < 2) return name;
  return `${parts[0][0]}. ${lastName(name)}`;
}
