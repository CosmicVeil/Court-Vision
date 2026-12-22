import { Link } from 'react-router-dom';
import PlayerHeadshot from './PlayerHeadshot';
import TeamLogo from './TeamLogo';
import { shortName } from '../utils/leaders';
import { kitColor } from '../utils/teamColors';
import { teamNickname } from '../utils/broadcast';
import { playerPath } from '../utils/playerPage';
import { TEAMS, getTeamPath } from '../utils/team';

/**
 * Who is on the floor, ESPN-style: full name, jersey, and the line they're
 * having. Away on the left, home on the right. Players open their player page,
 * the team name its team page.
 *
 * onCourt player: { id, name, playerId, jersey, position, pts, fg, reb, ast, pf }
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
  const color = kitColor(tricode, side);
  const nickname = teamNickname(tricode);
  const full = TEAMS[String(tricode || '').toUpperCase()]?.name || nickname;
  return (
    <div className={`oncourt-team side-${side} ${hasBall ? 'has-ball' : ''}`}
      style={{ '--team': color }}>
      <div className="oncourt-head">
        <Link to={getTeamPath(tricode)} className="oncourt-teamlink">
          <TeamLogo tricode={tricode} className="oncourt-logo" />
          <span className="oncourt-tri">{full}</span>
        </Link>
        {hasBall && <span className="oncourt-ball"><span className="oncourt-ball-dot" />Ball</span>}
      </div>
      {players.length ? (
        <table className="oncourt-table">
          <thead>
            <tr>
              <th>Player</th>
              <th>PTS</th>
              <th>FG</th>
              <th>REB</th>
              <th>AST</th>
              <th>PF</th>
            </tr>
          </thead>
          <tbody>
            {players.map(player => (
              <tr key={player.id || player.name}>
                <td>
                  <Link to={playerPath({ id: player.playerId, name: player.name })} className="oncourt-player">
                    <PlayerHeadshot playerId={player.playerId} name={player.name} />
                    <span className="oncourt-id">
                      <span className="oncourt-name">
                        <span className="oncourt-name-full">{player.name}</span>
                        <span className="oncourt-name-short" aria-hidden="true">{shortName(player.name)}</span>
                      </span>
                      <span className="oncourt-meta">
                        {player.jersey ? `#${player.jersey}` : ''}
                        {player.jersey && player.position ? ' · ' : ''}
                        {player.position || ''}
                      </span>
                    </span>
                  </Link>
                </td>
                <td data-numeric>{show(player.pts)}</td>
                <td data-numeric>{show(player.fg)}</td>
                <td data-numeric>{show(player.reb)}</td>
                <td data-numeric>{show(player.ast)}</td>
                <td data-numeric>{show(player.pf)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="oncourt-empty">Lineup not available</p>
      )}
    </div>
  );
}

function show(value) {
  return value === 0 || value ? value : '–';
}
