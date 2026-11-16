import { useEffect, useMemo, useRef, useState } from 'react';
import CourtSVG from './CourtSVG';
import { FULL_COURT } from '../utils/courtGeometry';
import { shotKitColor } from '../utils/teamColors';

// Possession callout is centred on the court (both axes), in court feet.
const CALLOUT_X = FULL_COURT.LENGTH / 2;  // 47
const CALLOUT_Y = FULL_COURT.WIDTH / 2;   // 25
import {
  projectAll, periodsPresent, shootersPresent, applyFilters, summarise, lastName,
} from '../utils/shotFilters';

/**
 * Full-court shot chart with two modes:
 *   - 'live'  : only the shots in `liveShots` are drawn (they pop then fade; the
 *               parent manages which shots are currently "live").
 *   - 'all'   : every shot is drawn persistently, subject to filters.
 * Filters (team / period / player) apply in both modes.
 *
 * Props:
 *   shots      — full shot list from /playbyplay
 *   liveShots  — subset currently visible in live mode (each {...shot, _fading})
 *   teams      — { home, away } tricodes
 *   mode       — 'live' | 'all'
 *   callout    — optional {play, side} to show big text over the court
 */
export default function ShotChart({ shots = [], liveShots = [], teams = {}, mode = 'all', callout = null }) {
  const [filters, setFilters] = useState({ team: 'both', period: 'all', player: 'all' });
  const [hovered, setHovered] = useState(null);
  const [flight, setFlight] = useState(null);
  const seenShot = useRef(null);

  const projected = useMemo(() => projectAll(shots, teams), [shots, teams]);
  const periods = useMemo(() => periodsPresent(shots), [shots]);
  const players = useMemo(() => shootersPresent(shots), [shots]);

  const filteredAll = useMemo(() => applyFilters(projected, teams, filters), [projected, teams, filters]);

  // In live mode we render the parent-supplied live subset (still honouring filters);
  // in all mode we render every filtered shot.
  const liveProjected = useMemo(() => {
    if (mode !== 'live') return [];
    const byIndex = new Map(projected.map(p => [p.index, p]));
    return liveShots
      .map(s => {
        const p = byIndex.get(s.index);
        return p ? { ...p, _fading: s._fading } : null;
      })
      .filter(Boolean)
      .filter(s => applyFilters([s], teams, filters).length > 0);
  }, [mode, liveShots, projected, teams, filters]);

  const rendered = mode === 'live' ? liveProjected : filteredAll;
  const summary = summarise(mode === 'live' ? filteredAll : filteredAll);

  // The newest shot arcs into the rim. Opening the tab plays the last one once,
  // then each new shot plays as it arrives.
  useEffect(() => {
    const newest = projected[projected.length - 1];
    if (!newest) return undefined;
    if (newest.index === seenShot.current) return undefined;
    seenShot.current = newest.index;
    setFlight({ ...newest, key: `${newest.index}-${Date.now()}` });
    const timer = setTimeout(() => setFlight(null), 1100);
    return () => clearTimeout(timer);
  }, [projected]);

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
          <span className="shotchart-made">{summary.made} made</span>
          <span className="shotchart-of">of {summary.total} shots</span>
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
            const r = active ? 1.5 : 1.05;
            return (
              <circle
                key={shot.index}
                cx={shot.cx}
                cy={shot.cy}
                r={r}
                className={`shot-dot ${shot.made ? 'is-made' : 'is-missed'} ${active ? 'is-active' : ''}
                  ${mode === 'live' ? 'is-live-dot' : ''} ${shot._fading ? 'is-fading' : ''}`}
                style={shot.made ? { fill: color, stroke: color } : { fill: 'transparent', stroke: color }}
                onMouseEnter={() => setHovered(shot)}
                onMouseLeave={() => setHovered(c => (c?.index === shot.index ? null : c))}
                onFocus={() => setHovered(shot)}
                onBlur={() => setHovered(c => (c?.index === shot.index ? null : c))}
                tabIndex={0}
                role="img"
                aria-label={`${shot.player || 'Unknown'} ${shot.made ? 'made' : 'missed'} ${shot.zone} from ${shot.distance} feet`}
              />
            );
          })}

          {/* Big possession callout over the relevant end */}
          {callout && callout.play && (
            <g className={`court-callout cat-${callout.play.category}`} aria-hidden="true">
              {/* Dark scrim behind the text so it reads over shot dots */}
              <rect x={CALLOUT_X - 22} y={CALLOUT_Y - 7} width={44} height={14} rx={2}
                className="court-callout-scrim" />
              <text x={CALLOUT_X} y={CALLOUT_Y} textAnchor="middle" className="court-callout-text">
                <tspan x={CALLOUT_X} dy="-0.15em" className="court-callout-name">
                  {lastName(callout.play.player).toUpperCase()}
                </tspan>
                <tspan x={CALLOUT_X} dy="1.3em" className="court-callout-event">
                  {calloutText(callout.play)}
                </tspan>
              </text>
            </g>
          )}
          {flight && <ShotFlight shot={flight} />}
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

      {rendered.length === 0 && (
        <p className="shotchart-note">
          {mode === 'live' ? 'Waiting for the next shot…' : 'No shots match these filters.'}
        </p>
      )}
    </div>
  );
}

// A ball that leaves the shooter's spot and drops into (or off) the rim.
function ShotFlight({ shot }) {
  const hoopX = shot.side === 'home'
    ? FULL_COURT.LENGTH - FULL_COURT.HOOP_FROM_BASELINE
    : FULL_COURT.HOOP_FROM_BASELINE;
  const hoopY = FULL_COURT.WIDTH / 2;
  const landX = shot.made ? hoopX : hoopX + (shot.side === 'home' ? -5 : 5);
  const landY = shot.made ? hoopY : hoopY + (shot.cy < hoopY ? -2.5 : 2.5);
  const mx = (shot.cx + landX) / 2;
  const my = Math.min(shot.cy, landY) - 14;
  const path = `M ${shot.cx} ${shot.cy} Q ${mx} ${my} ${landX} ${landY}`;
  const gradId = `ball-${shot.key}`;
  return (
    <g className="shot-flight" aria-hidden="true">
      <defs>
        <radialGradient id={gradId} cx="35%" cy="35%" r="65%">
          <stop offset="0%" stopColor="#ffd7a1" />
          <stop offset="45%" stopColor="#ef6c00" />
          <stop offset="100%" stopColor="#6d2800" />
        </radialGradient>
      </defs>
      <g>
        <animateMotion dur="0.9s" fill="freeze" path={path} calcMode="spline" keyTimes="0;1" keySplines="0.15 0.7 0.3 1" />
        <circle r="1.15" fill={`url(#${gradId})`} />
        <circle cx="-0.28" cy="-0.32" r="0.28" fill="rgba(255,255,255,0.8)" />
      </g>
    </g>
  );
}

// Callout body text: the point value for makes, the word for defensive events.
function calloutText(play) {
  switch (play.category) {
    case 'three': return '3 POINTS';
    case 'dunk': return 'DUNK';
    case 'steal': return 'STEAL';
    case 'block': return 'BLOCK';
    case 'score': return `${play.scoreValue || 2} POINTS`;
    default: return '';
  }
}
