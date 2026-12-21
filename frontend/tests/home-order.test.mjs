// The order of Home's sections for signed-in users: habits per account, the order chosen on the Profile
// page, and how the two meet on Home.
import assert from 'node:assert/strict';
import test from 'node:test';
import { act, createElement as h } from 'react';
import { clearAuth, getAuthToken, getUser, setAuth, setHomeOrder } from '../src/utils/auth.js';
import {
  ACCOUNT_MODULES, HOME_PREFS_KEY, areHomePrefsSaved, forgetHomeAccount, getAutomaticOrder, getHomeOrder, localDay,
  normalizeHomeOrder, readHomePrefs, recordModuleOpen, resetHomeHistory, setHomePersonalized,
} from '../src/utils/homeModules.js';
import { client, router, storageFor } from './home-client-helpers.mjs';
import { loadFrontendModule } from './render-helpers.mjs';

const load = path => loadFrontendModule(path).default;
const Home = load('src/pages/Home.jsx');
const Profile = load('src/pages/Profile.jsx');

const ann = { id: 1, first_name: 'Ann', last_name: 'A', email: 'ann@example.test' };
const ben = { id: 2, first_name: 'Ben', last_name: 'B', email: 'ben@example.test' };
const today = '2026-12-20';
const days = count => Array.from({ length: count }, (_, i) => `2026-12-${20 - i}`);
const recent = count => Array.from({ length: count }, (_, i) => {
  const now = new Date();
  return localDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() - i));
}).reverse();
const habits = (accounts, guest = {}) => JSON.stringify({
  v: 1, personalized: true, opens: guest,
  accounts: Object.fromEntries(Object.entries(accounts).map(([id, opens]) => [id, { personalized: true, opens }])),
});
const stored = storage => JSON.parse(storage.getItem(HOME_PREFS_KEY));
const CHOSEN = ['leaders', 'nextGame', 'games', 'favourites'];
const favourite = JSON.stringify([{ id: 7, name: 'Saved Player', team: 'TOR' }]);

// ---------- Visit history, per account ----------

test("each account and the signed-out visitor keep their own history", t => {
  const storage = storageFor(t, { [HOME_PREFS_KEY]: JSON.stringify({ v: 1, personalized: true, opens: { leaders: days(4) } }) });
  const read = owner => readHomePrefs({ storage, today, owner }).opens;
  recordModuleOpen('/favourites', { storage, today, owner: '1' });
  recordModuleOpen('/predictions/games', { storage, today, owner: '2' });
  assert.deepEqual(read('1'), { favourites: [today] });
  assert.deepEqual(read('2'), { nextGame: [today] });
  assert.deepEqual(read('3'), {}, 'a new account does not inherit what was there before accounts had their own');
  assert.deepEqual(read('').leaders.length, 4);
  resetHomeHistory({ storage, today, owner: '1' });
  assert.deepEqual([read('1'), read('2')], [{}, { nextGame: [today] }]);
  setHomePersonalized(false, { storage, today, owner: '2' });
  assert.deepEqual(stored(storage).accounts, { 2: { personalized: false, opens: {} } });
  assert.equal(readHomePrefs({ storage, today, owner: '' }).personalized, true);
});

test('the signed-in account is the owner unless told otherwise', t => {
  const storage = storageFor(t);
  setAuth('a', ann);
  recordModuleOpen('/favourites');
  setAuth('b', ben);
  assert.deepEqual(readHomePrefs().opens, {});
  recordModuleOpen('/predictions');
  clearAuth();
  assert.deepEqual(readHomePrefs().opens, {});
  assert.deepEqual(stored(storage).accounts, {
    1: { personalized: true, opens: { favourites: [localDay()] } }, 2: { personalized: true, opens: { leaders: [localDay()] } },
  });
});

test("days expire for accounts that never come back, whoever reads", t => {
  const storage = storageFor(t, { [HOME_PREFS_KEY]: habits({ 1: { leaders: ['2026-12-06', '2026-12-07'] }, 2: { leaders: ['2026-12-01'] } }) });
  readHomePrefs({ storage, today, owner: '' });
  assert.deepEqual(stored(storage).accounts, { 1: { personalized: true, opens: { leaders: ['2026-12-07'] } } });
});

test("an opt-out that could not be saved survives another account's successful save", t => {
  const storage = storageFor(t, { [HOME_PREFS_KEY]: habits({ 1: { leaders: days(5) } }) });
  const { setItem } = storage;
  storage.setItem = () => { throw new Error('full'); };
  setHomePersonalized(false, { storage, today, owner: '1' });
  storage.setItem = setItem;
  recordModuleOpen('/favourites', { storage, today, owner: '2' });
  assert.deepEqual([areHomePrefsSaved('1'), areHomePrefsSaved('2')], [false, true]);
  assert.deepEqual(readHomePrefs({ storage, today, owner: '1' }), { personalized: false, opens: {} });
  forgetHomeAccount('1', { storage, today });
  assert.equal(areHomePrefsSaved('1'), true);
});

test('signed in without a readable record: defaults, and nothing is stored under anyone', t => {
  const before = habits({ 1: { leaders: recent(5) } }, { nextGame: recent(5) });
  const storage = storageFor(t, { authToken: 'x', user: '{', [HOME_PREFS_KEY]: before });
  assert.deepEqual(readHomePrefs(), { personalized: true, opens: {} });
  recordModuleOpen('/favourites');
  assert.equal(storage.getItem(HOME_PREFS_KEY), before);
});

test('corrupt account entries read as the defaults and leave the others alone', t => {
  const good = { personalized: true, opens: { leaders: days(3) } };
  for (const accounts of ['x', 5, null, [], { 1: null }, { 1: 'x' }, { 1: { personalized: 'no', opens: { leaders: days(3) } } }, { 1: { personalized: true, opens: 'x' } }]) {
    const storage = storageFor(t, { [HOME_PREFS_KEY]: JSON.stringify({ v: 1, ...good, accounts }) });
    assert.deepEqual(readHomePrefs({ storage, today, owner: '1' }), { personalized: true, opens: {} }, JSON.stringify(accounts));
    assert.deepEqual(readHomePrefs({ storage, today, owner: '' }).opens.leaders.length, 3);
  }
});

// ---------- The chosen order ----------

test('only a complete order counts as chosen, and only for the person signed in', t => {
  for (const bad of [null, undefined, 'games', {}, [], CHOSEN.slice(1), [...CHOSEN, 'games'], ['games', 'games', 'leaders', 'nextGame'], ['games', 'x', 'leaders', 'nextGame']]) {
    assert.equal(normalizeHomeOrder(bad), null, JSON.stringify(bad));
  }
  storageFor(t, { user: JSON.stringify({ ...ann, home_order: CHOSEN }) });
  assert.equal(getHomeOrder(), null, 'signed out');
  setAuth('a', { ...ann, home_order: CHOSEN });
  assert.deepEqual(getHomeOrder(), CHOSEN);
  setAuth('b', ben);
  assert.equal(getHomeOrder(), null);
});

test('automatic never moves Games, whatever the habits', () => {
  assert.deepEqual(getAutomaticOrder({}), ACCOUNT_MODULES);
  assert.deepEqual(getAutomaticOrder({ leaders: days(14) }), ['games', 'leaders', 'favourites', 'nextGame']);
});

// ---------- Home ----------

async function mount(t, Page, initial) {
  const storage = storageFor(t, initial);
  const ui = client(t);
  // Profile reads the theme from <html>.
  globalThis.document.documentElement.dataset = { theme: 'dark' };
  const show = page => ui.render(h(router.Routes, null, h(router.Route, { path: '/', element: page })));
  await show(h(Page));
  const sections = () => ui.container.all(el => /^home-(games|favourites|next-game|leaders|explore)$/.test(el.attrs.id))
    .map(el => el.attrs.id.slice(5));
  const request = method => ui.requests.filter(item => item.url.endsWith('/profile/home-order') && (item.method ?? 'GET') === method).at(-1);
  const rows = () => ui.container.all(el => el.attrs.class === 'profile-order-name').map(el => el.textContent);
  const moveButton = label => ui.container.all(el => el.attrs['aria-label'] === label)[0];
  const said = () => ui.container.all(el => el.attrs.class?.includes('profile-order-status'))[0].textContent;
  return { ...ui, storage, show, sections, request, rows, moveButton, said };
}
const signedIn = (user, extra) => ({ authToken: 'a', user: JSON.stringify(user), ...extra });

test('a chosen order beats the habits, moves Games too, and keeps Explore after the group', async t => {
  const ui = await mount(t, Home, signedIn({ ...ann, home_order: CHOSEN },
    { nba_favorites: favourite, [HOME_PREFS_KEY]: habits({ 1: { favourites: recent(9) } }) }));
  assert.deepEqual(ui.sections(), ['leaders', 'next-game', 'games', 'favourites', 'explore']);
  assert.match(ui.container.textContent, /Shown in the order you chose/);
  assert.doesNotMatch(ui.container.textContent, /because you open it often/);
  assert.equal(ui.button('Customize'), undefined, 'the automatic switch would do nothing here');
});

test('a section with nothing to show is skipped and the rest keep their chosen places', async t => {
  const ui = await mount(t, Home, signedIn({ ...ann, home_order: ['favourites', 'leaders', 'games', 'nextGame'] }));
  assert.deepEqual(ui.sections(), ['leaders', 'games', 'next-game', 'explore']);
});

for (const home_order of [undefined, null, 'junk', ['leaders']]) {
  test(`with ${JSON.stringify(home_order)} as chosen order, Games leads and this account's habits decide the rest`, async t => {
    const ui = await mount(t, Home, signedIn({ ...ann, home_order }, { [HOME_PREFS_KEY]: habits({ 1: { leaders: recent(3) } }) }));
    assert.deepEqual(ui.sections(), ['games', 'leaders', 'next-game', 'explore']);
  });
}

test('signed-out Home ignores every account: its own habits, and Explore right after Games', async t => {
  const ui = await mount(t, Home, { user: JSON.stringify({ ...ann, home_order: CHOSEN }), [HOME_PREFS_KEY]: habits({ 1: { leaders: recent(9) } }) });
  assert.deepEqual(ui.sections(), ['games', 'explore', 'next-game', 'leaders']);
  assert.equal(ui.container.all(el => el.attrs.href === '/profile').length, 0);
});

test("switching accounts on an open Home drops the first one's order and habits", async t => {
  const ui = await mount(t, Home, signedIn({ ...ann, home_order: CHOSEN }, { [HOME_PREFS_KEY]: habits({ 1: { leaders: recent(9) } }) }));
  assert.deepEqual(ui.sections(), ['leaders', 'next-game', 'games', 'explore']);
  await act(async () => { setAuth('b', ben); });
  assert.deepEqual(ui.sections(), ['games', 'next-game', 'leaders', 'explore']);
  await act(async () => { clearAuth(); });
  assert.deepEqual(ui.sections(), ['games', 'explore', 'next-game', 'leaders']);
});

test('an order saved elsewhere never moves a page being read, only the next visit', async t => {
  const ui = await mount(t, Home, signedIn(ann));
  const before = ui.sections();
  await act(async () => { setHomeOrder(CHOSEN); });
  assert.deepEqual(ui.sections(), before);
  await ui.show(null);
  await ui.show(h(Home));
  assert.deepEqual(ui.sections(), ['leaders', 'next-game', 'games', 'explore']);
});

// ---------- Profile ----------

const NAMES = { games: 'Games', favourites: 'Your favourites', nextGame: 'Next-game projections', leaders: 'Season leaders' };
const names = ids => ids.map(id => NAMES[id]);

test('moving keeps focus on the pressed button, is announced, and stops at the ends', async t => {
  const ui = await mount(t, Profile, signedIn(ann));
  assert.deepEqual(ui.rows(), [], 'nothing to edit until the saved order is known');
  await ui.request('GET').reply({ order: null });
  assert.deepEqual(ui.rows(), names(ACCOUNT_MODULES));
  const down = ui.moveButton('Move Games down');
  // The stand-in DOM passes no currentTarget.
  const press = button => ui.dispatch(button, 'click', { currentTarget: button });
  await press(down);
  assert.deepEqual(ui.rows(), names(['favourites', 'games', 'nextGame', 'leaders']));
  assert.ok(globalThis.document.activeElement === ui.moveButton('Move Games down'));
  assert.match(ui.said(), /Games is now 2 of 4\. Not saved yet/);
  await press(down);
  await press(down);
  assert.equal(down.attrs['aria-disabled'], 'true');
  assert.equal(down.attrs.disabled, undefined, 'a disabled button would lose focus');
  await press(down);
  assert.deepEqual(ui.rows(), names(['favourites', 'nextGame', 'leaders', 'games']));
  await press(ui.moveButton('Move Your favourites up'));
  assert.deepEqual(ui.rows(), names(['favourites', 'nextGame', 'leaders', 'games']));
  assert.equal(ui.request('PUT'), undefined, 'nothing is sent before Save');
});

test('saving sends the order and Home uses it; reset hands back to the habits, which were kept', async t => {
  const ui = await mount(t, Profile, signedIn(ann, { [HOME_PREFS_KEY]: habits({ 1: { leaders: recent(5) } }) }));
  await ui.request('GET').reply({ order: null });
  assert.deepEqual(ui.rows(), names(['games', 'leaders', 'favourites', 'nextGame']), 'starts from what Home shows now');
  await ui.click(ui.moveButton('Move Games down'));
  await ui.click(ui.button('Save order'));
  const chosen = ['leaders', 'games', 'favourites', 'nextGame'];
  assert.deepEqual(JSON.parse(ui.request('PUT').body), { order: chosen });
  assert.equal(getHomeOrder(), null, 'not before the server has it');
  await ui.request('PUT').reply({ success: true, order: chosen });
  assert.deepEqual(getHomeOrder(), chosen);
  assert.match(ui.said(), /Saved/);

  await ui.click(ui.button('Reset to automatic'));
  assert.deepEqual(JSON.parse(ui.request('PUT').body), { order: null });
  await ui.request('PUT').reply({ success: true, order: null });
  assert.equal(getHomeOrder(), null);
  assert.deepEqual(ui.rows(), names(['games', 'leaders', 'favourites', 'nextGame']));
  assert.match(ui.said(), /automatically again/);
});

test('reset with nothing saved only undoes the moves made here', async t => {
  const ui = await mount(t, Profile, signedIn(ann));
  await ui.request('GET').reply({ order: null });
  await ui.click(ui.moveButton('Move Games down'));
  await ui.click(ui.button('Reset to automatic'));
  assert.deepEqual(ui.rows(), names(ACCOUNT_MODULES));
  assert.equal(ui.request('PUT'), undefined);
});

test('opening the profile picks up an order saved, or reset, on another device', async t => {
  const ui = await mount(t, Profile, signedIn(ann));
  await ui.request('GET').reply({ order: CHOSEN });
  assert.deepEqual(ui.rows(), names(CHOSEN));
  assert.deepEqual(getHomeOrder(), CHOSEN);
  await ui.show(null);
  await ui.show(h(Profile));
  await ui.request('GET').reply({ order: null });
  assert.equal(getHomeOrder(), null);
});

test('a failed load or save leaves the known order in place and says so', async t => {
  const ui = await mount(t, Profile, signedIn({ ...ann, home_order: CHOSEN }));
  await ui.request('GET').reply({}, 500);
  assert.match(ui.said(), /Could not load/);
  assert.equal(ui.button('Save order'), undefined);
  assert.deepEqual(getHomeOrder(), CHOSEN);

  await ui.show(null);
  await ui.show(h(Profile));
  await ui.request('GET').reply({ order: CHOSEN });
  await ui.click(ui.moveButton('Move Games up'));
  await ui.click(ui.button('Save order'));
  await ui.request('PUT').reply({ success: false, message: 'Could not save your home page order' }, 500);
  assert.match(ui.said(), /Could not save/);
  assert.deepEqual(getHomeOrder(), CHOSEN);
  assert.deepEqual(ui.rows(), names(['leaders', 'games', 'nextGame', 'favourites']), 'the edit is still there to retry');
});

test('a save that finishes after someone else signed in is not written onto their record', async t => {
  const ui = await mount(t, Profile, signedIn(ann));
  await ui.request('GET').reply({ order: CHOSEN });
  await ui.click(ui.button('Save order'));
  const late = ui.request('PUT');
  await act(async () => { setAuth('b', ben); });
  await late.reply({ success: true, order: CHOSEN });
  assert.deepEqual(getUser(), ben);
  await ui.request('GET').reply({ order: null });
  assert.deepEqual(ui.rows(), names(ACCOUNT_MODULES));
});

test('an order this browser cannot store is reported, and the session stays', async t => {
  const ui = await mount(t, Profile, signedIn(ann));
  await ui.request('GET').reply({ order: null });
  ui.storage.setItem = () => { throw new Error('full'); };
  await ui.click(ui.button('Save order'));
  await ui.request('PUT').reply({ success: true, order: ACCOUNT_MODULES });
  assert.match(ui.said(), /this browser couldn't store it/);
  assert.equal(getAuthToken(), 'a');
});

test("deleting an account removes its history from this browser and nobody else's", async t => {
  const ui = await mount(t, Profile, signedIn(ann, { [HOME_PREFS_KEY]: habits({ 1: { leaders: recent(2) }, 2: { leaders: recent(2) } }, { leaders: recent(1) }) }));
  await ui.click(ui.button('Delete account'));
  await ui.type(ui.byId('profile-delete-password'), 'x');
  await ui.dispatch(ui.container.all(el => el.tagName === 'FORM')[0], 'submit');
  await ui.requests.find(item => item.method === 'DELETE').reply({ success: true });
  assert.equal(getAuthToken(), null);
  const left = stored(ui.storage);
  assert.deepEqual([Object.keys(left.accounts), left.opens], [['2'], { leaders: recent(1) }]);
});
