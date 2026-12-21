import { useEffect, useMemo, useState } from 'react';
import CourtSVG from './CourtSVG';
import ShotFlight from './ShotFlight';
import { shotKitColor } from '../utils/teamColors';
import {
  projectAll, periodsPresent, shootersPresent, applyFilters, summarise,
} from '../utils/shotFilters';

/**
 * Full-court shot chart with two modes:
 *   - 'live'  : each new shot plays out (ball in the air, then a dot that fades later).
 *               The parent's useLiveShots hook decides which shot is in the air (`flight`)
 *               and which dots are still showing (`liveShots`).
 *   - 'all'   : every shot is drawn persistently, subject to filters.
 * Filters (team / period / player) apply in both modes.
 *
 * Every dot is the same size, and hovering one adds a halo instead of resizing it, so the
 * chart never jitters.
 *
 * Props:
 *   shots        — full shot list from /playbyplay
 *   liveShots    — dots currently showing in live mode: [{ index, _fading }]
 *   flight       — the shot in the air now: { index, key, speed } | null
 *   onFlightDone — called when that ball's animation ends
 *   teams        — { home, away } tricodes
 *   mode         — 'live' | 'all'
 */
export default function ShotChart({
  shots = [], liveShots = [], flight = null, onFlightDone, teams = {}, mode = 'all',
}) {
  const [filters, setFilters] = useState({ team: 'both', period: 'all', player: 'all' });
  const [hovered, setHovered] = useState(null);

  const projected = useMemo(() => projectAll(shots, teams), [shots, teams]);
  const periods = useMemo(() => periodsPresent(shots), [shots]);
  const players = useMemo(() => shootersPresent(shots), [shots]);
  const filteredAll = useMemo(() => applyFilters(projected, teams, filters), [projected, teams, filters]);

  // Live mode renders the parent's current dots (still honouring the filters).
  const rendered = useMemo(() => {
    if (mode !== 'live') return filteredAll;
    const byIndex = new Map(projected.map(p => [p.index, p]));
    return liveShots
      .map(s => {
        const p = byIndex.get(s.index);
        return p ? { ...p, _fading: s._fading } : null;
      })
      .filter(Boolean)
      .filter(s => applyFilters([s], teams, filters).length > 0);
  }, [mode, filteredAll, liveShots, projected, teams, filters]);

  // The shot in the air. If a filter hides it, there is nothing to draw, but the queue must still move on.
  const flightShot = useMemo(() => {
    if (mode !== 'live' || !flight) return null;
    const shot = projected.find(p => p.index === flight.index);
    return shot && applyFilters([shot], teams, filters).length > 0 ? shot : null;
  }, [mode, flight, projected, teams, filters]);

  useEffect(() => {
    if (flight && !flightShot) onFlightDone?.();
  }, [flight, flightShot, onFlightDone]);

  const summary = summarise(filteredAll);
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
        <div className="shotchart-summary" data-numeric>
          <span className="shotchart-made">{summary.made}/{summary.total}</span>
          <span className="shotchart-of">FG</span>
          <span className="shotchart-pct">{summary.pct}%</span>
        </div>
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
              <g key={shot.index} className={`shot ${mode === 'live' ? 'is-live' : ''} ${shot._fading ? 'is-fading' : ''}`}>
                {mode === 'live' && shot.made && !shot._fading && (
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
          {mode === 'live' ? 'Waiting for the next shot…' : 'No shots match these filters.'}
        </p>
      )}
    </div>
  );
}
