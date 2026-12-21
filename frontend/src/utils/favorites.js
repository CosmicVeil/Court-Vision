// Shapes and ids of favourite players, and the list older versions kept in the browser. The account's
// own list lives in favoritesStore.js.

const FAVORITES_KEY = 'nba_favorites';
const DECLINED_KEY = 'nba_favorites_declined';

const toFiniteOrNull = (value) => {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
};

const pick = (player, key, aliases = []) => {
  for (const candidate of [key, ...aliases]) {
    const value = player.stats?.[candidate] ?? player.trends?.[candidate] ?? player[candidate];
    if (value !== null && value !== undefined) return value;
  }
  return null;
};

export const normalizeFavoritePlayer = (player = {}) => {
  const stat = (key, aliases) => toFiniteOrNull(pick(player, key, aliases));
  const trends = {
    ppg_trend: stat('ppg_trend'),
    apg_trend: stat('apg_trend'),
    rpg_trend: stat('rpg_trend'),
    consistency_score: stat('consistency_score'),
  };

  return {
    ...player,
    id: player.id ?? player.personId ?? player.player_id,
    name: player.name ?? player.player_name ?? 'Unknown Player',
    team: player.team ?? player.team_abbreviation ?? 'UNK',
    position: player.position ?? 'UNK',
    age: toFiniteOrNull(player.age),
    height: toFiniteOrNull(player.height),
    weight: toFiniteOrNull(player.weight),
    stats: {
      ppg_last: stat('ppg_last', ['ppg']), apg_last: stat('apg_last', ['apg']),
      rpg_last: stat('rpg_last', ['rpg']), spg_last: stat('spg_last', ['spg']),
      bpg_last: stat('bpg_last', ['bpg']), tov_last: stat('tov_last', ['tov']),
      minutes: stat('minutes', ['mpg_last', 'mpg']), fg_pct_last: stat('fg_pct_last', ['fg_pct']),
      fg3_pct_last: stat('fg3_pct_last', ['fg3_pct']), ft_pct_last: stat('ft_pct_last', ['ft_pct']),
      games_played: stat('games_played', ['games_played_last']),
    },
    trends: Object.values(trends).some(value => value !== null) ? trends : null,
  };
};

const idOf = (player) => player.id ?? player.personId ?? player.player_id;

// An NBA.com person id as a number (2544 or "2544"), or null when it isn't one.
export const toPlayerId = (value) => {
  const id = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
  return Number.isInteger(id) && id > 0 && id <= 999_999_999 ? id : null;
};

// One entry per player, the first one saved. Ids compare as text: 7 and "7" are the same player.
export const uniqueFavorites = (players) => {
  const seen = new Set();
  return players.filter(player => {
    const key = String(idOf(player) ?? player.name);
    return seen.has(key) ? false : seen.add(key);
  });
};

const readBrowserList = () => {
  try {
    const saved = JSON.parse(localStorage.getItem(FAVORITES_KEY));
    return Array.isArray(saved) ? saved.filter(player => player && typeof player === 'object') : [];
  } catch {
    return [];
  }
};

// Players saved in this browser before favourites moved to accounts. Nothing says who saved them, so
// they are never shown: only counted, then moved or left alone. Entries without a usable id can't move.
export const getBrowserFavorites = () => uniqueFavorites(readBrowserList()
  .map(player => ({ ...player, id: toPlayerId(idOf(player)) })).filter(player => player.id !== null));

// Call once the account has the player. The last one out takes the whole key with it.
export const removeBrowserFavorite = (playerId) => {
  try {
    const left = readBrowserList().filter(player => toPlayerId(idOf(player)) !== playerId);
    if (left.some(player => toPlayerId(idOf(player)) !== null)) localStorage.setItem(FAVORITES_KEY, JSON.stringify(left));
    else [FAVORITES_KEY, DECLINED_KEY].forEach(key => localStorage.removeItem(key));
  } catch {
    // Still there, so the account is asked again; saving a player twice changes nothing.
  }
};

const readDeclined = () => {
  try {
    const accounts = JSON.parse(localStorage.getItem(DECLINED_KEY));
    return Array.isArray(accounts) ? accounts : [];
  } catch {
    return [];
  }
};

// Accounts that said the old list isn't theirs. Whoever it does belong to is still asked.
export const hasDeclinedBrowserFavorites = (account) => readDeclined().includes(account);

export const declineBrowserFavorites = (account) => {
  try {
    localStorage.setItem(DECLINED_KEY, JSON.stringify([...new Set([...readDeclined(), account])]));
  } catch {
    // Not remembered: the question comes back next visit.
  }
};
