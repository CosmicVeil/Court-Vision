import assert from 'node:assert/strict';
import test from 'node:test';
import { act, createElement as h, Profiler } from 'react';
import { client, replySaved, router, storageFor } from './home-client-helpers.mjs';
import { loadFrontendModule, renderComponent } from './render-helpers.mjs';
import { HOME_PREFS_KEY, localDay, setHomePersonalized } from '../src/utils/homeModules.js';
import { clearAuth, setAuth } from '../src/utils/auth.js';

const { default: Home } = loadFrontendModule('src/pages/Home.jsx');
const { default: Login } = loadFrontendModule('src/pages/Login.jsx');
const { default: AppShell } = loadFrontendModule('src/components/AppShell.jsx');
const { default: HomeRanked } = loadFrontendModule('src/components/HomeRanked.jsx');
const user = { first_name: 'Test', last_name: 'User', email: 'test@example.test' };
const saved = { id: '7', name: 'Private Favourite', team: 'TOR' };
const savedRows = [{ player_id: 7, player_name: saved.name, team: 'TOR' }];
// An old browser list: whoever signs in, it is never shown.
const initial = { nba_favorites: JSON.stringify([saved]) };
const habit = () => {
  const now = new Date();
  const leaders = [0, 1, 2].map(i => localDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() - i)));
  return JSON.stringify({ v: 1, personalized: true, opens: { leaders } });
};
const prefs = storage => JSON.parse(storage.getItem(HOME_PREFS_KEY));
const rankedIds = ui => ui.container.all(el => /^home-(leaders|next-game|favourites)$/.test(el.attrs.id))
  .map(el => el.attrs.id);
const gameIds = ui => ui.byId('home-games').all(el => el.attrs.href?.startsWith('/games/')).map(el => el.attrs.href);
const schedule = { games: ['BOS', 'NYK', 'OKC', 'DAL', 'TOR'].map(team => ({
  gameId: team, status: 1, away: { tricode: team }, home: { tricode: 'ATL' },
})) };

async function shell(t, path, withHome = false) {
  const ui = client(t);
  let navigate;
  const homeCommits = [];
  const recordTop = () => {
    const tops = ui.container.all(el => ['hm-top', 'cv-hero-wrapper'].includes(el.attrs.class));
    homeCommits.push(tops.map(el => el.attrs.class));
  };
  function Navigation() {
    navigate = router.useNavigate();
    return null;
  }
  await ui.render(h('div', null, h(Navigation), h(router.Routes, null,
    h(router.Route, { element: h(AppShell) },
      h(router.Route, { path: '/', element: withHome ? h(Profiler, { id: 'home', onRender: recordTop }, h(Home)) : null }),
      h(router.Route, { path: '/login', element: h(Login) }),
      h(router.Route, { path: '*', element: h('div') })))), path);
  return { ...ui, homeCommits, go: to => act(async () => { navigate(to); }) };
}

test('AppShell records the initial route and subsequent paths once per area per day, respecting opt-out', async t => {
  const storage = storageFor(t);
  const ui = await shell(t, '/Predictions/Games/?sort=asc');
  const day = [localDay()];
  assert.deepEqual(prefs(storage), { v: 1, personalized: true, opens: { nextGame: day } });
  await ui.go('/recommendations/games#top');
  await ui.go('/recommendations/pts');
  await ui.go('/predictions');
  await ui.go('/favourites/');
  await ui.go('/games');
  assert.deepEqual(prefs(storage).opens, { nextGame: day, leaders: day, favourites: day });
  setHomePersonalized(false);
  await ui.go('/recommendations/games');
  await ui.go('/favourites');
  assert.deepEqual(prefs(storage), { v: 1, personalized: false, opens: {} });
  assert.equal(ui.requests.length, 0);
});

test('HomeRanked holds the initial order across re-renders and updates in place on Customize and Reset', async t => {
  const storage = storageFor(t, { [HOME_PREFS_KEY]: habit() });
  const ui = client(t);
  const render = today => ui.render(h(HomeRanked, { isLoggedIn: true, favourites: [saved], today }));
  await render(null);
  const promoted = ['home-leaders', 'home-favourites', 'home-next-game'];
  assert.deepEqual(rankedIds(ui), promoted);
  assert.equal(ui.container.textContent.match(/because you open it often/g).length, 1);
  storage.removeItem(HOME_PREFS_KEY);
  await render([]);
  assert.deepEqual(rankedIds(ui), promoted);
  const customize = ui.button('Customize');
  await ui.click(customize);
  assert.equal(customize.attrs['aria-expanded'], 'true');
  const toggle = ui.role('switch')[0];
  toggle.focus();
  await ui.click(toggle);
  assert.ok(globalThis.document.activeElement === ui.role('switch')[0]);
  assert.equal(toggle.attrs['aria-checked'], 'false');
  assert.deepEqual(rankedIds(ui), ['home-favourites', 'home-next-game', 'home-leaders']);
  assert.doesNotMatch(ui.container.textContent, /because you open it often/);
  assert.ok(ui.role('status').some(el => /off.*history cleared/i.test(el.textContent)));
  assert.deepEqual(prefs(storage), { v: 1, personalized: false, opens: {} });
  await ui.click(ui.button('Reset'));
  assert.equal(toggle.attrs['aria-checked'], 'false');
  await ui.click(toggle);
  assert.deepEqual(prefs(storage), { v: 1, personalized: true, opens: {} });
});

test('Reset must not turn personalization back on after an in-memory opt-out', async t => {
  const storage = storageFor(t);
  storage.setItem = () => { throw new Error('Quota exceeded'); };
  const ui = client(t);
  await ui.render(h(HomeRanked, { isLoggedIn: false, favourites: [] }));
  await ui.click(ui.button('Customize'));
  await ui.click(ui.role('switch')[0]);
  assert.equal(ui.role('switch')[0].attrs['aria-checked'], 'false');
  await ui.click(ui.button('Reset'));
  assert.equal(ui.role('switch')[0].attrs['aria-checked'], 'false');
});

test('HomeRanked does not show saved players when explicitly signed out, even with stale props', t => {
  storageFor(t);
  const html = renderComponent(HomeRanked, { isLoggedIn: false, favourites: [saved], today: [] });
  assert.equal(html.includes(saved.name), false);
});

test('Home can render the guest version when the browser denies storage', t => {
  const storage = storageFor(t);
  storage.getItem = () => { throw new Error('Storage blocked'); };
  assert.match(renderComponent(Home), /cv-hero-wrapper/);
});

test('invalid JSON in both storage keys leaves signed-in Home usable with the default order', t => {
  storageFor(t, { authToken: 'fake', nba_favorites: '{', [HOME_PREFS_KEY]: '{' });
  t.mock.method(console, 'error', () => {});
  const html = renderComponent(Home);
  assert.match(html, /class="hm-top"/);
  assert.doesNotMatch(html, /because you open it often/);
  assert.match(html, /id="home-next-game".*id="home-leaders"/s);
});

test('a guest with saved players gets neither their names nor their teams boosted on Home', async t => {
  const storage = storageFor(t, initial);
  const read = t.mock.method(storage, 'getItem');
  const ui = await shell(t, '/', true);
  await ui.requests.find(req => req.url === '/api/games/today').reply(schedule);
  assert.ok(!read.mock.calls.some(call => call.arguments[0] === 'nba_favorites'));
  assert.equal(ui.container.textContent.includes(saved.name), false);
  assert.deepEqual(gameIds(ui), ['/games/BOS', '/games/NYK', '/games/OKC', '/games/DAL']);
  assert.deepEqual(rankedIds(ui), ['home-next-game', 'home-leaders']);
});

test('a logout in another tab removes saved players from the open home screen', async t => {
  const storage = storageFor(t, initial);
  setAuth('fake', user);
  const ui = await shell(t, '/', true);
  await replySaved(ui, savedRows);
  await ui.requests.find(req => req.url === '/api/games/today').reply(schedule);
  assert.ok(ui.byId('home-favourites').textContent.includes(saved.name));
  // Other tabs observe the shared storage after the change, without a router navigation.
  clearAuth();
  await act(async () => {
    for (const [key, oldValue] of [['authToken', 'fake'], ['user', JSON.stringify(user)]]) {
      globalThis.window.dispatchEvent(Object.assign(new Event('storage'), {
        key, oldValue, newValue: null, storageArea: storage,
      }));
    }
  });
  assert.equal(ui.container.textContent.includes(saved.name), false);
});

test('login form returns to compact Home and header logout on / clears favourites and resets order immediately', async t => {
  const storage = storageFor(t, initial);
  const ui = await shell(t, '/login', true);
  await ui.type(ui.byId('email'), user.email);
  await ui.type(ui.byId('password'), 'test-only');
  await ui.dispatch(ui.container.all(el => el.tagName === 'FORM')[0], 'submit');
  const login = ui.requests.find(req => req.url === '/api/auth/login');
  assert.equal(JSON.parse(login.body).email, user.email);
  await login.reply({ success: true, user, token: 'fake' });
  assert.equal(storage.getItem('authToken'), 'fake');
  assert.deepEqual(ui.homeCommits[0], ['hm-top']);
  await replySaved(ui, savedRows);
  await ui.requests.find(req => req.url === '/api/games/today').reply(schedule);
  assert.equal(gameIds(ui)[0], '/games/TOR');
  assert.ok(ui.byId('home-favourites').textContent.includes(saved.name));
  assert.equal(ui.container.all(el => el.attrs.class === 'cv-hero-wrapper').length, 0);
  assert.equal(ui.container.all(el => el.tagName === 'H1').length, 1);
  assert.match(ui.container.textContent, /Today in the NBA/);
  const account = ui.container.all(el => el.attrs['aria-label'] === 'Account')[0];
  await ui.click(account);
  ui.scrolls.length = 0;
  ui.homeCommits.length = 0;
  await ui.click(ui.button('Logout'));
  assert.deepEqual(ui.homeCommits[0], ['cv-hero-wrapper']);
  assert.equal(storage.getItem('authToken'), null);
  assert.ok(ui.requests.some(req => req.url === '/api/auth/logout'));
  assert.deepEqual(ui.scrolls, [{ top: 0, behavior: 'instant' }]);
  assert.equal(ui.container.all(el => el.attrs.class === 'cv-hero-wrapper').length, 1);
  assert.equal(ui.container.all(el => el.tagName === 'H1').length, 1);
  assert.equal(ui.role('combobox').length, 1);
  assert.equal(ui.container.textContent.includes(saved.name), false);
  assert.equal(ui.container.all(el => el.attrs.href === '/players/7').length, 0);
  assert.deepEqual(gameIds(ui), ['/games/BOS', '/games/NYK', '/games/OKC', '/games/DAL']);
  assert.equal(ui.requests.filter(req => req.url === '/api/games/today').length, 1);
});

test('same-path navigation after login replaces the guest intro and drops pending guest search state', async t => {
  storageFor(t, initial);
  const ui = await shell(t, '/', true);
  await ui.type(ui.role('combobox')[0], 'james');
  setAuth('fake', user);
  await ui.go('/');
  assert.equal(ui.role('combobox')[0].value, '');
  assert.equal(ui.container.all(el => el.attrs.class === 'cv-hero-wrapper').length, 0);
  assert.equal(ui.container.all(el => el.attrs.class === 'hm-top').length, 1);
  await replySaved(ui, savedRows);
  assert.ok(ui.byId('home-favourites').textContent.includes(saved.name));
  assert.deepEqual(ui.scrolls, [{ top: 0, behavior: 'instant' }]);
});
