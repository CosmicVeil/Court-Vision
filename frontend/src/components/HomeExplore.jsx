import { Link } from 'react-router-dom';
import HomeModule from './HomeModule';
import TiltCard from './TiltCard';
import { getRevealDelay } from '../utils/scrollReveal';

// Line icons, 24px grid, drawn with currentColor so each tile tints its own.
const ICONS = {
  games: <><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3v18M5.6 5.6c3.5 3.5 3.5 9.3 0 12.8M18.4 5.6c-3.5 3.5-3.5 9.3 0 12.8" /></>,
  stats: <><path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /></>,
  standings: <><path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4Z" /><path d="M7 6H4v2a3 3 0 0 0 3 3M17 6h3v2a3 3 0 0 1-3 3" /></>,
  season: <><path d="M3 17l6-6 4 4 8-8" /><path d="M15 7h6v6" /></>,
  nextGame: <><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="5" /><circle cx="12" cy="12" r="1" /></>,
  breakout: <><path d="M12 3c3 3 4.5 6 4.5 9.5a4.5 4.5 0 0 1-9 0C7.5 9 9 6 12 3Z" /><path d="M12 21v-3" /></>,
  favourites: <><path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9L12 3Z" /></>,
};

// needsAccount: the page shows signed-out visitors a sign-in card, so the link says so first.
const LINKS = [
  { to: '/games', label: 'Games', text: 'Live scores, the schedule and box scores', icon: 'games' },
  { to: '/stats', label: 'Player stats', text: 'Season averages for every player', icon: 'stats' },
  { to: '/standings', label: 'Standings', text: 'Where every team stands', icon: 'standings' },
  { to: '/predictions', label: 'Season predictions', text: 'Projected averages for this season', icon: 'season' },
  { to: '/predictions/games', label: 'Next-game projections', text: 'Projected stat lines, game by game', icon: 'nextGame' },
  { to: '/recommendations', label: 'Breakout picks', text: 'Players our model expects to improve most', icon: 'breakout', needsAccount: true },
  { to: '/favourites', label: 'Favourites', text: 'The players you save, in one place', icon: 'favourites', needsAccount: true },
];

export default function HomeExplore({ isLoggedIn }) {
  return (
    <HomeModule name="explore" title="Explore CourtVision" quiet>
      <ul className="hm-explore" data-defer>
        {LINKS.map(({ to, label, text, icon, needsAccount }, index) => (
          <li key={to} data-reveal style={{ '--reveal-delay': getRevealDelay(index) }}>
            <TiltCard className="hm-tile">
              <span className="hm-tile-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{ICONS[icon]}</svg>
              </span>
              <span className="hm-tile-body">
                <span className="hm-explore-label">
                  <Link to={to} className="hm-open hm-explore-link">{label}</Link>
                  {needsAccount && !isLoggedIn && <span className="hm-explore-tag">Free account</span>}
                </span>
                <span className="hm-explore-text">{text}</span>
              </span>
              <span className="hm-tile-arrow" aria-hidden="true">→</span>
            </TiltCard>
          </li>
        ))}
      </ul>
    </HomeModule>
  );
}
