import { Link } from 'react-router-dom';
import TeamLogo from './TeamLogo';
import { matchupColors } from '../utils/teamColors';
import { teamNickname } from '../utils/broadcast';
import { statNumber } from '../utils/statCompare';
import { getTeamPath } from '../utils/team';

/**
 * Two teams, stat by stat: the values on either side of the label, and one split bar per
 * row showing who has more. The better side's number is bold (lower is better for turnovers
 * and points against).
 *
 * rows: [{ label, away, home, lowerIsBetter? }]   (values print as given; bars use statNumber)
 */
export default function StatCompare({ rows, awayTricode, homeTricode, title = 'Team stats' }) {
  const shown = rows.filter(row => (row.away ?? '') !== '' || (row.home ?? '') !== '');
  if (!shown.length) return null;
  const { away: awayColor, home: homeColor } = matchupColors(awayTricode, homeTricode);
  return (
    <section className="statcmp" aria-label={title}>
      <h3 className="gc-card-title">{title}</h3>
      <div className="statcmp-teams">
        <Link to={getTeamPath(awayTricode)}><TeamLogo tricode={awayTricode} />{teamNickname(awayTricode)}</Link>
        <Link to={getTeamPath(homeTricode)}>{teamNickname(homeTricode)}<TeamLogo tricode={homeTricode} /></Link>
      </div>
      {shown.map(row => {
        const a = statNumber(row.away);
        const h = statNumber(row.home);
        const total = (a ?? 0) + (h ?? 0);
        const awayShare = total > 0 ? ((a ?? 0) / total) * 100 : 50;
        let lead = null;
        if (a !== null && h !== null && a !== h) lead = (a > h) !== Boolean(row.lowerIsBetter) ? 'away' : 'home';
        return (
          <div className="statcmp-row" key={row.label}>
            <span className={`statcmp-val ${lead === 'away' ? 'is-lead' : ''}`} data-numeric>{row.away ?? '–'}</span>
            <span className="statcmp-label">{row.label}</span>
            <span className={`statcmp-val is-home ${lead === 'home' ? 'is-lead' : ''}`} data-numeric>{row.home ?? '–'}</span>
            <span className="statcmp-bar" aria-hidden="true">
              <span style={{ width: `${awayShare}%`, background: awayColor }} />
              <span style={{ width: `${100 - awayShare}%`, background: homeColor }} />
            </span>
          </div>
        );
      })}
    </section>
  );
}
