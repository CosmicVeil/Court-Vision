// The account's favourites as a whole: the API calls, undoing a refused change, switching accounts
// and moving the old browser list. Every answer here is made up; nothing reaches a server.
import assert from 'node:assert/strict';
import test from 'node:test';
import { act, createElement as h } from 'react';
import { clearAuth, getAuthToken, setAuth } from '../src/utils/auth.js';
import { getBrowserFavorites, toPlayerId } from '../src/utils/favorites.js';
import { client, replySaved, storageFor } from './home-client-helpers.mjs';
import { loadFrontendModule } from './render-helpers.mjs';

const alice = { id: 1, first_name: 'Alice' };
const bob = { id: 2, first_name: 'Bob' };
const lebron = { id: 2544, name: 'LeBron James', team: 'LAL', position: 'F' };
const row = (player_id, player_name = `Player ${player_id}`) => ({ id: 900 + player_id, player_id, player_name, team: 'LAL', position: 'F' });
const OLD = 'nba_favorites';
const DECLINED = 'nba_favorites_declined';

// The hook with the store it is bundled with, plus the floating notice. Fresh for every test: the
// store keeps the current session in module state.
let store;
const loadPage = () => loadFrontendModule('src/hooks/useFavorites.js', ['store', 'FavouritesNotice'], {}, `
import * as store from '../utils/favoritesStore';
import FavouritesNotice from '../components/FavouritesNotice';
`);

async function open(t, { user = alice, browser, declined } = {}) {
  const storage = storageFor(t, {
    ...(browser && { [OLD]: JSON.stringify(browser) }), ...(declined && { [DECLINED]: JSON.stringify(declined) }),
  });
  t.mock.method(console, 'error', () => {});
  if (user) setAuth(`${user.first_name}-token`, user);
  const ui = client(t);
  const page = loadPage();
  const { default: useFavorites, FavouritesNotice } = page;
  store = page.store;
  let view;
  const renders = [];
  const Page = () => { view = useFavorites(); renders.push([getAuthToken(), view.favorites.map(player => player.name)]); return null; };
  await ui.render(h('div', null, h(Page), h(FavouritesNotice)));
  return {
    ...ui, storage, renders,
    view: () => view,
    ids: () => view.favorites.map(player => player.id),
    text: () => ui.container.textContent,
    toggle: player => act(async () => { store.toggleFavorite(player); }),
    signIn: person => act(async () => { setAuth(`${person.first_name}-token`, person); }),
    sent: method => ui.requests.filter(request => request.method === method),
  };
}

test('loads the account list with its own token, by player id rather than row id', async t => {
  const ui = await open(t);
  assert.equal(ui.requests.length, 1);
  assert.equal(ui.requests[0].headers.Authorization, 'Bearer Alice-token');
  assert.equal(ui.view().status, 'loading');
  await replySaved(ui, [{ ...row(2544), stats: { ppg_last: 25.1 }, season: 2027 }]);
  assert.deepEqual([ui.view().status, ui.ids()], ['ready', [2544]]);
  assert.deepEqual([ui.view().favorites[0].stats.ppg_last, ui.view().favorites[0].season], [25.1, 2027]);
});

test('signed out: nothing is requested and nothing is asked', async t => {
  const ui = await open(t, { user: null, browser: [lebron] });
  assert.deepEqual([ui.view().status, ui.requests.length, ui.text()], ['signed-out', 0, '']);
});

for (const [label, answer] of [['a server error', ui => replySaved(ui, [], 503)], ['an unexpected body', ui => ui.requests[0].reply({})],
  ['no connection', ui => ui.requests[0].fail(new Error('offline'))]]) {
  test(`a failed load (${label}) is an error to retry, not an empty list, and keeps the session`, async t => {
    const ui = await open(t);
    await answer(ui);
    assert.equal(ui.view().status, 'error');
    assert.equal(getAuthToken(), 'Alice-token');
    await act(async () => { store.loadFavorites(); });
    assert.equal(ui.view().status, 'loading');
    await ui.requests[1].reply({ saved_players: [row(1)] });
    assert.deepEqual([ui.view().status, ui.ids()], ['ready', [1]]);
  });
}

test('a failed refresh keeps the list that is already on screen', async t => {
  const ui = await open(t);
  await replySaved(ui, [row(1)]);
  await act(async () => { store.loadFavorites(); });
  await ui.requests[1].reply({}, 503);
  assert.deepEqual([ui.view().status, ui.ids()], ['ready', [1]]);
});

test('starring and unstarring show at once and reach the server', async t => {
  const ui = await open(t);
  await replySaved(ui, [row(1)]);
  await ui.toggle(lebron);
  assert.deepEqual(ui.ids(), [2544, 1], 'shown before any answer');
  const post = ui.sent('POST')[0];
  assert.deepEqual([post.url, JSON.parse(post.body)], ['/api/players/saved', { player_id: 2544, player_name: 'LeBron James', team: 'LAL', position: 'F' }]);
  await post.reply({ success: true });
  await ui.toggle(lebron);
  assert.deepEqual(ui.ids(), [1]);
  assert.equal(ui.sent('DELETE')[0].url, '/api/players/saved/2544');
  await ui.sent('DELETE')[0].reply({ success: true });
  assert.deepEqual([ui.ids(), ui.text()], [[1], '']);
});

test('text and number ids are the same player, with no duplicates', async t => {
  const ui = await open(t);
  await replySaved(ui, [row('2544')]);
  assert.ok(ui.view().ids.has(2544));
  await ui.toggle({ ...lebron, id: '2544' });
  assert.equal(ui.sent('DELETE')[0].url, '/api/players/saved/2544');
  assert.deepEqual(ui.ids(), []);
  assert.deepEqual([2544, '2544', '', null, undefined, 'x', 1.5, 0, -1, '1e3', 10 ** 12].map(toPlayerId),
    [2544, 2544, null, null, null, null, null, null, null, null, null]);
});

for (const [label, saved, word] of [['save', [], 'save'], ['removal', [row(2544, 'LeBron James')], 'remove']]) {
  test(`a refused ${label} is undone and explained`, async t => {
    const ui = await open(t);
    await replySaved(ui, saved);
    const before = ui.ids();
    await ui.toggle(lebron);
    assert.notDeepEqual(ui.ids(), before);
    await ui.sent(word === 'save' ? 'POST' : 'DELETE')[0].reply({}, 500);
    assert.deepEqual(ui.ids(), before);
    assert.match(ui.text(), new RegExp(`Couldn't ${word} LeBron James`));
    assert.equal(ui.requests.at(-1).method, undefined, 'and the real list is fetched, in case only the answer was lost');
    await ui.click(ui.button('Dismiss'));
    assert.equal(ui.text(), '');
  });
}

test('fast clicks go out one at a time and end on the last one', async t => {
  const ui = await open(t);
  await replySaved(ui, []);
  await ui.toggle(lebron);
  await ui.toggle(lebron);
  assert.deepEqual([ui.ids(), ui.sent('DELETE').length], [[], 0], 'the removal waits for the save');
  await ui.sent('POST')[0].reply({ success: true });
  assert.equal(ui.sent('DELETE').length, 1);
  await ui.sent('DELETE')[0].reply({ success: true });
  assert.deepEqual([ui.ids(), ui.requests.length], [[], 3]);
});

test('star, unstar, star needs one request', async t => {
  const ui = await open(t);
  await replySaved(ui, []);
  for (let click = 0; click < 3; click += 1) await ui.toggle(lebron);
  await ui.sent('POST')[0].reply({ success: true });
  assert.deepEqual([ui.ids(), ui.requests.length], [[2544], 2]);
});

test('a list requested before a save was confirmed cannot drop the player', async t => {
  const ui = await open(t);
  await ui.toggle(lebron);
  await ui.sent('POST')[0].reply({ success: true });
  await ui.requests[0].reply({ saved_players: [row(1)] }); // read before the save
  assert.deepEqual(ui.ids(), [2544], 'asked again instead');
  await ui.requests.at(-1).reply({ saved_players: [row(2544), row(1)] });
  assert.deepEqual([ui.view().status, ui.ids()], ['ready', [2544, 1]]);
});

test('a player without an NBA.com id is explained, not sent', async t => {
  const ui = await open(t);
  await replySaved(ui, []);
  await ui.toggle({ name: 'New Rookie' });
  assert.match(ui.text(), /New Rookie can't be saved yet/);
  assert.equal(ui.requests.length, 1);
});

test('a rejected token ends the session, undoes the star and says why', async t => {
  const ui = await open(t);
  await replySaved(ui, [row(1)]);
  await ui.toggle(lebron);
  await ui.sent('POST')[0].reply({}, 401);
  assert.equal(getAuthToken(), null);
  assert.deepEqual(ui.ids(), []);
  assert.match(ui.text(), /session has ended/);
});

test('logging out and switching accounts clear the list at once, in the very first render', async t => {
  const ui = await open(t);
  await replySaved(ui, [row(1, 'Private Player')]);
  await act(async () => { clearAuth(); });
  assert.deepEqual([ui.view().status, ui.ids()], ['signed-out', []]);
  await ui.signIn(bob);
  assert.deepEqual([ui.view().status, ui.ids()], ['loading', []]);
  await replySaved(ui, [row(5)]);
  await ui.signIn(alice);
  assert.deepEqual(ui.ids(), []);
  for (const [token, names] of ui.renders) {
    if (token !== 'Alice-token') assert.ok(!names.includes('Private Player'), String(token));
  }
});

test("late answers from the old session change nothing in the new one, and don't end it", async t => {
  const ui = await open(t);
  await ui.toggle(lebron);
  const [load, post] = ui.requests;
  await ui.toggle(lebron); // a removal now waiting behind the save
  await ui.signIn(bob);
  await load.reply({}, 401);
  await post.reply({}, 500);
  assert.deepEqual([getAuthToken(), ui.ids(), ui.text()], ['Bob-token', [], '']);
  assert.equal(ui.sent('DELETE').length, 0, "Alice's waiting removal is never sent as Bob");
  await replySaved(ui, [row(5)]);
  assert.deepEqual(ui.ids(), [5]);
});

const browser = [{ id: '1', name: 'First Saved' }, { id: 1, name: 'First Saved' }, { id: 2, name: 'Second Saved' }, { name: 'No Id' }];

test('the old browser list is counted but never shown or sent before a yes', async t => {
  const ui = await open(t, { browser });
  await replySaved(ui, []);
  assert.match(ui.text(), /2 saved players from before favourites moved to accounts/);
  assert.doesNotMatch(ui.text(), /First Saved|Second Saved/);
  assert.deepEqual([ui.ids(), ui.sent('POST').length], [[], 0]);
});

test('a yes moves every player, then clears the browser and reports it', async t => {
  const ui = await open(t, { browser, declined: ['2'] });
  await replySaved(ui, []);
  await ui.click(ui.button('Add to my account'));
  assert.ok(ui.storage.getItem(OLD), 'nothing is removed before the server confirms');
  await ui.sent('POST')[0].reply({ success: true });
  assert.deepEqual(getBrowserFavorites().map(player => player.id), [2]);
  await ui.sent('POST')[1].reply({ success: true });
  assert.deepEqual([ui.storage.getItem(OLD), ui.storage.getItem(DECLINED)], [null, null]);
  assert.deepEqual(ui.ids(), [2, 1]);
  assert.match(ui.text(), /2 saved players added to your account/);
  assert.equal(ui.button('Add to my account'), undefined);
});

test('a move that fails part-way keeps what is left, and can be tried again', async t => {
  const ui = await open(t, { browser });
  await replySaved(ui, []);
  await ui.click(ui.button('Add to my account'));
  await ui.sent('POST')[0].reply({ success: true });
  await ui.sent('POST')[1].reply({}, 500);
  assert.deepEqual(getBrowserFavorites().map(player => player.id), [2]);
  assert.match(ui.text(), /Added 1 of 2 players.*1 saved player from before/);
  await ui.click(ui.button('Add to my account'));
  await ui.sent('POST')[2].reply({ success: true });
  assert.equal(ui.storage.getItem(OLD), null);
});

test('switching accounts stops a move: the rest is never sent as the next person', async t => {
  const ui = await open(t, { browser });
  await ui.click(ui.button('Add to my account'));
  await ui.signIn(bob);
  await ui.sent('POST')[0].reply({ success: true });
  assert.equal(ui.sent('POST').length, 1);
  assert.deepEqual(getBrowserFavorites().map(player => player.id), [2]);
  assert.deepEqual(ui.ids(), []);
});

test('No is remembered for that account only, and keeps the list for its owner', async t => {
  const ui = await open(t, { browser });
  await ui.click(ui.button('No'));
  assert.equal(ui.button('No'), undefined);
  assert.ok(ui.storage.getItem(OLD));
  await ui.signIn(bob);
  assert.match(ui.text(), /2 saved players/);
  await ui.signIn(alice);
  assert.doesNotMatch(ui.text(), /saved player/);
});

test('broken or blocked browser storage asks nothing and breaks nothing', async t => {
  const ui = await open(t);
  ui.storage.setItem(OLD, '{');
  assert.deepEqual(getBrowserFavorites(), []);
  ui.storage.setItem(OLD, '{"a":1}');
  assert.deepEqual(getBrowserFavorites(), []);
  ui.storage.getItem = () => { throw new Error('blocked'); };
  assert.deepEqual(getBrowserFavorites(), []);
});
