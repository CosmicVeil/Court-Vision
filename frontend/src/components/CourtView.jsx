import { useCallback, useEffect, useRef, useState } from 'react';
import { buildApiUrl } from '../config/api';
import ShotChart from './ShotChart';
import OnCourt from './OnCourt';
import CourtCallout from './CourtCallout';
import PlayByPlayTicker from './PlayByPlayTicker';
import { useLiveShots } from '../hooks/useLiveShots';
import { useCallout } from '../hooks/useCallout';
import { kitColor } from '../utils/teamColors';
import { estimateWinProbability, teamNickname } from '../utils/broadcast';
import { STATUS_FINAL, STATUS_LIVE, STATUS_SCHEDULED } from '../utils/liveGames';

/**
 * LIVE COURT tab body. Full horizontal court with two modes:
 *   live  (default while the game is live): recent shots pop and fade, callouts fire,
 *          on-court five + possession tracked, polls every 10s.
 *   all   (default when final): every shot shown, no fade, no polling.
 * The user can switch modes with the Live / All shots toggle.
 */
const PBP_POLL_MS = 10000;

export default function CourtView({ gameId, status, teams: fallbackTeams }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const requestRef = useRef(null);

  const isScheduled = Number(status) === STATUS_SCHEDULED;
  const isLive = Number(status) === STATUS_LIVE;
  const isFinal = Number(status) === STATUS_FINAL;

  // Default mode follows game state; user can override.
  const [mode, setMode] = useState(isFinal ? 'all' : 'live');
  useEffect(() => { setMode(isFinal ? 'all' : 'live'); }, [isFinal]);

  const fetchPlays = useCallback(async (background = false) => {
    if (isScheduled) { setLoading(false); return; }
    requestRef.current?.abort();
    const controller = new AbortController();
    requestRef.current = controller;
    if (!background) setLoading(true);
    try {
      const response = await fetch(buildApiUrl(`games/${encodeURIComponent(gameId)}/playbyplay`), { signal: controller.signal });
      if (!response.ok) throw new Error('Unable to load play-by-play');
      const next = await response.json();
      setData(next);
      setError(null);
    } catch (reason) {
      if (reason.name !== 'AbortError' && !background) setError(reason.message);
    } finally {
      if (requestRef.current === controller) requestRef.current = null;
      if (!background && !controller.signal.aborted) setLoading(false);
    }
  }, [gameId, isScheduled]);

  useEffect(() => {
    fetchPlays(false);
    return () => requestRef.current?.abort();
  }, [fetchPlays]);

  useEffect(() => {
    if (!isLive) return undefined;
    const interval = setInterval(() => fetchPlays(true), PBP_POLL_MS);
    return () => clearInterval(interval);
  }, [isLive, fetchPlays]);

  const teams = data?.teams?.home ? data.teams : fallbackTeams;
  const shots = data?.shots || [];
  const plays = data?.plays || [];
  const onCourt = data?.onCourt || data?.starters || { away: [], home: [] };
  const possession = data?.possession || '';
  const latest = plays[plays.length - 1] || {};
  const win = estimateWinProbability({
    homeScore: latest.homeScore, awayScore: latest.awayScore,
    period: latest.period, clock: latest.clock,
  });
  const flow = gameFlow(plays);

  const liveShots = useLiveShots(shots, mode === 'live' && !isScheduled);
  const callout = useCallout(plays, teams, isLive && mode === 'live');

  if (isScheduled) {
    return (
      <div className="courtview-placeholder">
        <div className="courtview-placeholder-court" aria-hidden="true">🏀</div>
        <h3>Game hasn't started</h3>
        <p>Live play-by-play and the shot chart appear here once this game starts.</p>
      </div>
    );
  }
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

  return (
    <div className="courtview">
      <div className="courtview-head">
        <div className="courtview-mode" role="group" aria-label="Shot display mode">
          <button type="button" className={`mode-btn ${mode === 'live' ? 'active' : ''}`}
            aria-pressed={mode === 'live'} onClick={() => setMode('live')}>Live</button>
          <button type="button" className={`mode-btn ${mode === 'all' ? 'active' : ''}`}
            aria-pressed={mode === 'all'} onClick={() => setMode('all')}>All shots</button>
        </div>
        {isLive && <span className="courtview-livebadge"><span className="pulse-dot" />LIVE</span>}
      </div>

      <section className="oncourt-wrap" aria-label="On the court">
        <h3 className="courtview-ticker-title">On the court</h3>
        <OnCourt onCourt={onCourt} teams={teams} possession={possession} />
      </section>

      <div className="court-stage">
        {possession && (
          <div className="possession-banner" style={{ '--team': kitColor(possession, possession === teams.home ? 'home' : 'away') }}>
            <span>{teamNickname(possession)} possession</span>
            {latest.clock && (
              <span className="possession-clock" data-numeric>
                {latest.periodLabel || `Q${latest.period || ''}`} · {latest.clock}
              </span>
            )}
          </div>
        )}
        {flow && <p className="game-flow">{flow}</p>}
        <ShotChart shots={shots} liveShots={liveShots} teams={teams} mode={mode} callout={null} />
        <CourtCallout play={callout?.play} />
      </div>

      <WinBar teams={teams} win={win} />
      <TeamStats stats={data?.teamStats} teams={teams} />

      <section className="courtview-ticker">
        <h3 className="courtview-ticker-title">Play-by-play</h3>
        <PlayByPlayTicker plays={plays} isLive={isLive} />
      </section>
    </div>
  );
}

function WinBar({ teams, win }) {
  return (
    <section className="winbar" aria-label="Win probability">
      <div className="winbar-row">
        <span style={{ color: kitColor(teams.away, 'away') }}>{teamNickname(teams.away)} {win.away}%</span>
        <span className="winbar-label">Win probability</span>
        <span style={{ color: kitColor(teams.home, 'home') }}>{win.home}% {teamNickname(teams.home)}</span>
      </div>
      <div className="winbar-track">
        <span className="winbar-away" style={{ width: `${win.away}%`, background: kitColor(teams.away, 'away') }} />
        <span className="winbar-home" style={{ width: `${win.home}%`, background: kitColor(teams.home, 'home') }} />
      </div>
    </section>
  );
}

const STAT_ROWS = [
  ['fg', 'Field goals'],
  ['fg3', '3-pointers'],
  ['ft', 'Free throws'],
  ['paint', 'Points in the paint'],
  ['fastBreak', 'Fast break points'],
  ['tov', 'Turnovers'],
];

function TeamStats({ stats, teams }) {
  const away = stats?.away || {};
  const home = stats?.home || {};
  const any = STAT_ROWS.some(([key]) => away[key] || home[key]);
  if (!any) return null;
  return (
    <section className="teamstats" aria-label="Team stats">
      <h3 className="courtview-ticker-title">Team stats</h3>
      <table>
        <thead>
          <tr>
            <th>{teamNickname(teams.away)}</th>
            <th />
            <th>{teamNickname(teams.home)}</th>
          </tr>
        </thead>
        <tbody>
          {STAT_ROWS.map(([key, label]) => (
            <tr key={key}>
              <td data-numeric>{away[key] || '–'}</td>
              <td>{label}</td>
              <td data-numeric>{home[key] || '–'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function gameFlow(plays) {
  const latest = [...plays].reverse().find(play => /timeout|end of the|start of the/i.test(play.text || ''));
  if (!latest) return '';
  return latest.text;
}
