/**
 * Shot projection and filtering helpers for the shot chart.
 *
 * Shots come from the backend /playbyplay endpoint, each shaped:
 *   { x, y, made, value, type, player, playerId, team, period, clock }
 * where x/y are ESPN half-court coordinates. projectAll() maps each shot onto
 * full-court SVG feet using the team's attacking end (away = left, home = right)
 * and attaches display fields the chart needs.
 */
import { espnToFullCourt, shotDistanceFt, shotZone } from './courtGeometry';

/** Which end a team attacks: away → left, home → right. */
function sideForTeam(team, teams) {
  if (!team || !teams) return 'away';
  if (team === teams.home) return 'home';
  return 'away';
}

/**
 * Project every shot to court coordinates, dropping any with unusable coords.
 * Each result keeps its original array index so live mode can match by index.
 */
export function projectAll(shots = [], teams = {}) {
  const projected = [];
  shots.forEach((shot, index) => {
    const side = sideForTeam(shot.team, teams);
    const point = espnToFullCourt(shot.x, shot.y, side);
    if (!point) return;
    projected.push({
      ...shot,
      index,
      side,
      cx: point.x,
      cy: point.y,
      distance: shotDistanceFt(shot.x, shot.y),
      zone: shotZone(shot.x, shot.y, shot.value),
    });
  });
  return projected;
}

/** Distinct periods present in the shot list, as { value, label } for a select. */
export function periodsPresent(shots = []) {
  const seen = new Map();
  shots.forEach(shot => {
    const p = Number(shot.period);
    if (!p || seen.has(p)) return;
    seen.set(p, { value: String(p), label: periodLabel(p) });
  });
  return [...seen.values()].sort((a, b) => Number(a.value) - Number(b.value));
}

/** Distinct shooter names present, sorted for a player select. */
export function shootersPresent(shots = []) {
  const names = new Set();
  shots.forEach(shot => { if (shot.player) names.add(shot.player); });
  return [...names].sort((a, b) => a.localeCompare(b));
}

/**
 * Apply the active team / period / player filters to projected shots.
 * filters = { team: 'both'|'away'|'home', period: 'all'|'<n>', player: 'all'|'<name>' }
 */
export function applyFilters(projected = [], teams = {}, filters = {}) {
  const { team = 'both', period = 'all', player = 'all' } = filters;
  return projected.filter(shot => {
    if (team !== 'both') {
      const wanted = team === 'home' ? teams.home : teams.away;
      if (shot.team !== wanted) return false;
    }
    if (period !== 'all' && String(shot.period) !== String(period)) return false;
    if (player !== 'all' && shot.player !== player) return false;
    return true;
  });
}

/** Made / total / FG% over a list of shots. */
export function summarise(shots = []) {
  const total = shots.length;
  const made = shots.reduce((n, shot) => n + (shot.made ? 1 : 0), 0);
  const pct = total ? Math.round((made / total) * 100) : 0;
  return { made, total, pct };
}

/** Made / total / FG% for each team separately: { away, home }. */
export function summariseByTeam(shots = []) {
  return {
    away: summarise(shots.filter(shot => shot.side === 'away')),
    home: summarise(shots.filter(shot => shot.side === 'home')),
  };
}

/** Last token of a player name, for compact labels and callouts. */
export function lastName(player = '') {
  const parts = String(player).trim().split(/\s+/);
  return parts.length ? parts[parts.length - 1] : '';
}

function periodLabel(p) {
  if (p >= 5) return p - 4 > 1 ? `OT${p - 4}` : 'OT';
  return `Q${p}`;
}
