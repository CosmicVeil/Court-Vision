import { Link } from 'react-router-dom';
import PlayerHeadshot from './PlayerHeadshot';
import TeamLogo from './TeamLogo';
import { shortName } from '../utils/leaders';
import { playerPath } from '../utils/playerPage';
import { getTeamPath } from '../utils/team';

/**
 * Head-to-head leaders, ESPN style: the away player's face, name and number on the left,
 * the stat in the middle, the home player on the right. Used for game leaders during and
 * after a game, and for season leaders before it (rows come from utils/leaders).
 */
function Side({ player, align }) {
  if (!player) return <div className={`lead-side is-${align} is-empty`} />;
  return (
    <Link to={playerPath({ id: player.playerId, name: player.name })} className={`lead-side is-${align}`}>
      <PlayerHeadshot playerId={player.playerId} name={player.name} className="lead-face" />
      <div className="lead-info">
        <span className="lead-name">
          {shortName(player.name)}
          {player.jersey ? <span className="lead-jersey"> #{player.jersey}</span> : null}
          {player.out && <span className="lead-out" title="Out">O</span>}
        </span>
        {player.sub ? <span className="lead-sub">{player.sub}</span> : null}
      </div>
    </Link>
  );
}

export default function LeadersCompare({ rows, awayTricode, homeTricode, title, middle }) {
  if (!rows.length) return null;
  return (
    <section className="leaders" aria-label={title}>
      <h3 className="gc-card-title">{title}</h3>
      <div className="leaders-head">
        <Link to={getTeamPath(awayTricode)} className="leaders-team"><TeamLogo tricode={awayTricode} />{awayTricode}</Link>
        <span className="leaders-middle">{middle}</span>
        <Link to={getTeamPath(homeTricode)} className="leaders-team">{homeTricode}<TeamLogo tricode={homeTricode} /></Link>
      </div>
      {rows.map(row => {
        const a = row.away?.value ?? -1;
        const h = row.home?.value ?? -1;
        return (
          <div className="lead-row" key={row.key}>
            <Side player={row.away} align="away" />
            <span className={`lead-value ${a > h ? 'is-lead' : ''}`} data-numeric>{row.away?.display ?? '–'}</span>
            <span className="lead-label">{row.label}</span>
            <span className={`lead-value ${h > a ? 'is-lead' : ''}`} data-numeric>{row.home?.display ?? '–'}</span>
            <Side player={row.home} align="home" />
          </div>
        );
      })}
    </section>
  );
}
