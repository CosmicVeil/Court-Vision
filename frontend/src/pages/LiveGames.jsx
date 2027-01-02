import ContentSkeleton from '../components/ContentSkeleton';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { buildApiUrl } from '../config/api';
import { GameMatchup } from '../components/GameBoxScore';
import { LIVE_GAMES_REFRESH_MS, STATUS_LIVE, getGameDetailPath } from '../utils/liveGames';
import { buildPastGamesEndpoint, buildUpcomingGamesEndpoint, normalizeUpcomingGamesPage, UPCOMING_GAMES_PAGE_SIZE } from '../utils/upcomingGamesPagination';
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
  today: { loading: 'LOADING REAL-TIME SLATE...', empty: 'NO LIVE GAMES SCHEDULED TODAY' },
  upcoming: { loading: 'LOADING UPCOMING SCHEDULE...', empty: 'NO UPCOMING GAMES FOUND' },
  past: { loading: 'LOADING PAST GAMES...', empty: 'NO PAST GAMES FOUND' },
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
  const [upcomingGames, setUpcomingGames] = useState([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState('today');
  const [lastUpdated, setLastUpdated] = useState(null);
  const [upcomingPage, setUpcomingPage] = useState(1);
  const [upcomingTotalPages, setUpcomingTotalPages] = useState(1);
  const [upcomingTotalGames, setUpcomingTotalGames] = useState(0);
  const [upcomingLoading, setUpcomingLoading] = useState(false);
  const [upcomingReady, setUpcomingReady] = useState(false);
  const [past, setPast] = useState({ games: [], totalGames: 0, totalPages: 1 });
  const [pastPage, setPastPage] = useState(1);
  const [pastLoading, setPastLoading] = useState(false);
  const [pastReady, setPastReady] = useState(false);
  const [scoreChanges, setScoreChanges] = useState({});
  const latestRequest = useRef(0);
  const [todayError, setTodayError] = useState(false);
  const lastUpcomingPage = useRef(null);
  const [upcomingError, setUpcomingError] = useState(false);
  const [pastError, setPastError] = useState(false);
  const [pastAttempt, setPastAttempt] = useState(0);
  const previousTodayRef = useRef([]);
  const heroRef = useRef(null);

  const fetchGames = useCallback(async () => {
    setUpcomingLoading(true);
    const request = ++latestRequest.current;
    const fetchToday = async () => {
      try {
        const response = await fetch(buildApiUrl('games/today'));
        if (!response.ok) throw new Error('Unable to load today\'s games');
        const data = await response.json();
        if (request !== latestRequest.current) return;
        const nextToday = data.games || [];
        setScoreChanges(getScoreChanges(previousTodayRef.current, nextToday));
        previousTodayRef.current = nextToday;
        setTodayError(false);
        setTodayGames(nextToday);
        setLastUpdated(new Date());
      } catch (error) {
        if (request !== latestRequest.current) return;
        setTodayError(true);
        console.error('Failed to fetch today\'s games', error);
      }
      // Today's slate shows as soon as it settles; it never waits for the upcoming schedule.
      setLoading(false);
    };
    const fetchUpcoming = async () => {
      try {
        const response = await fetch(buildApiUrl(buildUpcomingGamesEndpoint(upcomingPage)));
        if (!response.ok) throw new Error('Unable to load upcoming games');
        const upcoming = normalizeUpcomingGamesPage(await response.json());
        if (request !== latestRequest.current) return;
        setUpcomingError(false);
        lastUpcomingPage.current = upcoming.page;
        setUpcomingGames(upcoming.games);
        setUpcomingTotalGames(upcoming.totalGames);
        setUpcomingTotalPages(upcoming.totalPages);
        if (upcoming.page !== upcomingPage) setUpcomingPage(upcoming.page);
      } catch (error) {
        if (request !== latestRequest.current) return;
        setUpcomingError(lastUpcomingPage.current !== upcomingPage);
        console.error('Failed to fetch upcoming games', error);
      }
      setUpcomingReady(true);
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
        setPastError(false);
        if (page.page !== pastPage) setPastPage(page.page);
      } catch (error) {
        if (stale) return;
        setPastError(true);
        console.error('Failed to fetch past games', error);
      }
      if (stale) return;
      setPastReady(true);
      setPastLoading(false);
    };
    fetchPast();
    return () => { stale = true; };
  }, [pastPage, pastAttempt]);

  const liveGames = todayGames.filter(game => Number(game.status) === STATUS_LIVE);
  const displayToday = [...todayGames].sort(
    (a, b) => (GAME_STATUS_ORDER[a.status] ?? 3) - (GAME_STATUS_ORDER[b.status] ?? 3),
  );
  const games = tab === 'today' ? displayToday : tab === 'upcoming' ? upcomingGames : past.games;
  // Page changes clear readiness immediately. A background refresh leaves the cards in place.
  const todayFailed = todayError && !lastUpdated;
  const panelError = tab === 'today' ? todayFailed : tab === 'upcoming' ? upcomingError : pastError;
  const panelLoading = tab === 'today' ? loading : tab === 'upcoming' ? !upcomingReady : !pastReady;
  const stats = getLiveGamesStats({ todayGames, upcomingTotalGames, lastUpdated, loading: loading || todayFailed, upcomingLoading: !upcomingReady || upcomingError });
  const revealKey = `${tab}:${upcomingPage}:${loading}:${panelLoading}:${games.map(g => g.gameId).join(',')}`;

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
      {panelLoading ? (
        <ContentSkeleton variant="games" count={6} label={TAB_TEXT[tab].loading} />
      ) : panelError ? (
        <div className="no-games">
          <p role="alert">Couldn’t load this schedule.</p>
          <button className="refresh-btn" onClick={() => {
            if (tab === 'past') {
              setPastReady(false);
              setPastAttempt(value => value + 1);
            } else if (tab === 'today') {
              setLoading(true);
              fetchGames();
            } else {
              setUpcomingReady(false);
              fetchGames();
            }
          }}>Try again</button>
        </div>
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
        <>
          <div className="games-grid">{games.map((game, index) => <GameCard key={game.gameId} game={game} index={index} scoreChanges={scoreChanges[game.gameId]} />)}</div>
          {tab === 'upcoming' && (
            <Pagination
              page={upcomingPage}
              totalPages={upcomingTotalPages}
              totalItems={upcomingTotalGames}
              pageSize={UPCOMING_GAMES_PAGE_SIZE}
              itemLabel="games"
              loading={upcomingLoading}
              onPageChange={page => { setUpcomingReady(false); setUpcomingPage(page); }}
            />
          )}
          {tab === 'past' && (
            <Pagination
              page={pastPage}
              totalPages={past.totalPages}
              totalItems={past.totalGames}
              pageSize={UPCOMING_GAMES_PAGE_SIZE}
              itemLabel="games"
              loading={pastLoading}
              onPageChange={page => { setPastReady(false); setPastPage(page); }}
            />
          )}
        </>
      )}
    </div>
    <ScrollReveal scanKey={revealKey} />
    {lastUpdated && (
      <SyncDock watchRef={heroRef} label={`${liveGames.length} LIVE`} live={liveGames.length > 0} lastUpdated={lastUpdated}
        intervalMs={LIVE_GAMES_REFRESH_MS} onRefresh={fetchGames} />
    )}
  </div>;
}
