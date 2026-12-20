import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { TeamLogo } from './GameMatchup';
import HomeModule, { ModuleNote } from './HomeModule';
import TiltCard from './TiltCard';
import { buildApiUrl } from '../config/api';
import { HOME_CARD_LIMIT, getFavouriteTeams, getGameCard, selectHomeGames } from '../utils/homeGames';
import { getRevealDelay } from '../utils/scrollReveal';
import { extractWeeklyPraPlayer, formatPraGameDate } from '../utils/weeklyPra';

const ALL_GAMES = { to: '/games', label: 'All games' };

// The link's ::after stretches over the card (same pattern as PlayerCard), so the card is one target.
function GameCard({ game, index }) {
  const card = getGameCard(game);
  return (
    <TiltCard as="article" className="hm-card hm-game" data-reveal style={{ '--reveal-delay': getRevealDelay(index) }}>
      <p className={`hm-game-status ${card.isLive ? 'is-live' : ''}`.trim()} data-numeric>
        {card.isLive && <span className="trend-live-dot" />}{card.status}
      </p>
      {card.teams.map(team => (
        <div key={team.side} className={`hm-game-team ${team.isLeading ? 'is-leading' : ''}`.trim()}>
          <span className="hm-game-logo" aria-hidden="true"><TeamLogo tricode={team.tricode} logo={team.logo} /></span>
          <span className="hm-game-tricode">{team.tricode}</span>
          {team.score !== null && <span className="hm-game-score" data-numeric>{team.score}</span>}
        </div>
      ))}
      <p className="hm-game-arena">{card.arena || '\u00a0'}</p>
      <Link to={card.path} className="hm-open hm-card-link" aria-label={card.ariaLabel}>{card.linkLabel} <span aria-hidden="true">→</span></Link>
    </TiltCard>
  );
}

function PRACard({ player, onPlayerClick }) {
  return (
    <TiltCard as="article" className="hm-card hm-best" data-reveal>
      <div className="hm-best-who">
        <p className="hm-best-label">
          Best points + rebounds + assists this week
          {player.is_live && <span className="hm-game-status is-live"><span className="trend-live-dot" />Live</span>}
        </p>
        <h3 className="hm-best-name">
          <button
            type="button"
            className="hm-open"
            onClick={() => onPlayerClick({ id: player.player_id, name: player.name, team: player.team, position: player.position })}
          >
            {player.name}
          </button>
        </h3>
        <p className="hm-best-meta">{player.team} · {player.position} · vs {player.opponent} · {formatPraGameDate(player.game_date)}</p>
      </div>
      <dl className="hm-best-stats">
        <div><dt>Points</dt><dd data-numeric>{player.pts}</dd></div>
        <div><dt>Rebounds</dt><dd data-numeric>{player.reb}</dd></div>
        <div><dt>Assists</dt><dd data-numeric>{player.ast}</dd></div>
        <div className="is-total"><dt>Total</dt><dd data-numeric>{player.pra}</dd></div>
      </dl>
    </TiltCard>
  );
}

// Loads on its own, so a slow or failed answer never holds up the games above it.
function WeeklyBest({ onPlayerClick, onContentChange }) {
  const [state, setState] = useState({ loading: true, failed: false, player: null });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    fetch(buildApiUrl('stats/top-pra'), { signal: controller.signal })
      .then(response => {
        if (!response.ok) throw new Error(`Weekly best failed with ${response.status}`);
        return response.json();
      })
      .then(payload => ({ loading: false, failed: false, player: extractWeeklyPraPlayer(payload) }))
      .catch(error => {
        if (!controller.signal.aborted) console.error('Weekly best fetch failed', error);
        return { loading: false, failed: true, player: null };
      })
      .then(next => {
        if (controller.signal.aborted) return;
        setState(next);
        onContentChange();
      });
    return () => controller.abort();
  }, [onContentChange, attempt]);

  const retry = () => {
    setState({ loading: true, failed: false, player: null });
    setAttempt(count => count + 1);
  };

  const praPlayer = state.player;
  if (state.loading) return <div className="hm-card hm-best hm-skeleton" aria-hidden="true" />;
  if (state.failed) return <ModuleNote onRetry={retry}>Couldn't load this week's best line.</ModuleNote>;
  return <>{praPlayer && <PRACard player={praPlayer} onPlayerClick={onPlayerClick} />}</>;
}

// `games` comes from useHomeGames. favourites is empty for signed-out visitors.
export default function HomeGames({ games, favourites, onPlayerClick, onContentChange }) {
  const { status, retry } = games;
  const shown = selectHomeGames(games.games, getFavouriteTeams(games.games, favourites));
  const isUpcoming = status === 'upcoming';
  // Say so when favourites' teams changed the order, or a later game in front looks like a mistake.
  const usualOrder = selectHomeGames(games.games);
  const isPromoted = shown.some((game, index) => game !== usualOrder[index]);
  const lead = isUpcoming
    ? `No games today. Here is what comes next${isPromoted ? ", your favourites' teams first" : ''}.`
    : isPromoted ? "Live games first, then your favourites' teams." : 'Scores and tip-off times, live games first.';

  return (
    <HomeModule name="games" title={isUpcoming ? 'Next games' : "Today's games"} link={ALL_GAMES} lead={lead}>
      {status === 'loading' && (
        <div className="hm-grid" role="status" aria-label="Loading games…">
          {Array.from({ length: HOME_CARD_LIMIT }, (_, index) => <div key={index} className="hm-card hm-game hm-skeleton" aria-hidden="true" />)}
        </div>
      )}
      {status === 'error' && <ModuleNote onRetry={retry}>Couldn't load games.</ModuleNote>}
      {status === 'empty' && <ModuleNote>No games on the schedule right now.</ModuleNote>}
      {shown.length > 0 && (
        <div className="hm-grid" data-defer>
          {shown.map((game, index) => <GameCard key={game.gameId} game={game} index={index} />)}
        </div>
      )}
      <WeeklyBest onPlayerClick={onPlayerClick} onContentChange={onContentChange} />
    </HomeModule>
  );
}
