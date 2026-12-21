// The order of Home's sections across accounts: visit history per account (and for signed-out visits) in
// this browser, and an order dragged into place, kept on the account when signed in and on the device
// when signed out.
import assert from 'node:assert/strict';
import test from 'node:test';
import { act, createElement as h } from 'react';
import { clearAuth, getAuthToken, getUser, setAuth } from '../src/utils/auth.js';
import {
  HOME_PREFS_KEY, RANKED_MODULES, areHomePrefsSaved, forgetHomeAccount, getAccountOrder, localDay, normalizeHomeOrder,
  readHomePrefs, recordModuleOpen, resetHomeHistory, setHomeOrder, setHomePersonalized,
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
  v: 2, personalized: true, opens: guest,
  accounts: Object.fromEntries(Object.entries(accounts).map(([id, opens]) => [id, { personalized: true, opens }])),
});
const stored = storage => JSON.parse(storage.getItem(HOME_PREFS_KEY));
const CHOSEN = ['leaders', 'nextGame', 'games', 'favourites', 'reportCard'];
const signedIn = (user, extra) => ({ authToken: 'a', user: JSON.stringify(user), ...extra });

// ---------- Visit history, per account ----------

test('each account and the signed-out visitor keep their own history', t => {
  const storage = storageFor(t, { [HOME_PREFS_KEY]: JSON.stringify({ v: 2, personalized: true, opens: { leaders: days(4) } }) });
  const read = owner => readHomePrefs({ storage, today, owner }).opens;
  recordModuleOpen('/favourites', { storage, today, owner: '1' });
  recordModuleOpen('/predictions/games', { storage, today, owner: '2' });
  assert.deepEqual(read('1'), { favourites: [today] });
  assert.deepEqual(read('2'), { nextGame: [today] });
  assert.deepEqual(read('3'), {}, 'a new account does not inherit what was there before accounts had their own');
  assert.equal(read('').leaders.length, 4);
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

test('version 1 data stays the signed-out history and is rewritten as version 2', t => {
  const storage = storageFor(t, { [HOME_PREFS_KEY]: JSON.stringify({ v: 1, personalized: true, opens: { leaders: days(3) } }) });
  assert.equal(readHomePrefs({ storage, today, owner: '' }).opens.leaders.length, 3);
  assert.deepEqual(readHomePrefs({ storage, today, owner: '1' }), { personalized: true, opens: {} });
  assert.equal(stored(storage).v, 2);
});

test('days expire for accounts that never come back, whoever reads', t => {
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
    const storage = storageFor(t, { [HOME_PREFS_KEY]: JSON.stringify({ v: 2, ...good, accounts }) });
    assert.deepEqual(readHomePrefs({ storage, today, owner: '1' }), { personalized: true, opens: {} }, JSON.stringify(accounts));
    assert.equal(readHomePrefs({ storage, today, owner: '' }).opens.leaders.length, 3);
  }
});

test('an account never keeps an order in this browser, only its switch and days', t => {
  const storage = storageFor(t, { [HOME_PREFS_KEY]: JSON.stringify({ v: 2, personalized: true, opens: {},
    accounts: { 1: { personalized: false, opens: {}, order: CHOSEN } } }) });
  assert.deepEqual(readHomePrefs({ storage, today, owner: '1' }), { personalized: false, opens: {} });
});

// ---------- The order on the account ----------

test('only a complete order counts as the account’s, and only for the person signed in', t => {
  for (const bad of [null, undefined, 'games', {}, [], CHOSEN.slice(1), [...CHOSEN, 'games'], [...CHOSEN.slice(1), 'games'], [...CHOSEN.slice(1), 'x']]) {
    assert.equal(normalizeHomeOrder(bad), null, JSON.stringify(bad));
  }
  assert.deepEqual(normalizeHomeOrder(RANKED_MODULES), RANKED_MODULES);
  storageFor(t, { user: JSON.stringify({ ...ann, home_order: CHOSEN }) });
  assert.equal(getAccountOrder(), null, 'signed out');
  setAuth('a', { ...ann, home_order: CHOSEN });
  assert.deepEqual(getAccountOrder(), CHOSEN);
  setAuth('b', ben);
  assert.equal(getAccountOrder(), null);
});

test("the account's order wins over its visits, which keep being counted underneath", t => {
  const storage = storageFor(t, signedIn({ ...ann, home_order: CHOSEN }, { [HOME_PREFS_KEY]: habits({ 1: { leaders: recent(2) } }) }));
  assert.deepEqual(readHomePrefs(), { personalized: false, opens: {}, order: CHOSEN });
  recordModuleOpen('/favourites');
  assert.deepEqual(Object.keys(stored(storage).accounts[1].opens).sort(), ['favourites', 'leaders']);
  assert.deepEqual(readHomePrefs({ owner: '2' }), { personalized: true, opens: {} }, "another account's order is never used");
});

test('a signed-in order goes on the stored user, a signed-out one in this browser', t => {
  const storage = storageFor(t, signedIn(ann));
  setHomeOrder(CHOSEN);
  assert.deepEqual(getUser().home_order, CHOSEN);
  assert.equal(storage.getItem(HOME_PREFS_KEY), null, 'nothing of the order is kept in this browser');
  clearAuth();
  setHomeOrder(CHOSEN);
  assert.deepEqual(stored(storage), { v: 2, personalized: false, opens: {}, order: CHOSEN });
});

for (const [name, run] of [['switching back on', () => setHomePersonalized(true)], ['Reset', () => resetHomeHistory()]]) {
  test(`${name} drops the account's order and hands back to its visits`, t => {
    storageFor(t, signedIn({ ...ann, home_order: CHOSEN }, { [HOME_PREFS_KEY]: habits({ 1: { leaders: recent(4) } }) }));
    run();
    assert.equal(getUser().home_order, null);
    assert.equal(readHomePrefs().order, undefined);
  });
}

// ---------- Home ----------

// Customize's draggable tiles; each reads "<position><title>".
const tile = (ui, title) => ui.container.all(el => el.attrs['aria-roledescription'] === 'draggable section')
  .find(el => el.textContent.replace(/^\d+/, '') === title);
const press = (ui, target, key) => ui.dispatch(target, 'keydown', { key, repeat: false, preventDefault() {} });
const orderRequests = ui => ui.requests.filter(item => item.url.endsWith('/profile/home-order'));

async function mountHome(t, initial) {
  const storage = storageFor(t, initial);
  const ui = client(t);
  await ui.render(h(router.Routes, null, h(router.Route, { path: '/', element: h(Home) })));
  const sections = () => ui.container.all(el => /^home-(games|favourites|next-game|leaders|report-card)$/.test(el.attrs.id))
    .map(el => el.attrs.id.slice(5));
  // Moves a section one place later with the keyboard: pick up, slide, drop.
  const moveLater = async title => {
    await ui.click(ui.button('Customize'));
    const held = tile(ui, title);
    held.focus();
    for (const key of ['Enter', 'ArrowRight', 'Enter']) await press(ui, held, key);
  };
  return { ...ui, storage, sections, moveLater };
}

test('signed in, the account’s order shapes Home and says so', async t => {
  const ui = await mountHome(t, signedIn({ ...ann, home_order: CHOSEN }, { [HOME_PREFS_KEY]: habits({ 1: { games: recent(9) } }) }));
  // Signed in, favourites hold their place while the account's list loads.
  assert.deepEqual(ui.sections(), ['leaders', 'next-game', 'games', 'favourites']);
  assert.match(ui.container.textContent, /Shown in your order/);
  assert.match(ui.container.textContent, /saves your order to your account/);
});

test('a section dragged into place while signed in is saved to the account', async t => {
  const ui = await mountHome(t, signedIn(ann));
  await ui.moveLater('Games');
  assert.deepEqual(ui.sections(), ['favourites', 'games', 'next-game', 'leaders']);
  const [put] = orderRequests(ui);
  assert.equal(put.method, 'PUT');
  const order = JSON.parse(put.body).order;
  assert.deepEqual(order, ['favourites', 'games', 'nextGame', 'leaders', 'reportCard']);
  assert.deepEqual(getUser().home_order, order);
  await put.reply({ success: true, order });
  assert.deepEqual(getUser().home_order, order);
  assert.equal(ui.storage.getItem(HOME_PREFS_KEY), null);
});

test('an order the server refuses goes back as it was, and says so', async t => {
  const ui = await mountHome(t, signedIn(ann));
  await ui.moveLater('Games');
  await orderRequests(ui)[0].reply({ success: false }, 500);
  assert.equal(getUser().home_order, null);
  assert.deepEqual(ui.sections(), ['games', 'favourites', 'next-game', 'leaders']);
  assert.match(ui.container.textContent, /couldn't be saved to your account, so it's back as it was/);
});

test('only the newest save may roll back, and a refused session is ended', async t => {
  const ui = await mountHome(t, signedIn(ann));
  await ui.moveLater('Games');
  const held = tile(ui, 'Games');
  for (const key of ['Enter', 'ArrowRight', 'Enter']) await press(ui, held, key);
  const [first, second] = orderRequests(ui);
  await first.reply({ success: false }, 500);
  assert.deepEqual(ui.sections(), ['favourites', 'next-game', 'games', 'leaders'], 'an older failure does not undo a newer move');
  await second.reply({}, 401);
  assert.equal(getAuthToken(), null);
});

test("switching personal order back on clears the account's order on the server", async t => {
  const ui = await mountHome(t, signedIn({ ...ann, home_order: CHOSEN }, { [HOME_PREFS_KEY]: habits({ 1: { leaders: recent(4) } }) }));
  await ui.click(ui.button('Customize'));
  await ui.click(ui.role('switch')[0]);
  const [put] = orderRequests(ui);
  assert.deepEqual(JSON.parse(put.body), { order: null });
  assert.equal(getUser().home_order, null);
  assert.deepEqual(ui.sections(), ['leaders', 'games', 'favourites', 'next-game'], "back to this account's visits");
  await put.reply({ success: false }, 500);
  assert.deepEqual(getUser().home_order, CHOSEN, 'a refused reset brings the order back');
  assert.deepEqual(ui.sections(), ['leaders', 'next-game', 'games', 'favourites']);
});

test('signed out, a dragged order stays in this browser and nothing is sent', async t => {
  const ui = await mountHome(t, { user: JSON.stringify({ ...ann, home_order: CHOSEN }) });
  assert.deepEqual(ui.sections(), ['games', 'next-game', 'leaders'], 'a stored account order is ignored while signed out');
  await ui.moveLater('Games');
  assert.equal(orderRequests(ui).length, 0);
  assert.equal(stored(ui.storage).order[0], 'nextGame');
});

test("switching accounts on an open Home drops the first one's order", async t => {
  const ui = await mountHome(t, signedIn({ ...ann, home_order: CHOSEN }));
  assert.deepEqual(ui.sections(), ['leaders', 'next-game', 'games', 'favourites']);
  await act(async () => { setAuth('b', ben); });
  assert.deepEqual(ui.sections(), ['games', 'favourites', 'next-game', 'leaders']);
});

// ---------- Deleting an account ----------

test("deleting an account removes its history from this browser and nobody else's", async t => {
  const storage = storageFor(t, signedIn(ann, { [HOME_PREFS_KEY]: habits({ 1: { leaders: recent(2) }, 2: { leaders: recent(2) } }, { leaders: recent(1) }) }));
  const ui = client(t);
  globalThis.document.documentElement.dataset = { theme: 'dark' };
  await ui.render(h(router.Routes, null, h(router.Route, { path: '/', element: h(Profile) })));
  await ui.click(ui.button('Delete account'));
  await ui.type(ui.byId('profile-delete-password'), 'x');
  await ui.dispatch(ui.container.all(el => el.tagName === 'FORM')[0], 'submit');
  await ui.requests.find(item => item.method === 'DELETE').reply({ success: true });
  assert.equal(getAuthToken(), null);
  const left = stored(storage);
  assert.deepEqual([Object.keys(left.accounts), left.opens], [['2'], { leaders: recent(1) }]);
});
