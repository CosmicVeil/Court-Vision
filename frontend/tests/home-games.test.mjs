import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getFavouriteTeams, getGameCard, getHomeFavourite, getTodaySummary, loadHomeGames, selectHomeGames,
} from '../src/utils/homeGames.js';
import { loadFrontendModule, renderComponent } from './render-helpers.mjs';

const { default: HomeGames } = loadFrontendModule('src/components/HomeGames.jsx');

const today = '2026-12-20';
const game = (gameId, away, home, status, extra = {}) => ({
  gameId, status, period: 0, gameClock: '', statusText: '', gameTime: '2026-12-21T00:00:00Z', arena: 'Test Arena',
  away: { tricode: away, name: `${away} Team`, score: 0 }, home: { tricode: home, name: `${home} Team`, score: 0 },
  players: { away: [], home: [] }, ...extra,
});
const ids = games => games.map(item => item.gameId);

test('a failed request is an error, never an empty slate', async () => {
  const failed = await loadHomeGames(async () => { throw new Error('500'); });
  assert.equal(failed.status, 'error');
  assert.equal(failed.today, null);
  const halfway = await loadHomeGames(async path => {
    if (path === 'games/upcoming') throw new Error('500');
    return { games: [] };
  });
  assert.equal(halfway.status, 'error');
  assert.deepEqual(halfway.today, [], 'today did load, and was empty');
  assert.equal((await loadHomeGames(async () => ({ games: [] }))).status, 'empty');
});

test('upcoming games are requested only when today has none', async () => {
  const calls = [];
  const load = answers => async path => { calls.push(path); return { games: answers[path] }; };
  const now = [game('1', 'AAA', 'BBB', 1)];
  assert.deepEqual(await loadHomeGames(load({ 'games/today': now })), { status: 'today', today: now, games: now });
  assert.deepEqual(calls.splice(0), ['games/today']);
  assert.equal((await loadHomeGames(load({ 'games/today': [], 'games/upcoming': now }))).status, 'upcoming');
  assert.deepEqual(calls, ['games/today', 'games/upcoming']);
});

test('live games come first, then favourites\' teams, then scheduled, then final, four at most', () => {
  const games = [game('final', 'A', 'B', 3), game('soon', 'C', 'D', 1), game('favFinal', 'E', 'F', 3),
    game('favSoon', 'G', 'H', 1), game('live', 'I', 'J', 2), game('later', 'K', 'L', 1)];
  assert.deepEqual(ids(selectHomeGames(games)), ['live', 'soon', 'favSoon', 'later']);
  assert.deepEqual(ids(selectHomeGames(games, new Set(['E', 'H']))), ['live', 'favSoon', 'favFinal', 'soon']);
  assert.deepEqual(selectHomeGames(undefined), []);
});

test('favourites match rosters by String(id), and the roster team wins over the saved one', () => {
  const games = [game('1', 'NEW', 'BBB', 1, { players: { away: [{ personId: 2544 }], home: [] } })];
  const teams = getFavouriteTeams(games, [{ id: '2544', team: 'OLD' }, { id: 7, team: 'CCC' }, { id: 8, team: 'UNK' }, { id: null, team: null }]);
  assert.deepEqual([...teams], ['NEW', 'CCC']);
});

test('game cards label overtime, link to their own game, and hide scores before tip-off', () => {
  const live = getGameCard(game('9', 'AAA', 'BBB', 2, { period: 5, gameClock: '2:10', away: { tricode: 'AAA', score: 101 }, home: { tricode: 'BBB', score: 99 } }), today);
  assert.equal(live.status, 'Live · OT1 2:10');
  assert.equal(live.path, '/games/9');
  assert.equal(live.linkLabel, 'Follow live');
  assert.deepEqual(live.teams.map(team => [team.score, team.isLeading]), [[101, true], [99, false]]);

  const scheduled = getGameCard(game('9', 'AAA', 'BBB', 1), today);
  assert.equal(scheduled.status, '7:00 PM ET');
  assert.equal(scheduled.linkLabel, 'Game details');
  assert.deepEqual(scheduled.teams.map(team => team.score), [null, null]);
  assert.match(getGameCard(game('9', 'AAA', 'BBB', 1, { gameTime: '2026-12-22T00:00:00Z' }), today).status, /^Tomorrow, 7:00 PM ET$/);

  assert.equal(getGameCard(game('9', 'AAA', 'BBB', 3, { statusText: 'Final/OT' }), today).status, 'Final/OT');
  assert.equal(getGameCard(game('9', 'AAA', 'BBB', 3), today).linkLabel, 'Box score');
  const postponed = getGameCard(game('9', 'AAA', 'BBB', 3, { statusText: 'Postponed' }), today);
  assert.deepEqual([postponed.status, postponed.linkLabel, postponed.teams[0].score], ['Postponed', 'Game details', null]);
});

test('the summary says "No games today" only for a slate that loaded empty', () => {
  assert.equal(getTodaySummary(null), '');
  assert.equal(getTodaySummary([]), 'No games today');
  assert.equal(getTodaySummary([game('1', 'A', 'B', 1)]), '1 game today, first tip 7:00 PM ET');
  assert.equal(getTodaySummary([game('1', 'A', 'B', 3), game('2', 'C', 'D', 1)]), '2 games today, next tip 7:00 PM ET');
  assert.equal(getTodaySummary([game('1', 'A', 'B', 2), game('2', 'C', 'D', 1)]), '2 games today, 1 live now');
  assert.equal(getTodaySummary([game('1', 'A', 'B', 3)]), '1 game today, all final');
});

test("a favourite's averages are labelled with the season they are from", () => {
  const games = [game('1', 'AAA', 'BBB', 1, { players: { away: [], home: [{ personId: 5, position: 'C', season_ppg: 20, season_apg: 3.25, season_rpg: 11 }] } })];
  const saved = { id: '5', team: 'OLD', position: 'UNK', stats: { ppg_last: 9 } };
  const playing = getHomeFavourite(saved, games);
  assert.deepEqual([playing.team, playing.position, playing.statsLabel, playing.stats[0].value], ['BBB', 'C', 'Last season', '20.0']);
  assert.equal(playing.game.path, '/games/1');
  assert.match(playing.game.label, /^vs AAA · /);
  const idle = getHomeFavourite({ ...saved, id: 6 }, games);
  assert.deepEqual([idle.game, idle.statsLabel, idle.stats.map(stat => stat.value)], [null, 'Season averages', ['9.0', '—', '—']]);
  const own = getHomeFavourite({ ...saved, season: 2027 }, games);
  assert.deepEqual([own.statsLabel, own.stats[0].value], ['2026-27 season', '9.0'], "his own season beats the roster's last one");
  assert.equal(getHomeFavourite(saved, null).game, undefined, 'unknown until today has loaded');
});

test('a player missing from the rosters is matched by his saved team, and is never given a day off on that alone', () => {
  const games = [game('1', 'AAA', 'BBB', 1, { players: { away: [{ personId: 1 }], home: [{ personId: 2 }] } })];
  const rookie = { id: 99, team: 'BBB', position: 'G' };
  assert.equal(getHomeFavourite(rookie, games).game.path, '/games/1');
  assert.match(getHomeFavourite(rookie, games).game.label, /^vs AAA · /);
  assert.equal(getHomeFavourite({ ...rookie, team: 'UNK' }, games).game, undefined, 'team unknown: say nothing');
  assert.equal(getHomeFavourite({ ...rookie, team: 'CCC' }, games).game, null);
  assert.equal(getHomeFavourite({ ...rookie, team: 'UNK' }, []).game, null, 'nobody plays on an empty slate');
});

test('a live box score carries no season averages, so the card shows his own', () => {
  const games = [game('1', 'AAA', 'BBB', 2, { players: { away: [{ personId: 1, pts: 30 }], home: [] } })];
  const { statsLabel, stats } = getHomeFavourite({ id: 1, team: 'AAA', stats: { ppg_last: 12 } }, games);
  assert.deepEqual([statsLabel, stats[0].value], ['Season averages', '12.0']);
});

test('a schedule with entries the cards cannot read is an error to retry, not a crash', async () => {
  const good = game('1', 'AAA', 'BBB', 1);
  const bad = [null, 'x', {}, { ...good, home: null }, { ...good, players: { away: 'x', home: [] } },
    { ...good, players: { away: [], home: {} } }, { ...good, players: { away: [null], home: [] } }];
  for (const entry of bad) {
    const today = await loadHomeGames(async () => ({ games: [good, entry] }));
    assert.deepEqual([today.status, today.games, today.today], ['error', [], null], JSON.stringify(entry));
    const upcoming = await loadHomeGames(async path => ({ games: path === 'games/today' ? [] : [entry] }));
    assert.deepEqual([upcoming.status, upcoming.games], ['error', []], JSON.stringify(entry));
  }
  for (const players of [undefined, null, {}, { away: null, home: [] }]) {
    assert.equal((await loadHomeGames(async () => ({ games: [{ ...good, players }] }))).status, 'today', 'a missing roster is fine');
  }
});

test("the games lead explains the order when favourites' teams changed it, and only then", () => {
  const games = [game('1', 'AAA', 'BBB', 1), game('2', 'CCC', 'DDD', 1)];
  const lead = (favourites, status = 'today', slate = games) =>
    renderComponent(HomeGames, { games: { status, games: slate }, favourites }).replaceAll('&#x27;', "'");
  const usual = /Scores and tip-off times, live games first\./;
  assert.match(lead([{ id: 1, team: 'DDD' }]), /Live games first, then your favourites' teams\./);
  assert.match(lead([{ id: 1, team: 'DDD' }], 'upcoming'), /No games today\. Here is what comes next, your favourites' teams first\./);
  for (const favourites of [[], [{ id: 1, team: 'ZZZ' }], [{ id: 1, team: 'AAA' }]]) {
    assert.match(lead(favourites), usual);
    assert.match(lead(favourites, 'upcoming'), /Here is what comes next\./);
  }
});
