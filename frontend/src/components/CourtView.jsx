import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { buildApiUrl } from '../config/api';
import ShotChart from './ShotChart';
import OnCourt from './OnCourt';
import CourtCallout from './CourtCallout';
import PlayByPlayTicker from './PlayByPlayTicker';
import WinProbChart from './WinProbChart';
import LeadersCompare from './LeadersCompare';
import PillNav from './PillNav';
import StatCompare from './StatCompare';
import TeamLogo from './TeamLogo';
import GamePreview from './GamePreview';
import { useLiveShots } from '../hooks/useLiveShots';
import { useCallout } from '../hooks/useCallout';
import { kitColor } from '../utils/teamColors';
import { teamNickname } from '../utils/broadcast';
import { gameLeaderRows } from '../utils/leaders';
import { STATUS_FINAL, STATUS_LIVE, STATUS_SCHEDULED, formatPeriod } from '../utils/liveGames';
import { getTeamPath } from '../utils/team';
import './LiveCourt.css';

/**
 * The Gamecast tab, split into sub-tabs (the same pills as the box score) so each view stays uncluttered:
 *
 *   Court            the court (score · clock · mode) beside the play-by-play
 *   Players          who is on the floor, and the game leaders
 *   Win probability  the chart, hoverable
 *   Team stats       side-by-side team numbers
 *
 * Two modes for the court:
 *   live  (default while the game is live): the current period's shots, with new ones playing
 *          out one by one, score cards firing, on-court five + possession tracked; polls every 8s.
 *   all   (default when final): every shot shown, no animation, no polling.
 *
 * Before tip-off this tab shows the game preview instead.
 *
 * replay (dev only, ?replay=1): plays a finished game back as if live. Each step asks
 * the backend for a few more plays (?upto=N), so the live code path runs unchanged.
 */
const PBP_POLL_MS = 8000; // the backend keeps a live game's feed for 8s too, so each poll can bring new plays
const REPLAY_STEP_MS = 3000;
const REPLAY_STEP_PLAYS = 8;
const CARD_DELAY_MS = 750; // a scoring card lands about when the ball drops through the net

const SECTIONS = [
  ['court', 'Court'],
  ['players', 'Players'],
  ['winprob', 'Win probability'],
  ['stats', 'Team stats'],
];

const TEAM_STAT_ROWS = [
  { key: 'fg', label: 'Field goals' },
  { key: 'fg3', label: '3-pointers' },
  { key: 'ft', label: 'Free throws' },
  { key: 'paint', label: 'Points in the paint' },
  { key: 'fastBreak', label: 'Fast break points' },
  { key: 'tov', label: 'Turnovers', lowerIsBetter: true },
];

export default function CourtView({ gameId, status, teams: fallbackTeams, game, replay = false }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const requestRef = useRef(null);
  const uptoRef = useRef(REPLAY_STEP_PLAYS);

  const isScheduled = Number(status) === STATUS_SCHEDULED;
  const isLive = Number(status) === STATUS_LIVE;
  const isFinal = Number(status) === STATUS_FINAL;
  // Replay behaves like a live game everywhere below (animations, cards, ticker, Live mode).
  const liveLike = isLive || replay;

  // Default mode follows game state; user can override.
  const [mode, setMode] = useState(isFinal && !replay ? 'all' : 'live');
  const [section, setSection] = useState('court');
  useEffect(() => { setMode(isFinal && !replay ? 'all' : 'live'); }, [isFinal, replay]);

  const fetchPlays = useCallback(async (background = false) => {
    if (isScheduled) { setLoading(false); return; }
    // A poll must not abort the initial load and leave its spinner running.
    if (background && requestRef.current) return;
    requestRef.current?.abort();
    const controller = new AbortController();
    requestRef.current = controller;
    if (!background) setLoading(true);
    try {
      const query = replay ? `?upto=${uptoRef.current}` : '';
      const response = await fetch(buildApiUrl(`games/${encodeURIComponent(gameId)}/playbyplay${query}`), { signal: controller.signal });
      if (!response.ok) throw new Error('Unable to load play-by-play');
      const next = await response.json();
      if (controller.signal.aborted) return;
      setData(next);
      setError(null);
    } catch (reason) {
      if (reason.name !== 'AbortError' && !background) setError(reason.message);
    } finally {
      if (requestRef.current === controller) requestRef.current = null;
      if (!background && !controller.signal.aborted) setLoading(false);
    }
  }, [gameId, isScheduled, replay]);

  useEffect(() => {
    uptoRef.current = REPLAY_STEP_PLAYS;
    fetchPlays(false);
    return () => requestRef.current?.abort();
  }, [fetchPlays]);

  useEffect(() => {
    if (!isLive || replay) return undefined;
    const interval = setInterval(() => fetchPlays(true), PBP_POLL_MS);
    return () => clearInterval(interval);
  }, [isLive, replay, fetchPlays]);

  // Replay: every step, ask for a few more plays until the whole game has been shown.
  const replayDone = replay && data?.totalPlays != null && uptoRef.current >= data.totalPlays;
  useEffect(() => {
    if (!replay || replayDone) return undefined;
    const interval = setInterval(() => {
      uptoRef.current += REPLAY_STEP_PLAYS;
      fetchPlays(true);
    }, REPLAY_STEP_MS);
    return () => clearInterval(interval);
  }, [replay, replayDone, fetchPlays]);

  const teams = data?.teams?.home ? data.teams : fallbackTeams;
  const shots = useMemo(() => data?.shots || [], [data]);
  const plays = useMemo(() => data?.plays || [], [data]);
  const onCourt = data?.onCourt || data?.starters || { away: [], home: [] };
  const possession = data?.possession || '';
  const latest = plays[plays.length - 1] || {};

  // Animations only run while the court is on screen. Switching away resets them, and coming back
  // starts from the shots there are then, so a hidden court never builds up a backlog to replay.
  const onCourtTab = section === 'court';
  const { live, pending, flight, finishFlight } = useLiveShots(shots, mode === 'live' && onCourtTab && !isScheduled && Boolean(data));
  const callout = useCallout(plays, teams, liveLike && mode === 'live' && onCourtTab, CARD_DELAY_MS);

  if (isScheduled) return <GamePreview game={game} />;
  if (loading) return <div className="courtview-loading"><div className="spinner" /><p>LOADING COURT...</p></div>;
  if (error) {
    return (
      <div className="courtview-error">
        <p>{error}</p>
        <button className="expand-btn" onClick={() => fetchPlays(false)}>TRY AGAIN</button>
      </div>
    );
  }
  if (!data?.available || (!shots.length && !plays.length)) {
    return <div className="courtview-placeholder"><h3>No court data yet</h3><p>Play-by-play will appear once the game produces data.</p></div>;
  }

  const leaders = gameLeaderRows(game?.players);
  const statRows = TEAM_STAT_ROWS.map(row => ({
    label: row.label, lowerIsBetter: row.lowerIsBetter,
    away: data.teamStats?.away?.[row.key], home: data.teamStats?.home?.[row.key],
  }));
  const when = [formatPeriod(latest.period), latest.clock].filter(Boolean).join(' · ');
  const awayScore = latest.awayScore ?? 0;
  const homeScore = latest.homeScore ?? 0;

  return (
    <div className="gamecast">
      <PillNav className="bs-tabs gp-tabs" tabClassName="bs-tab" label="Live court section" idPrefix="gc" panelId="gc-panel"
        value={section} onChange={setSection}
        items={SECTIONS.map(([id, label]) => ({ id, label }))} />

      <div id="gc-panel" role="tabpanel" aria-labelledby={`gc-tab-${section}`} className="gc-panel">
        {section === 'court' && (
          <div className="gc-top">
            <section className="gc-card gc-court-card" aria-label="Live court">
              <header className="gc-court-head">
                <div className="gc-scoreline">
                  <Link to={getTeamPath(teams.away)} className="gc-score-team">
                    <TeamLogo tricode={teams.away} className="gc-score-logo" />
                    <span className="gc-score-tri">{teams.away}</span>
                  </Link>
                  <span key={`a${awayScore}`} className={`gc-score ${awayScore > homeScore ? 'is-ahead' : ''}`} data-numeric>{awayScore}</span>
                  <span className="gc-score-sep">–</span>
                  <span key={`h${homeScore}`} className={`gc-score ${homeScore > awayScore ? 'is-ahead' : ''}`} data-numeric>{homeScore}</span>
                  <Link to={getTeamPath(teams.home)} className="gc-score-team">
                    <span className="gc-score-tri">{teams.home}</span>
                    <TeamLogo tricode={teams.home} className="gc-score-logo" />
                  </Link>
                </div>
                <div className="gc-court-tools">
                  {possession && (
                    <span className="gc-possession" style={{ '--team': kitColor(possession, possession === teams.home ? 'home' : 'away') }}>
                      <span className="gc-possession-dot" />{teamNickname(possession)} ball
                    </span>
                  )}
                  <GameState isLive={isLive} replay={replay} replayDone={replayDone} isFinal={isFinal}
                    period={latest.period} clock={latest.clock}
                    step={Math.min(uptoRef.current, data.totalPlays || 0)} total={data.totalPlays} />
                  <div className="courtview-mode" role="group" aria-label="Shot display mode">
                    <button type="button" className={`mode-btn ${mode === 'live' ? 'active' : ''}`}
                      aria-pressed={mode === 'live'} onClick={() => setMode('live')}>Live</button>
                    <button type="button" className={`mode-btn ${mode === 'all' ? 'active' : ''}`}
                      aria-pressed={mode === 'all'} onClick={() => setMode('all')}>All shots</button>
                  </div>
                </div>
              </header>

              <div className="court-stage">
                <ShotChart shots={shots} liveShots={live} pending={pending} period={latest.period} flight={flight}
                  onFlightDone={finishFlight} teams={teams} mode={mode} />
                <CourtCallout key={callout?.play?.id} callout={callout} />
              </div>
            </section>

            <aside className="gc-side">
              <section className="gc-card gc-pbp" aria-label="Play-by-play">
                <h3 className="gc-card-title">Play-by-play</h3>
                <PlayByPlayTicker plays={plays} isLive={liveLike} />
              </section>
            </aside>
          </div>
        )}

        {section === 'players' && (
          <>
            <section className="gc-card" aria-label="On the court">
              <h3 className="gc-card-title">On the court</h3>
              <OnCourt onCourt={onCourt} teams={teams} possession={possession} />
            </section>
            {leaders.length > 0 && (
              <section className="gc-card">
                <LeadersCompare rows={leaders} awayTricode={teams.away} homeTricode={teams.home}
                  title="Game leaders" middle={isFinal ? 'Final' : when || 'In progress'} />
              </section>
            )}
          </>
        )}

        {section === 'winprob' && (
          <section className="gc-card" aria-label="Win probability">
            <WinProbChart plays={plays} teams={teams} />
          </section>
        )}

        {section === 'stats' && (
          <section className="gc-card">
            <StatCompare rows={statRows} awayTricode={teams.away} homeTricode={teams.home} />
          </section>
        )}
      </div>
    </div>
  );
}

// LIVE / REPLAY x/y / FINAL, with the period and clock beside it.
function GameState({ isLive, replay, replayDone, isFinal, period, clock, step, total }) {
  const when = [formatPeriod(period), clock].filter(Boolean).join(' · ');
  if (replay) {
    return (
      <span className="courtview-livebadge is-replay">
        {!replayDone && <span className="pulse-dot" />}
        {replayDone ? 'REPLAY DONE' : `REPLAY ${step}/${total || '?'}`}
        {when && <span className="gc-when" data-numeric>{when}</span>}
      </span>
    );
  }
  if (isLive) {
    return (
      <span className="courtview-livebadge">
        <span className="pulse-dot" />LIVE
        {when && <span className="gc-when" data-numeric>{when}</span>}
      </span>
    );
  }
  return isFinal ? <span className="courtview-livebadge is-final">FINAL</span> : null;
}
