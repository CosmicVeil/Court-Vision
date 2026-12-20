import { Link } from 'react-router-dom';
import HomeModule from './HomeModule';
import { getRevealDelay } from '../utils/scrollReveal';

// needsAccount: the page shows signed-out visitors a sign-in card, so the link says so first.
const LINKS = [
  { to: '/games', label: 'Games', text: 'Live scores, the schedule and box scores' },
  { to: '/stats', label: 'Player stats', text: 'Season averages for every player' },
  { to: '/standings', label: 'Standings', text: 'Where every team stands' },
  { to: '/predictions', label: 'Season predictions', text: 'Projected averages for this season' },
  { to: '/predictions/games', label: 'Next-game projections', text: 'Projected stat lines, game by game' },
  { to: '/recommendations', label: 'Breakout picks', text: 'Players our model expects to improve most', needsAccount: true },
  { to: '/favourites', label: 'Favourites', text: 'The players you save, in one place', needsAccount: true },
];

export default function HomeExplore({ isLoggedIn }) {
  return (
    <HomeModule name="explore" title="Explore CourtVision" quiet>
      <ul className="hm-explore">
        {LINKS.map(({ to, label, text, needsAccount }, index) => (
          <li key={to} data-reveal style={{ '--reveal-delay': getRevealDelay(index, { cap: 3 }) }}>
            <Link to={to} className="hm-explore-link">
              <span className="hm-explore-label">
                {label}
                {needsAccount && !isLoggedIn && <span className="hm-explore-tag">Free account</span>}
              </span>
              <span className="hm-explore-text">{text}</span>
            </Link>
          </li>
        ))}
      </ul>
    </HomeModule>
  );
}
