import { useEffect, useMemo, useState } from 'react';
import CourtSVG from './CourtSVG';
import ShotFlight from './ShotFlight';
import { shotKitColor } from '../utils/teamColors';
import {
  projectAll, periodsPresent, shootersPresent, applyFilters, summariseByTeam,
} from '../utils/shotFilters';

/**
 * Full-court shot chart with two modes:
 *   - 'live'  : the current period's shots, with each new one playing out on top (ball in
 *               the air, then a highlighted dot that settles into a normal one).
 *               The parent's useLiveShots hook decides which shot is in the air (`flight`),
 *               which are still waiting (`pending`) and which are freshly landed (`liveShots`).
 *   - 'all'   : every shot is drawn persistently, subject to filters.
 * Filters (team / period / player) apply in both modes.
 *
 * Every dot is the same size, and hovering one adds a halo instead of resizing it, so the
 * chart never jitters.
 *
 * Props:
 *   shots        — full shot list from /playbyplay
 *   liveShots    — freshly landed dots in live mode: [{ index, _fading }]
 *   pending      — indices queued or in the air (not drawn as dots yet)
 *   period       — the period being played, which live mode shows
 *   flight       — the shot in the air now: { index, key, speed } | null
 *   onFlightDone — called when that ball's animation ends
 *   teams        — { home, away } tricodes
 *   mode         — 'live' | 'all'
 */
export default function ShotChart({
  shots = [], liveShots = [], pending = [], period = null, flight = null, onFlightDone, teams = {}, mode = 'all',
}) {
  const [filters, setFilters] = useState({ team: 'both', period: 'all', player: 'all' });
  const [hovered, setHovered] = useState(null);

  const projected = useMemo(() => projectAll(shots, teams), [shots, teams]);
  const periods = useMemo(() => periodsPresent(shots), [shots]);
  const players = useMemo(() => shootersPresent(shots), [shots]);
  const filteredAll = useMemo(() => applyFilters(projected, teams, filters), [projected, teams, filters]);

  // Live mode: this period's shots (unless a period is picked), minus the ones still to play out.
  // A freshly landed shot keeps the same key as a settled one, so it never flickers when its highlight ends.
  const rendered = useMemo(() => {
    if (mode !== 'live') return filteredAll;
    const waiting = new Set(pending);
    const fresh = new Map(liveShots.map(s => [s.index, s]));
    return filteredAll
      .filter(s => filters.period !== 'all' || !period || Number(s.period) === Number(period))
      .filter(s => !waiting.has(s.index))
      .map(s => ({ ...s, _fresh: fresh.has(s.index) && !fresh.get(s.index)._fading }));
  }, [mode, filteredAll, liveShots, pending, period, filters.period]);

  // The shot in the air. If a filter hides it, there is nothing to draw, but the queue must still move on.
  const flightShot = useMemo(() => {
    if (mode !== 'live' || !flight) return null;
    const shot = projected.find(p => p.index === flight.index);
    return shot && applyFilters([shot], teams, filters).length > 0 ? shot : null;
  }, [mode, flight, projected, teams, filters]);

  useEffect(() => {
    if (flight && !flightShot) onFlightDone?.();
  }, [flight, flightShot, onFlightDone]);

  // Shooting per team, for whatever the filters show.
  const byTeam = summariseByTeam(filteredAll);
  const update = patch => setFilters(prev => ({ ...prev, ...patch }));

  return (
    <div className="shotchart">
      <div className="shotchart-controls">
        <div className="shotchart-filters">
          <label className="sc-filter">
            <span>Team</span>
            <select value={filters.team} onChange={e => update({ team: e.target.value })}>
              <option value="both">Both</option>
              <option value="away">{teams.away || 'Away'}</option>
              <option value="home">{teams.home || 'Home'}</option>
            </select>
          </label>
          <label className="sc-filter">
            <span>Period</span>
            <select value={filters.period} onChange={e => update({ period: e.target.value })}>
              <option value="all">All</option>
              {periods.map(p => <option key={p.value} value={p.value}>{p.label}</option>)}
            </select>
          </label>
          <label className="sc-filter">
            <span>Player</span>
            <select value={filters.player} onChange={e => update({ player: e.target.value })}>
              <option value="all">All players</option>
              {players.map(name => <option key={name} value={name}>{name}</option>)}
            </select>
          </label>
        </div>
        <div className="shotchart-legend" aria-hidden="true">
          <span className="legend-item"><span className="legend-dot made" /> Made</span>
          <span className="legend-item"><span className="legend-dot missed" /> Missed</span>
        </div>
        <dl className="shotchart-summary">
          {['away', 'home'].map(side => (
            <div key={side} style={{ '--dot': shotKitColor(teams[side], side) }}>
              <dt>{teams[side] || side}</dt>
              <dd data-numeric>
                <span className="shotchart-made">{byTeam[side].made}/{byTeam[side].total}</span>
                <span className="shotchart-pct">{byTeam[side].pct}% FG</span>
              </dd>
            </div>
          ))}
        </dl>
      </div>

      <div className="shotchart-court">
        <CourtSVG
          awayLabel={teams.away} homeLabel={teams.home}
          awayColor={shotKitColor(teams.away, 'away')} homeColor={shotKitColor(teams.home, 'home')}
        >
          {rendered.map(shot => {
            const color = shotKitColor(shot.team, shot.side);
            const active = hovered?.index === shot.index;
            const style = { '--dot': color };
            return (
              <g key={shot.index} className={`shot ${shot._fresh ? 'is-live' : ''}`}>
                {shot._fresh && shot.made && (
                  <circle className="shot-ripple" cx={shot.cx} cy={shot.cy} r="1" style={style} />
                )}
                {active && <circle className="shot-halo" cx={shot.cx} cy={shot.cy} r="1.9" style={style} />}
                <circle
                  cx={shot.cx}
                  cy={shot.cy}
                  r="1"
                  className={`shot-dot ${shot.made ? 'is-made' : 'is-missed'}`}
                  style={style}
                  onMouseEnter={() => setHovered(shot)}
                  onMouseLeave={() => setHovered(c => (c?.index === shot.index ? null : c))}
                  onFocus={() => setHovered(shot)}
                  onBlur={() => setHovered(c => (c?.index === shot.index ? null : c))}
                  tabIndex={0}
                  role="img"
                  aria-label={`${shot.player || 'Unknown'} ${shot.made ? 'made' : 'missed'} ${shot.zone} from ${shot.distance} feet`}
                />
              </g>
            );
          })}

          {flightShot && <ShotFlight key={flight.key} shot={flightShot} speed={flight.speed} onDone={onFlightDone} />}
        </CourtSVG>

        {hovered && (
          <div className="shot-tooltip" role="status">
            <span className="shot-tooltip-player">{hovered.player || 'Unknown player'}</span>
            <span className="shot-tooltip-row">
              <span className={`shot-tooltip-result ${hovered.made ? 'made' : 'missed'}`}>
                {hovered.made ? 'MADE' : 'MISSED'}
              </span>
              <span>{hovered.type || hovered.zone}</span>
            </span>
            <span className="shot-tooltip-meta" data-numeric>
              {hovered.distance} ft · {hovered.value}PT · {hovered.team}
            </span>
          </div>
        )}
      </div>

      {rendered.length === 0 && !flightShot && (
        <p className="shotchart-note">
          {mode === 'live' ? 'No shots yet this period.' : 'No shots match these filters.'}
        </p>
      )}
    </div>
  );
}
