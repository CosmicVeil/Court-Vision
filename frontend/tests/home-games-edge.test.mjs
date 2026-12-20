import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getFavouriteTeams, getGameCard, getHomeFavourite, getTodaySummary, loadHomeGames, selectHomeGames,
} from '../src/utils/homeGames.js';
import { loadFrontendModule, renderComponent } from './render-helpers.mjs';
import { storageFor } from './home-client-helpers.mjs';
import { addFavorite, getFavorites } from '../src/utils/favorites.js';

const { default: HomeFavourites } = loadFrontendModule('src/components/HomeFavourites.jsx');
const { default: HomeGames } = loadFrontendModule('src/components/HomeGames.jsx');
const game = (gameId, status, extra = {}) => ({
  gameId, status, away: { tricode: 'BOS', score: 0 }, home: { tricode: 'TOR', score: 0 }, ...extra,
});
const favourite = { id: '7', name: 'Saved Player', team: 'OLD', position: 'UNK' };
const renderFavourites = (today, favourites = [favourite]) => renderComponent(HomeFavourites, { favourites, today });

test('rendered cards preserve real zeros, handle multiple overtimes and link to the encoded game', () => {
  const games = [
    game('full', 3, { statusText: 'Final/2OT' }),
    game('early', '1', { arena: 'Test Centre', gameTime: '2026-12-21T00:30:00Z' }),
    game('ot/2', '2', { period: '6', gameClock: '0:12' }),
    game('off', 3, { statusText: 'Postponed' }),
  ];
  const html = renderComponent(HomeGames, { games: { games, status: 'today' }, favourites: [] });
  const cards = html.match(/<article\b.*?<\/article>/gs);
  assert.equal(cards.length, 4);
  assert.match(cards[0], /Live · OT2 0:12.*href="\/games\/ot%2F2".*Follow live/s);
  assert.equal(cards[0].match(/hm-game-score"[^>]*>0</g)?.length, 2);
  assert.doesNotMatch(cards[0], /is-leading/);
  assert.match(cards[1], /7:30 PM ET.*Test Centre.*Game details/s);
  assert.doesNotMatch(cards[1], /hm-game-score| VS /);
  assert.match(cards[2], /Final\/2OT.*Box score/s);
  assert.match(cards[3], /Postponed.*Game details/s);
  assert.doesNotMatch(cards[3], /is-live|hm-game-score|is-leading/);
});

test('a missing score is unknown and cannot establish who leads', () => {
  const card = getGameCard(game('partial', 2, { away: { tricode: 'BOS', score: null }, home: { tricode: 'TOR', score: 2 } }));
  assert.deepEqual(card.teams.map(team => [team.score, team.isLeading]), [[null, false], [2, false]]);
});

test('a suspended game cannot take the last live slot ahead of a game in progress', () => {
  const games = [game('off', 2, { statusText: 'Suspended' }), ...[1, 2, 3, 4].map(id => game(id, 2))];
  assert.deepEqual(selectHomeGames(games).map(item => item.gameId), [1, 2, 3, 4]);
});

test('one final and one postponed game are not all final', () => {
  const summary = getTodaySummary([game('a', 3), game('b', 3, { statusText: 'Postponed' })]);
  assert.doesNotMatch(summary, /all final/);
});

test('scheduled cards use Eastern dates across the year boundary and fall back to TBD', () => {
  const tip = game('later', 1, { gameTime: '2027-01-01T05:30:00Z' });
  assert.equal(getGameCard(tip, '2026-12-31').status, 'Tomorrow, 12:30 AM ET');
  assert.equal(getGameCard({ ...tip, gameTime: 'invalid' }).status, 'TBD');
  assert.equal(getTodaySummary([game('late', 1, { gameTime: '2027-01-01T06:00:00Z' }), tip]),
    '2 games today, first tip 12:30 AM ET');
});

test('an unusable today payload is a failed request, not a successful empty schedule', async () => {
  const result = await loadHomeGames(async path => path === 'games/today' ? {} : { games: [] });
  assert.deepEqual([result.status, result.today], ['error', null]);
});

test('roster IDs match in both directions and duplicates yield just one current team', () => {
  for (const [id, personId] of [[7, '7'], ['7', 7]]) {
    const games = [game('now', '2', { period: 5, players: { away: [{ personId, season_ppg: 0, position: 'G' }] } })];
    const saved = { ...favourite, id };
    assert.deepEqual([...getFavouriteTeams(games, [saved, favourite])], ['BOS']);
    assert.equal(getHomeFavourite(saved, games).stats[0].value, '0.0');
    const html = renderFavourites(games, [saved]);
    assert.match(html, /href="\/players\/7"/);
    assert.match(html, /href="\/games\/now".*at TOR · Live · OT1/s);
    assert.match(html, /Last season/);
    assert.doesNotMatch(html, /OLD|No game today/);
  }
});

test('favourites distinguish a pending or failed slate from a loaded day off', () => {
  assert.doesNotMatch(renderFavourites(null), /No game today/);
  assert.match(renderFavourites([]), /No game today/);
  assert.match(renderFavourites([]), /Averages when you saved this player/);
});

test('duplicate saved IDs do not crowd a fourth distinct favourite out of Home', () => {
  const players = [7, '7', 8, 9, 10].map(id => ({ ...favourite, id, name: 'Player ' + id }));
  const html = renderFavourites([], players);
  assert.deepEqual([...html.matchAll(/href="\/players\/(\d+)"/g)].map(m => m[1]), ['7', '8', '9', '10']);
});

test('saving an existing favourite with a numeric ID cannot create a duplicate for Home', t => {
  storageFor(t, { nba_favorites: JSON.stringify([favourite]) });
  addFavorite({ ...favourite, id: 7 });
  assert.deepEqual(getFavorites().map(player => String(player.id)), ['7']);
});

test('an arena that is not text is left out instead of crashing the card', () => {
  assert.equal(getGameCard(game('odd', 1, { arena: { name: 'Arena' } })).arena, '');
});
