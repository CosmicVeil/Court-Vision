/**
 * Head-to-head leader rows, one shape for three uses:
 *   - during/after a game, from the box score         (gameLeaderRows)
 *   - before tip-off, from season averages            (seasonLeaderRows)
 *   - before tip-off, from the per-game model         (projectedLeaderRows)
 * Both feed <LeadersCompare>, so the page looks the same before and during the game.
 *
 * Row: { key, label, away: Side | null, home: Side | null }
 * Side: { name, jersey, playerId, value, display, sub, out }
 */

/** "Tyrese Maxey" -> "T. Maxey", the way ESPN abbreviates leaders. */
export function shortName(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length < 2) return parts[0] || '';
  return `${parts[0][0]}. ${parts.slice(1).join(' ')}`;
}

// Strictly greater, so a tie keeps the first player in the list.
function best(players, key) {
  let top = null;
  for (const player of players || []) {
    const value = Number(player?.[key]);
    if (Number.isFinite(value) && value > 0 && (!top || value > Number(top[key]))) top = player;
  }
  return top;
}

const GAME_ROWS = [
  ['pts', 'Points', p => `${p.fgm ?? 0}-${p.fga ?? 0} FG`],
  ['reb', 'Rebounds', p => (p.min && p.min !== '-' ? `${p.min} MIN` : '')],
  ['ast', 'Assists', p => `${p.tov ?? 0} TO`],
];

/** Top scorer, rebounder and passer for each team, from `game.players` ({away:[], home:[]}). */
export function gameLeaderRows(players) {
  return GAME_ROWS.flatMap(([key, label, sub]) => {
    const side = team => {
      const p = best(players?.[team], key);
      return p ? {
        name: p.name, jersey: p.jerseyNum, playerId: p.personId,
        value: Number(p[key]), display: String(p[key]), sub: sub(p), out: false,
      } : null;
    };
    const away = side('away');
    const home = side('home');
    return away || home ? [{ key, label, away, home }] : [];
  });
}

const oneDecimal = value => (Number.isFinite(Number(value)) ? Number(value).toFixed(1) : '–');
const isOut = player => String(player?.injury?.status_abbr || player?.injury?.status || '').toUpperCase() === 'OUT';

const SEASON_ROWS = [
  ['ppg', 'Points', p => `${oneDecimal(p.fg_pct)} FG%, ${oneDecimal(p.fg3_pct)} 3P%`],
  ['rpg', 'Rebounds', p => `${p.games_played ?? 0} GP`],
  ['apg', 'Assists', p => `${p.games_played ?? 0} GP`],
];

/** Each team's season leaders (per-game averages) from the two /api/teams rosters. */
export function seasonLeaderRows(awayRoster, homeRoster) {
  return SEASON_ROWS.flatMap(([key, label, sub]) => {
    const side = roster => {
      const p = best(roster, key);
      return p ? {
        name: p.name, jersey: '', playerId: p.id,
        value: Number(p[key]), display: oneDecimal(p[key]), sub: sub(p), out: isOut(p),
      } : null;
    };
    const away = side(awayRoster);
    const home = side(homeRoster);
    return away || home ? [{ key, label, away, home }] : [];
  });
}

const PROJECTED_ROWS = [
  ['predicted_pts', 'Points'],
  ['predicted_reb', 'Rebounds'],
  ['predicted_ast', 'Assists'],
  ['predicted_fg3m', '3-pointers'],
];

/** Each team's highest projection for this game, per stat, from /api/game-predictions rows. */
export function projectedLeaderRows(rows, awayTricode, homeTricode) {
  return PROJECTED_ROWS.flatMap(([key, label]) => {
    const side = tricode => {
      const p = best((rows || []).filter(row => row?.team === tricode), key);
      if (!p) return null;
      const minutes = Number(p.predicted_minutes);
      return {
        name: p.name, jersey: '', playerId: p.id,
        value: Number(p[key]), display: oneDecimal(p[key]),
        sub: Number.isFinite(minutes) && minutes > 0 ? `${minutes.toFixed(1)} min projected` : '', out: false,
      };
    };
    const away = side(awayTricode);
    const home = side(homeTricode);
    return away || home ? [{ key, label, away, home }] : [];
  });
}
