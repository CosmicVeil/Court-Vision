import { STATUS_FINAL, STATUS_LIVE, STATUS_SCHEDULED, formatPeriod, getGameDetailPath } from './liveGames.js';
import { formatSeason } from './pageHero.js';
import { formatDayLabel, formatTipoff, todayInEastern } from './gamePredictions.js';

export const HOME_CARD_LIMIT = 4;

const statusOf = game => Number(game?.status);
const idOf = value => (value === null || value === undefined || value === '' ? null : String(value));
const isOffSchedule = game => /postpon|cancel|suspend/i.test(game?.statusText || '');

// What the cards and favourites read without checking: both teams, and rosters that are lists if sent.
const isObject = value => value !== null && typeof value === 'object';
const isRoster = roster => roster === null || roster === undefined || (Array.isArray(roster) && roster.every(isObject));
const isGame = game => isObject(game) && isObject(game.away) && isObject(game.home)
  && isRoster(game.players?.away) && isRoster(game.players?.home);

// Today's slate, or the next games when today has none. `load` fetches one endpoint and throws on a
// failed response, so an error can't pass for an empty slate. `today` is null only if it never loaded.
const gamesIn = body => {
  if (!Array.isArray(body?.games) || !body.games.every(isGame)) throw new Error('Unexpected games response');
  return body.games;
};

export async function loadHomeGames(load) {
  let today = null;
  try {
    today = gamesIn(await load('games/today'));
    if (today.length > 0) return { status: 'today', today, games: today };
    const games = gamesIn(await load('games/upcoming'));
    return { status: games.length > 0 ? 'upcoming' : 'empty', today, games };
  } catch (error) {
    return { status: 'error', today, games: [], error };
  }
}

// Every rostered player in these games by NBA.com id: his season line, team and game.
function rosterById(games) {
  const roster = new Map();
  for (const game of games || []) {
    for (const side of ['away', 'home']) {
      for (const player of game.players?.[side] || []) {
        const id = idOf(player.personId);
        if (id) roster.set(id, { player, game, side, team: game[side]?.tricode });
      }
    }
  }
  return roster;
}

// A saved player's team can be out of date, so a roster that lists him wins over it.
export function getFavouriteTeams(games, favourites) {
  const roster = rosterById(games);
  return new Set((favourites || [])
    .map(player => roster.get(idOf(player.id))?.team ?? player.team)
    .filter(team => team && team !== 'UNK'));
}

// Live games first, then favourites' teams, then scheduled, then final or called off; otherwise the API's order.
export function selectHomeGames(games, favouriteTeams = new Set(), limit = HOME_CARD_LIMIT) {
  const isFavourite = game => favouriteTeams.has(game.away?.tricode) || favouriteTeams.has(game.home?.tricode);
  const byStatus = game => (isOffSchedule(game) ? 3 : { [STATUS_LIVE]: 0, [STATUS_SCHEDULED]: 2 }[statusOf(game)] ?? 3);
  const rank = game => (byStatus(game) > 0 && isFavourite(game) ? 1 : byStatus(game));
  return [...(games || [])]
    .sort((a, b) => rank(a) - rank(b) || isFavourite(b) - isFavourite(a) || byStatus(a) - byStatus(b))
    .slice(0, limit);
}

// "Tomorrow, 7:00 PM ET" for another day's game, "7:00 PM ET" for today's.
function tipoffLabel(game, today) {
  const time = formatTipoff(game.gameTime);
  const date = new Date(game.gameTime || NaN);
  const day = Number.isNaN(date.getTime()) ? today : todayInEastern(date);
  return day === today ? time : `${formatDayLabel(day, today)}, ${time}`;
}

function statusLine(game, today) {
  if (isOffSchedule(game)) return game.statusText;
  if (statusOf(game) === STATUS_SCHEDULED) return tipoffLabel(game, today);
  if (statusOf(game) === STATUS_FINAL) return game.statusText || 'Final';
  if (/half|end of/i.test(game.statusText || '')) return `Live · ${game.statusText}`;
  return ['Live', [formatPeriod(game.period), game.gameClock].filter(Boolean).join(' ')].filter(Boolean).join(' · ');
}

// What one game card shows. Scores only exist once a game has started.
export function getGameCard(game, today = todayInEastern()) {
  const off = isOffSchedule(game);
  const isLive = statusOf(game) === STATUS_LIVE && !off;
  const showScores = !off && (isLive || statusOf(game) === STATUS_FINAL);
  // A feed that hasn't reported a score yet leaves it blank: not 0, and nobody leads.
  const score = side => {
    const value = game[side]?.score;
    return !showScores || value === null || value === undefined || value === '' || !Number.isFinite(Number(value)) ? null : Number(value);
  };
  const leads = (side, other) => score(side) !== null && score(other) !== null && score(side) > score(other);
  const linkLabel = isLive ? 'Follow live' : showScores ? 'Box score' : 'Game details';
  return {
    isLive,
    status: statusLine(game, today),
    arena: typeof game.arena === 'string' ? game.arena : '',
    path: getGameDetailPath(game.gameId),
    linkLabel,
    ariaLabel: `${linkLabel}: ${game.away?.name || game.away?.tricode} at ${game.home?.name || game.home?.tricode}`,
    teams: [['away', 'home'], ['home', 'away']].map(([side, other]) => ({
      side,
      tricode: game[side]?.tricode,
      name: game[side]?.name || '',
      logo: game[side]?.logo,
      score: score(side),
      isLeading: leads(side, other),
    })),
  };
}

// The line under the signed-in heading. Empty until today's slate is known, and after an error:
// "No games today" is only said when the request succeeded and came back empty.
export function getTodaySummary(today) {
  if (!today) return '';
  if (today.length === 0) return 'No games today';
  const count = `${today.length} ${today.length === 1 ? 'game' : 'games'} today`;
  const playable = today.filter(game => !isOffSchedule(game));
  const live = playable.filter(game => statusOf(game) === STATUS_LIVE).length;
  if (live > 0) return `${count}, ${live} live now`;
  const scheduled = playable.filter(game => statusOf(game) === STATUS_SCHEDULED && game.gameTime)
    .sort((a, b) => new Date(a.gameTime) - new Date(b.gameTime));
  if (scheduled.length === 0) return playable.length === today.length && playable.every(game => statusOf(game) === STATUS_FINAL) ? `${count}, all final` : count;
  const started = playable.some(game => statusOf(game) === STATUS_FINAL);
  return `${count}, ${started ? 'next' : 'first'} tip ${formatTipoff(scheduled[0].gameTime)}`;
}

const AVERAGES = [['ppg', 'PPG'], ['apg', 'APG'], ['rpg', 'RPG']];

// One saved player on Home. His own averages come with the list, marked with their season. One starred
// a moment ago has none yet, so the card falls back to the roster's, which are LAST season's (the
// backend's season dataset; live box scores carry none). Either way it says which season. `game` is
// null for a day off and undefined while unknown.
export function getHomeFavourite(player, today) {
  const entry = rosterById(today).get(idOf(player.id));
  const hasAverages = !player.season && entry && AVERAGES.some(([key]) => Number.isFinite(entry.player[`season_${key}`]));
  const average = key => (hasAverages ? entry.player[`season_${key}`] : player.stats?.[`${key}_last`]);
  return {
    team: entry?.team ?? (player.team === 'UNK' ? null : player.team),
    position: player.position === 'UNK' ? entry?.player.position : player.position,
    statsLabel: hasAverages ? 'Last season' : player.season ? `${formatSeason(player.season)} season` : 'Season averages',
    stats: AVERAGES.map(([key, label]) => ({
      key, label, value: Number.isFinite(average(key)) ? average(key).toFixed(1) : '—',
    })),
    game: findGame(player, today, entry),
  };
}

// Rosters can miss a player (a rookie, or one inactive tonight), so his saved team is the fallback.
// Missing from a roster alone never means a day off.
function findGame(player, today, entry) {
  if (!today) return undefined;
  if (entry) return describeGame(entry);
  if (today.length === 0) return null;
  if (!player.team || player.team === 'UNK') return undefined;
  for (const game of today) {
    const side = ['away', 'home'].find(key => game[key]?.tricode === player.team);
    if (side) return describeGame({ game, side });
  }
  return null;
}

function describeGame({ game, side }) {
  const opponent = game[side === 'home' ? 'away' : 'home']?.tricode;
  return {
    path: getGameDetailPath(game.gameId),
    label: `${side === 'home' ? 'vs' : 'at'} ${opponent} · ${statusLine(game, todayInEastern())}`,
  };
}
