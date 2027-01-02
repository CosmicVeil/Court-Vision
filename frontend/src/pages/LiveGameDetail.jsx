import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { buildApiUrl } from '../config/api';
import { BoxScore, QuarterTable } from '../components/GameBoxScore';
import CourtView from '../components/CourtView';
import GameScoreboard from '../components/GameScoreboard';
import PillNav from '../components/PillNav';
import ScrollReveal from '../components/ScrollReveal';
import SyncDock from '../components/SyncDock';
import { getGameLeaders, getPeriodBreakdown } from '../utils/gameDetail';
import { getScoreChanges } from '../utils/liveInteractions';
import { buildGameDetailEndpoint, LIVE_GAMES_REFRESH_MS, STATUS_FINAL, STATUS_LIVE, STATUS_SCHEDULED } from '../utils/liveGames';
import { playerPath } from '../utils/playerPage';
import { getRevealDelay } from '../utils/scrollReveal';
import './LiveGames.css';

function PeriodMomentum({ game }) {
  const rows = getPeriodBreakdown(game.away, game.home);
  return (
    <section className="detail-section detail-momentum" data-reveal>
      <div className="detail-section-head">
        <h2 className="detail-section-title">Period by period</h2>
        <div className="period-legend" aria-hidden="true">
          <span className="legend-away">{game.away.tricode}</span>
          <span className="legend-home">{game.home.tricode}</span>
        </div>
      </div>
      <div className="period-bars">
        {rows.map((row, index) => (
          // Focusable so keyboard users (and a tap on touch screens) can reveal the points too.
          <div key={row.label} className="period-col" data-winner={row.winner || undefined} tabIndex={0} role="img"
            aria-label={`${row.label}: ${game.away.tricode} ${row.away ?? 'not played'}, ${game.home.tricode} ${row.home ?? 'not played'}`}>
            <div className="period-bar-pair" aria-hidden="true">
              {[['away', row.away, row.awayShare], ['home', row.home, row.homeShare]].map(([side, points, share]) => (
                <span key={side} className="period-bar-slot">
                  <span className={`period-bar bar-${side}`} style={{ '--share': share, '--i': index }} />
                  <span className="bar-value" data-numeric style={{ '--share': share }}>{points ?? '–'}</span>
                </span>
              ))}
            </div>
            <span className="period-label" aria-hidden="true">{row.label}</span>
          </div>
        ))}
      </div>
      <QuarterTable home={game.home} away={game.away} />
    </section>
  );
}

export default function LiveGameDetail() {
  const { gameId } = useParams();
  const [game, setGame] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [notFound, setNotFound] = useState(false);
  const [scoreChanges, setScoreChanges] = useState({});
  const [lastUpdated, setLastUpdated] = useState(null);
  // null = the default for this game's state (see activeTab below); a click sets it.
  const [tab, setTab] = useState(null);
  const navigate = useNavigate();
  // A game opened from another game's preview (its last five, its season series) goes back there.
  const { state: routeState } = useLocation();
  const back = typeof routeState?.backTo === 'string' && routeState.backTo.startsWith('/games/')
    ? { to: routeState.backTo, label: String(routeState.backLabel || 'PREVIOUS GAME').toUpperCase() }
    : null;
  // Dev-only replay mode: ?replay=1 plays a finished game back on the Live Court tab.
  // import.meta.env.DEV is false in production builds, so the flag does nothing there.
  const [searchParams] = useSearchParams();
  const replay = Boolean(import.meta.env?.DEV) && searchParams.get('replay') === '1';
  const gameStatusRef = useRef(null);
  const gameRequestsRef = useRef(new Set());
  const previousGameRef = useRef(null);
  const heroRef = useRef(null);

  useEffect(() => {
    gameStatusRef.current = game?.status ?? null;
  }, [game?.status]);

  const fetchGame = useCallback(async (background = false, signal) => {
    if (!background) {
      setLoading(true);
      setNotFound(false);
      setError(null);
    }
    try {
      const response = await fetch(buildApiUrl(buildGameDetailEndpoint(gameId)), { signal });
      if (signal?.aborted) return;
      if (response.status === 404) {
        if (!background) {
          setNotFound(true);
          setGame(null);
          setError(null);
        }
        return;
      }
      if (!response.ok) throw new Error('Unable to load this game');
      const nextGame = await response.json();
      if (signal?.aborted) return;
      // Compared by gameId, so navigating to another game never reports a change.
      setScoreChanges(getScoreChanges(previousGameRef.current ? [previousGameRef.current] : [], [nextGame])[nextGame.gameId] || {});
      previousGameRef.current = nextGame;
      setGame(nextGame);
      setLastUpdated(new Date());
      gameStatusRef.current = nextGame.status;
      setError(null);
      setNotFound(false);
    } catch (reason) {
      if (reason.name !== 'AbortError' && !background) setError(reason.message);
    } finally {
      if (!background && !signal?.aborted) setLoading(false);
    }
  }, [gameId]);

  const requestGame = useCallback((background = false) => {
    // Do not let a slow refresh overwrite a newer score or interrupt the initial load.
    if (background && gameStatusRef.current == null && gameRequestsRef.current.size) return;
    gameRequestsRef.current.forEach(request => request.abort());
    const controller = new AbortController();
    gameRequestsRef.current.add(controller);
    return fetchGame(background, controller.signal).finally(() => {
      gameRequestsRef.current.delete(controller);
    });
  }, [fetchGame]);

  useEffect(() => {
    const requests = gameRequestsRef.current;
    gameStatusRef.current = null;
    requestGame(false);
    const interval = setInterval(() => {
      if (Number(gameStatusRef.current) !== STATUS_FINAL) requestGame(true);
    }, LIVE_GAMES_REFRESH_MS);

    return () => {
      clearInterval(interval);
      requests.forEach(controller => controller.abort());
      requests.clear();
    };
  }, [requestGame]);

  // Box-score rows carry the NBA id as personId, which playerPath links by. Rows open through this;
  // the leader cards and the names in the rows are links.
  const selectPlayer = useCallback(selected => {
    navigate(playerPath(selected), { state: { player: selected } });
  }, [navigate]);

  useEffect(() => { setTab(null); }, [gameId, replay]);

  const ready = !loading && !notFound && !error && game;
  // Before tip-off the preview's season-leaders card does this job (from current averages), so the strip waits for game stats.
  const leaders = ready && Number(game.status) !== STATUS_SCHEDULED ? getGameLeaders(game) : [];
  const isLive = Number(game?.status) === STATUS_LIVE;
  // Live and upcoming games open on the court (the preview before tip-off); finished games on the box score.
  const activeTab = tab ?? (replay || Number(game?.status) !== STATUS_FINAL ? 'court' : 'box');
  const courtLabel = Number(game?.status) === STATUS_SCHEDULED ? 'PREVIEW' : 'LIVE COURT';
  const teams = game ? { home: game.home?.tricode, away: game.away?.tricode } : {};

  return (
    <div className="lg-page lg-detail-page">
      {ready ? (
        <section className="lg-hero detail-hero" ref={heroRef}>
          <GameScoreboard game={game} scoreChanges={scoreChanges} back={back} />
          {leaders.length > 0 && (
            <dl className="detail-leaders" data-slot="stat-strip">
              {leaders.map((leader, index) => (
                <div key={leader.key} data-reveal style={{ '--reveal-delay': getRevealDelay(index) }}>
                  <dt>{leader.label}</dt>
                  <dd>
                    <Link to={playerPath(leader.player)} state={{ player: leader.player }} className="leader-card">
                      <span className="leader-value" data-numeric><span className="stat-tick" key={leader.value}>{leader.value}</span></span>
                      <span className="leader-name">{leader.player.name}</span>
                      <span className="leader-team">{leader.tricode}</span>
                    </Link>
                  </dd>
                </div>
              ))}
            </dl>
          )}
        </section>
      ) : (
        <div className="lg-hero">
          <Link to="/games" className="back-to-home">← ALL GAMES</Link>
          <h1 className="lg-title">GAME <span className="text-ember">DETAIL</span></h1>
        </div>
      )}
      <main className="lg-content">
        {loading ? (
          <div className="lg-loading"><div className="spinner" /><p>LOADING GAME...</p></div>
        ) : notFound ? (
          <div className="no-games"><h2>GAME NOT FOUND</h2><p>This game is not in today's slate, the upcoming schedule or the past results.</p><Link to="/games" className="expand-btn">BACK TO GAMES</Link></div>
        ) : error ? (
          <div className="no-games"><h2>UNABLE TO LOAD GAME</h2><p>{error}</p><button className="expand-btn" onClick={() => requestGame(false)}>TRY AGAIN</button></div>
        ) : game && (
          <div className="lg-detail-card detail-body">
            <PillNav className="lg-tabs detail-tabs" label="Game detail view" idPrefix="detail"
              panelId="detail-panel" value={activeTab} onChange={setTab}
              items={[
                { id: 'court', label: <span className="lg-tab-label">{courtLabel}</span> },
                { id: 'box', label: <span className="lg-tab-label">BOX SCORE</span> },
              ]} />
            <div id="detail-panel" role="tabpanel" aria-labelledby={`detail-tab-${activeTab}`}>
              {activeTab === 'box' ? (
                <>
                  {Number(game.status) !== STATUS_SCHEDULED && <PeriodMomentum game={game} />}
                  <section className="detail-section detail-boxscore" data-reveal>
                    <h2 className="detail-section-title">Box score</h2>
                    <BoxScore game={game} onPlayerClick={selectPlayer} />
                  </section>
                </>
              ) : (
                <section className="detail-court">
                  <h2 className="visually-hidden">{courtLabel === 'PREVIEW' ? 'Game preview' : 'Live court'}</h2>
                  <CourtView gameId={gameId} status={game.status} teams={teams} game={game} replay={replay} />
                </section>
              )}
            </div>
          </div>
        )}
      </main>
      {/* The leader cards fade in once scanned. They can appear on a later poll (the first basket, the first
          assist), so the list of cards is part of the key; otherwise a card added mid-game stays invisible. */}
      <ScrollReveal scanKey={`${loading}:${notFound}:${Boolean(error)}:${game?.gameId}:${activeTab}:${leaders.map(leader => leader.key).join(',')}`} />
      {ready && Number(game.status) !== STATUS_FINAL && (
        <SyncDock watchRef={heroRef} label={isLive ? 'LIVE' : 'PRE-GAME'} live={isLive}
          lastUpdated={lastUpdated} intervalMs={LIVE_GAMES_REFRESH_MS} onRefresh={() => requestGame(true)} />
      )}
    </div>
  );
}
