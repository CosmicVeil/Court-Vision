import ContentSkeleton from '../components/ContentSkeleton';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { buildApiUrl } from '../config/api';
import { GameMatchup } from '../components/GameBoxScore';
import { LIVE_GAMES_REFRESH_MS, STATUS_LIVE, getGameDetailPath } from '../utils/liveGames';
import { buildPastGamesEndpoint, buildUpcomingGamesEndpoint, normalizeUpcomingGamesPage, UPCOMING_GAMES_PAGE_SIZE } from '../utils/upcomingGamesPagination';
import { OutageError, StaleNotice } from '../components/Outage';
import HeroOrbit from '../components/HeroOrbit';
import LiveTicker from '../components/LiveTicker';
import Pagination from '../components/Pagination';
import PillNav from '../components/PillNav';
import ScrollReveal from '../components/ScrollReveal';
import SyncDock from '../components/SyncDock';
import { getLiveGamesStats } from '../utils/liveGamesStats';
import { getScoreChanges } from '../utils/liveInteractions';
import usePointerTilt from '../hooks/usePointerTilt';
import { getRevealDelay } from '../utils/scrollReveal';
import './LiveGames.css';

const GAME_STATUS_ORDER = { 2: 0, 1: 1, 3: 2 };
const TAB_TEXT = {
  today: { loading: 'LOADING REAL-TIME SLATE...', empty: 'NO LIVE GAMES SCHEDULED TODAY',
    error: "COULDN'T LOAD TODAY'S GAMES", errorHint: 'There may still be games on. We keep trying every 30 seconds.' },
  upcoming: { loading: 'LOADING UPCOMING SCHEDULE...', empty: 'NO UPCOMING GAMES FOUND',
    error: "COULDN'T LOAD UPCOMING GAMES", errorHint: 'The schedule is not answering. We keep trying every 30 seconds.' },
  past: { loading: 'LOADING PAST GAMES...', empty: 'NO PAST GAMES FOUND',
    error: "COULDN'T LOAD PAST GAMES", errorHint: 'Past results are not answering right now.' },
};

function GameCard({ game, index, scoreChanges }) {
  const isLive = Number(game.status) === STATUS_LIVE;
  const { ref: cardRef, onPointerMove, onPointerLeave } = usePointerTilt();

  return (
    <Link to={getGameDetailPath(game.gameId)} className="game-card-link" data-reveal data-defer style={{ '--reveal-delay': getRevealDelay(index) }}
      onPointerMove={onPointerMove} onPointerLeave={onPointerLeave}>
      <article ref={cardRef} className={`game-card ${isLive ? 'live' : Number(game.status) === 3 ? 'final' : 'future'}`}>
        {isLive && <div className="live-pulse-ring" />}
        <div className="game-card-header">
          <GameMatchup game={game} scoreChanges={scoreChanges} />
          <span className="expand-btn">
            <span className="cta-label">{Number(game.status) === 1 ? 'View Roster' : 'View Details'}</span>
            <span className="cta-arrow" aria-hidden="true">→</span>
          </span>
        </div>
      </article>
    </Link>
  );
}

export default function LiveGames() {
  const [todayGames, setTodayGames] = useState([]);
  // The latest request for today's games failed, or the API could only repeat its last good answer.
  const [todayStale, setTodayStale] = useState(false);
  const [todayLoading, setTodayLoading] = useState(false);
  // `page` is the page these games belong to; null until one has loaded.
  const [upcoming, setUpcoming] = useState({ games: [], totalGames: 0, totalPages: 1, page: null });
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState('today');
  const [lastUpdated, setLastUpdated] = useState(null);
  const [upcomingPage, setUpcomingPage] = useState(1);
  const [upcomingLoading, setUpcomingLoading] = useState(false);
  const [upcomingFailed, setUpcomingFailed] = useState(false);
  const [past, setPast] = useState({ games: [], totalGames: 0, totalPages: 1, page: null });
  const [pastPage, setPastPage] = useState(1);
  const [pastLoading, setPastLoading] = useState(false);
  const [pastFailed, setPastFailed] = useState(false);
  const [pastAttempt, setPastAttempt] = useState(0);
  const [scoreChanges, setScoreChanges] = useState({});
  const previousTodayRef = useRef([]);
  // Refreshes can overlap when the API is slow. An answer older than one already shown is dropped.
  const requestRef = useRef({ sent: 0, today: 0, upcoming: 0 });
  const heroRef = useRef(null);

  const fetchGames = useCallback(async () => {
    setUpcomingLoading(true);
    setTodayLoading(true);
    const request = ++requestRef.current.sent;
    const isOutdated = list => {
      if (request < requestRef.current[list]) return true;
      requestRef.current[list] = request;
      return false;
    };
    const fetchToday = async () => {
      try {
        const response = await fetch(buildApiUrl('games/today'));
        if (!response.ok) throw new Error('Unable to load today\'s games');
        const data = await response.json();
        if (!Array.isArray(data.games)) throw new Error('Unexpected games response');
        if (isOutdated('today')) return;
        const nextToday = data.games;
        setScoreChanges(getScoreChanges(previousTodayRef.current, nextToday));
        previousTodayRef.current = nextToday;
        setTodayGames(nextToday);
        setTodayStale(Boolean(data.stale));
        // Repeated scores keep the time they are from, so "last sync" stays true.
        setLastUpdated(data.stale && data.updated_at ? new Date(data.updated_at) : new Date());
      } catch (error) {
        console.error('Failed to fetch today\'s games', error);
        if (isOutdated('today')) return;
        setTodayStale(true);
      }
      setTodayLoading(false);
      // Today's slate shows as soon as it settles; it never waits for the upcoming schedule.
      setLoading(false);
    };
    const fetchUpcoming = async () => {
      try {
        const response = await fetch(buildApiUrl(buildUpcomingGamesEndpoint(upcomingPage)));
        if (!response.ok) throw new Error('Unable to load upcoming games');
        const next = normalizeUpcomingGamesPage(await response.json());
        if (isOutdated('upcoming')) return;
        setUpcoming(next);
        setUpcomingFailed(false);
        if (next.page !== upcomingPage) setUpcomingPage(next.page);
      } catch (error) {
        console.error('Failed to fetch upcoming games', error);
        if (isOutdated('upcoming')) return;
        setUpcomingFailed(true);
      }
      setUpcomingLoading(false);
    };
    await Promise.all([fetchToday(), fetchUpcoming()]);
  }, [upcomingPage]);

  useEffect(() => { fetchGames(); const interval = setInterval(fetchGames, LIVE_GAMES_REFRESH_MS); return () => clearInterval(interval); }, [fetchGames]);

  // Past games are finished, so they load once per page instead of joining the 30-second refresh.
  useEffect(() => {
    // A response for a page the user has already left is dropped.
    let stale = false;
    const fetchPast = async () => {
      setPastLoading(true);
      try {
        const response = await fetch(buildApiUrl(buildPastGamesEndpoint(pastPage)));
        if (!response.ok) throw new Error('Unable to load past games');
        const page = normalizeUpcomingGamesPage(await response.json());
        if (stale) return;
        setPast(page);
        setPastFailed(false);
        if (page.page !== pastPage) setPastPage(page.page);
      } catch (error) {
        console.error('Failed to fetch past games', error);
        if (stale) return;
        setPastFailed(true);
      }
      setPastLoading(false);
    };
    fetchPast();
    return () => { stale = true; };
  }, [pastPage, pastAttempt]);

  const liveGames = todayGames.filter(game => Number(game.status) === STATUS_LIVE);
  const displayToday = [...todayGames].sort(
    (a, b) => (GAME_STATUS_ORDER[a.status] ?? 3) - (GAME_STATUS_ORDER[b.status] ?? 3),
  );
  const games = tab === 'today' ? displayToday : tab === 'upcoming' ? upcoming.games : past.games;
  const upcomingTotalGames = upcoming.totalGames;
  const todayLoaded = lastUpdated !== null;
  // Each tab waits only for its own first response.
  const panelLoading = tab === 'today' ? loading
    : tab === 'upcoming' ? upcoming.page === null && !upcomingFailed : past.page === null && !pastFailed;
  // An error replaces the list only when there is nothing right to show: today's games never loaded,
  // or the page asked for is not the one on screen. Games that did load stay up.
  const panelFailed = tab === 'today' ? !todayLoaded && todayStale
    : tab === 'upcoming' ? upcomingFailed && upcoming.page !== upcomingPage : pastFailed && past.page !== pastPage;
  const retry = tab === 'past' ? () => setPastAttempt(count => count + 1) : fetchGames;
  const retrying = { today: todayLoading, upcoming: upcomingLoading, past: pastLoading }[tab];
  // Counts that never loaded stay a dash: 0 would claim there are no games.
  const stats = getLiveGamesStats({ todayGames, upcomingTotalGames, lastUpdated, loading: !todayLoaded, upcomingLoading: upcoming.page === null });
  const revealKey = `${tab}:${upcomingPage}:${loading}:${panelLoading}:${panelFailed}:${games.map(g => g.gameId).join(',')}`;

  return <div className="lg-page lg-live-page">
    <section className="lg-hero" ref={heroRef}>
      <div className="stats-nav-top">
        <span className="cv-section-badge" data-slot="eyebrow">REAL-TIME ARENA</span>
      </div>
      <div className="lg-title-stage">
        <h1 className="lg-title" data-slot="display-heading">
          <span className="lg-title-word" style={{ '--word': 0 }}>NBA</span>{' '}
          <span className="text-ember">
            <span className="lg-title-word" style={{ '--word': 1 }}>Games</span>
          </span>
        </h1>
        <HeroOrbit games={todayGames} />
      </div>
      <p className="lg-subtitle" data-slot="lead">Live scores, past results, the upcoming schedule &amp; full box scores</p>
      <dl className="lg-stat-strip" data-slot="stat-strip">
        {/* Keyed by value so a changed number remounts and ticks in. */}
        {stats.map(({ key, label, value }) => <div key={key}><dt>{label}</dt><dd data-numeric><span className="stat-tick" key={value}>{value}</span></dd></div>)}
      </dl>
      <div className="last-updated lg-meta-row">
        {lastUpdated && (
          <>
            <span data-numeric className="lg-meta-text">LAST SYNC: {lastUpdated.toLocaleTimeString()}</span>
            <button className="refresh-btn" onClick={fetchGames}>↻ REFRESH</button>
          </>
        )}
      </div>
    </section>
    <PillNav className="lg-tabs" label="Game lists" idPrefix="lg" panelId="lg-panel" value={tab} onChange={setTab}
      items={[
        { id: 'today', label: <><span className="lg-tab-label">TODAY'S SLATE</span>{liveGames.length > 0 && <span data-numeric className="live-badge">{liveGames.length} LIVE</span>}</> },
        { id: 'upcoming', label: <><span className="lg-tab-label">UPCOMING GAMES</span>{upcomingTotalGames > 0 && <span data-numeric className="count-badge">{upcomingTotalGames}</span>}</> },
        { id: 'past', label: <><span className="lg-tab-label">PAST GAMES</span>{past.totalGames > 0 && <span data-numeric className="count-badge">{past.totalGames}</span>}</> },
      ]} />
    {!loading && tab === 'today' && <LiveTicker games={displayToday} />}
    <div className="lg-content" id="lg-panel" role="tabpanel" aria-labelledby={`lg-tab-${tab}`}>
      {tab === 'today' && (
        <StaleNotice open={todayLoaded && todayStale}>
          Couldn't refresh today's games, so these may be out of date. Trying again every 30 seconds.
        </StaleNotice>
      )}
      {panelLoading ? (
        <ContentSkeleton variant="games" count={6} label={TAB_TEXT[tab].loading} />
      ) : panelFailed ? (
        <OutageError key={tab} title={TAB_TEXT[tab].error} busy={retrying} onRetry={retry}>{TAB_TEXT[tab].errorHint}</OutageError>
      ) : games.length === 0 ? (
        <div className="no-games">
          {tab === 'today' && <div className="trend-empty-radar" data-defer style={{ margin: '0 auto 1.5rem' }}><div className="trend-empty-dot" /></div>}
          <h3>{TAB_TEXT[tab].empty}</h3>
          {tab === 'today' && (
            <>
              <p>Check the Upcoming Games tab for the next NBA slate</p>
              <button className="cta-button primary" onClick={() => setTab('upcoming')} style={{ marginTop: '1.5rem', display: 'inline-block' }}>VIEW UPCOMING SCHEDULE →</button>
            </>
          )}
        </div>
      ) : (
        <div className="games-grid">{games.map((game, index) => <GameCard key={game.gameId} game={game} index={index} scoreChanges={scoreChanges[game.gameId]} />)}</div>
      )}
      {/* Outside the list, so a page that fails to load still has its way back. */}
      {tab === 'upcoming' && upcoming.games.length > 0 && (
        <Pagination
          page={upcomingPage}
          totalPages={upcoming.totalPages}
          totalItems={upcomingTotalGames}
          pageSize={UPCOMING_GAMES_PAGE_SIZE}
          itemLabel="games"
          loading={upcomingLoading}
          onPageChange={setUpcomingPage}
        />
      )}
      {tab === 'past' && past.games.length > 0 && (
        <Pagination
          page={pastPage}
          totalPages={past.totalPages}
          totalItems={past.totalGames}
          pageSize={UPCOMING_GAMES_PAGE_SIZE}
          itemLabel="games"
          loading={pastLoading}
          onPageChange={setPastPage}
        />
      )}
    </div>
    <ScrollReveal scanKey={revealKey} />
    {lastUpdated && (
      <SyncDock watchRef={heroRef} label={`${liveGames.length} LIVE`} live={liveGames.length > 0} lastUpdated={lastUpdated}
        intervalMs={LIVE_GAMES_REFRESH_MS} onRefresh={fetchGames} />
    )}
  </div>;
}
