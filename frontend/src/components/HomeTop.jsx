import { Link } from 'react-router-dom';
import PageHero from './PageHero';
import PlayerSearch from './PlayerSearch';

// The signed-in top of Home: what is on today, the player search and two ways on. The court lines are
// the intro's, drawn once at half strength; nothing here follows the scroll.
export default function HomeTop({ summary, onPlayerClick }) {
  return (
    <section className="hm-top" aria-label="Today">
      <div className="hm-top-court" aria-hidden="true">
        <svg viewBox="0 0 1920 260" preserveAspectRatio="xMidYMid slice" fill="none" stroke="currentColor" strokeWidth="3">
          <line className="cv-svg-line" x1="960" y1="0" x2="960" y2="260" />
          <circle className="cv-svg-line cv-svg-dl1" cx="960" cy="130" r="130" />
        </svg>
      </div>
      <div className="hm-top-inner">
        {/* A no-break space holds the line's height until today's games are known. */}
        <PageHero title="Today in" accent="the NBA" lead={summary || '\u00a0'} />
        <div className="hm-top-tools">
          <PlayerSearch onSelect={onPlayerClick} />
          <div className="hm-top-actions">
            <Link to="/favourites" className="hm-link">My favourites</Link>
            <Link to="/predictions/games" className="hm-link">Next-game projections</Link>
          </div>
        </div>
      </div>
    </section>
  );
}
