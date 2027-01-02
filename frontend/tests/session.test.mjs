// The session as a whole: who may end it, and that every mounted part of the page follows it.
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import test from 'node:test';
import { act, createElement as h } from 'react';
import { clearAuth, expireSession, getAuthToken, getScoring, getUser, isAuthenticated, login, setAuth, setScoring, signup } from '../src/utils/auth.js';
import { client, replySaved, router, storageFor } from './home-client-helpers.mjs';
import { readFrontend, readSource } from './helpers.mjs';
import { loadFrontendModule } from './render-helpers.mjs';

const load = path => loadFrontendModule(path).default;
const Home = load('src/pages/Home.jsx');
const AppShell = load('src/components/AppShell.jsx');
const user = { first_name: 'Test', last_name: 'User', email: 'test@example.test' };
const saved = [{ player_id: 7, player_name: 'Private Favourite', team: 'TOR' }];

// What each page gets from the server when its token is rejected.
const rejected = { status: 401, body: {} };
const preview = { status: 200, body: { preview: true, predictions: [], games: [], slate_dates: [], pagination: {} } };
const PAGES = [
  ['Recommendations', '/api/recommendations/', rejected],
  ['RecommendationChart', '/api/recommendations/', rejected],
  ['GameRecommendations', '/api/game-recommendations', rejected],
  ['GamePredictions', '/api/game-predictions', preview],
  ['Predictions', '/api/predictions?', preview],
  ['Profile', '/api/profile/scoring', rejected],
];

async function openPage(t, Page, token) {
  const storage = storageFor(t);
  if (token) setAuth(token, user);
  const ui = client(t);
  // Profile reads the theme from <html>.
  globalThis.document.documentElement.dataset = { theme: 'dark' };
  // React reads a <select>'s options, which the stand-in DOM doesn't model.
  const { createElement } = globalThis.document;
  globalThis.document.createElement = tag => Object.assign(createElement(tag), tag === 'select' ? { options: [] } : null);
  await ui.render(h(router.Routes, null, h(router.Route, { path: '/:stat', element: h(Page) }),
    h(router.Route, { path: '/', element: h('div', null, 'Home page') })), '/PPG');
  return { ...ui, storage };
}

for (const [name, url, { status, body }] of PAGES) {
  const Page = load(`src/pages/${name}.jsx`);
  const open = async (t, token) => {
    const ui = await openPage(t, Page, token);
    return { ...ui, answer: async () => {
      const sent = ui.requests.filter(request => request.url.startsWith(url));
      assert.ok(sent.length > 0, `${name} asked for ${url}`);
      for (const request of sent) await request.reply(body, status);
    } };
  };

  test(`${name}: a rejected token ends the session it was sent with`, async t => {
    const ui = await open(t, 'old');
    await ui.answer();
    assert.equal(getAuthToken(), null);
  });

  test(`${name}: a late rejection of an older session leaves a newer login alone`, async t => {
    const ui = await open(t, 'old');
    setAuth('new', user);
    await ui.answer();
    assert.equal(getAuthToken(), 'new');
  });

  if (name.includes('Recommendation')) {
    test(`${name}: guests skip the account-only request`, async t => {
      const ui = await open(t, null);
      assert.equal(ui.requests.some(request => request.url.startsWith(url)), false);
    });
  } else if (name !== 'Profile') {
    test(`${name}: an answer to a signed-out request, after leaving the page, cannot undo the login`, async t => {
      const ui = await open(t, null);
      await ui.render(null);
      setAuth('new', user);
      await ui.answer();
      assert.equal(getAuthToken(), 'new');
    });
  }
}

test('pages never clear the session themselves: only logout does that whatever the session is', () => {
  for (const file of readdirSync(new URL('../src/pages/', import.meta.url)).filter(file => file.endsWith('.jsx'))) {
    assert.equal(readSource(file).match(/clearAuth/), null, file);
  }
});

test('expireSession needs the token that is still stored', t => {
  storageFor(t);
  setAuth('now', user);
  for (const token of [null, undefined, '', 'before']) assert.equal(expireSession(token), false);
  assert.equal(getAuthToken(), 'now');
  assert.equal(expireSession('now'), true);
  assert.equal(expireSession('now'), false);
  assert.equal(getUser(), null);
});

test('blocked storage is signed out, and login and signup say why they cannot finish', async t => {
  storageFor(t);
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() { throw new Error('blocked'); } });
  assert.equal(isAuthenticated(), false);
  assert.equal(getUser(), null);
  assert.doesNotThrow(clearAuth);
  t.mock.method(globalThis, 'fetch', async () => ({ ok: true, status: 200, json: async () => ({ success: true, token: 'new', user }) }));
  const loggedIn = await login('a@example.test', 'x');
  assert.equal(loggedIn.success, false);
  assert.match(loggedIn.message, /^Login worked, but your browser is blocking storage/);
  const signedUp = await signup('A', 'B', 'a@example.test', 'x');
  assert.equal(signedUp.success, false);
  assert.match(signedUp.message, /^Your account was created, but your browser is blocking storage/);
});

async function openHome(t, token) {
  const storage = storageFor(t);
  if (token) setAuth(token, user);
  const ui = client(t);
  let location;
  const Where = () => { location = router.useLocation(); return null; };
  await ui.render(h('div', null, h(Where), h(router.Routes, null, h(router.Route, { element: h(AppShell) },
    h(router.Route, { path: '/', element: h(Home) }), h(router.Route, { path: '*', element: h('div') })))), '/');
  const state = () => ({
    top: ui.container.all(el => ['hm-top', 'cv-hero-wrapper'].includes(el.attrs.class)).map(el => el.attrs.class).join(),
    avatar: ui.container.all(el => el.attrs.class === 'profile-initials').length,
    favourites: ui.container.textContent.includes('Private Favourite'),
  });
  // Another tab writes the shared storage; this one only hears the event.
  const otherTab = change => act(async () => {
    change(storage);
    globalThis.window.dispatchEvent(Object.assign(new Event('storage'), { key: 'authToken' }));
  });
  return { ...ui, state, otherTab, location: () => location };
}
const OUT = { top: 'cv-hero-wrapper', avatar: 0, favourites: false };
const IN = { top: 'hm-top', avatar: 1, favourites: true };

test('Home and the header follow a login and a logout made in another tab, together', async t => {
  const ui = await openHome(t);
  assert.deepEqual(ui.state(), OUT);
  await ui.otherTab(storage => { storage.setItem('authToken', 'x'); storage.setItem('user', JSON.stringify(user)); });
  await replySaved(ui, saved);
  assert.deepEqual(ui.state(), IN);
  await ui.otherTab(storage => { storage.removeItem('authToken'); storage.removeItem('user'); });
  assert.deepEqual(ui.state(), OUT);
  assert.deepEqual(ui.scrolls.at(-1), { top: 0, behavior: 'instant' });
});

test('a session the server no longer accepts ends on Home itself, through the projections preview', async t => {
  const ui = await openHome(t, 'expired');
  await replySaved(ui, saved);
  assert.deepEqual(ui.state(), IN);
  await ui.requests.find(request => request.url.startsWith('/api/game-predictions')).reply(preview.body);
  assert.equal(getAuthToken(), null);
  assert.deepEqual(ui.state(), OUT);
});

test('a valid session stays, and so does a login newer than the preview request', async t => {
  const ui = await openHome(t, 'first');
  const request = ui.requests.find(item => item.url.startsWith('/api/game-predictions'));
  await act(async () => { setAuth('second', user); });
  await request.reply(preview.body);
  assert.equal(getAuthToken(), 'second');
  await replySaved(ui, saved);
  assert.deepEqual(ui.state(), IN);
});

test('the skip link moves focus without a navigation, so router state survives', async t => {
  const ui = await openHome(t);
  const before = ui.location();
  const target = ui.byId('main-content');
  let scrolled = 0;
  let prevented = 0;
  target.scrollIntoView = () => { scrolled += 1; };
  await ui.dispatch(ui.container.all(el => el.attrs.class === 'skip-link')[0], 'click', { preventDefault: () => { prevented += 1; } });
  assert.ok(globalThis.document.activeElement === target);
  assert.deepEqual([scrolled, prevented], [1, 1]);
  assert.equal(ui.location(), before);
});

test('a failed save is said out loud and on screen, not reported as done', async t => {
  const storage = storageFor(t);
  storage.setItem = () => { throw new Error('full'); };
  const ui = client(t);
  const HomeRanked = load('src/components/HomeRanked.jsx');
  await ui.render(h(HomeRanked, { isLoggedIn: false, favourites: [], games: { status: 'loading', today: null, games: [], retry() {} } }));
  await ui.click(ui.button('Customize'));
  const message = () => ui.role('status').find(el => /order/i.test(el.textContent));
  await ui.click(ui.role('switch')[0]);
  assert.match(message().textContent, /^Personal order is off\. Your browser wouldn't save this/);
  assert.notEqual(message().attrs.class, 'visually-hidden');
  await ui.click(ui.button('Reset'));
  assert.doesNotMatch(message().textContent, /history cleared/);
});

test('a failed weekly best says so and can be retried on its own', async t => {
  const ui = client(t);
  t.mock.method(console, 'error', () => {});
  const HomeGames = load('src/components/HomeGames.jsx');
  const games = { status: 'today', games: [], retry() {} };
  const noop = () => {};
  await ui.render(h(HomeGames, { games, favourites: [], onContentChange: noop }));
  await ui.requests[0].reply({}, 500);
  assert.match(ui.container.textContent, /Couldn't load this week's best line/);
  await ui.click(ui.button('Retry'));
  await ui.requests[1].reply({ player: null });
  assert.doesNotMatch(ui.container.textContent, /Couldn't load|Retry/, 'a week with no best line shows nothing');
});

test('the leaders request stops with its module: aborted in flight, no retry after a wait', async t => {
  const ui = client(t);
  t.mock.method(console, 'error', () => {});
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const AIPredictions = load('src/components/AIPredictions.jsx');
  await ui.render(h(AIPredictions, { lazy: false }));
  assert.equal(ui.requests.length, 1);
  await ui.requests[0].reply({}, 500);
  await act(async () => { t.mock.timers.tick(5000); });
  assert.equal(ui.requests.length, 2, 'it retries while mounted');
  await ui.requests[1].reply({}, 500);
  await ui.render(null);
  await act(async () => { t.mock.timers.tick(60000); });
  assert.equal(ui.requests.length, 2);
  await ui.render(h(AIPredictions, { lazy: false }));
  await ui.render(null);
  assert.ok(ui.requests[2].signal.aborted);
});

test('matchup links on Home cards are 44px tall, and the hero tightens on short phones', () => {
  const css = readFrontend('src/components/HomeModule.css');
  assert.match(css, /\.hm-module \.pc-matchup :is\(\.hm-fav-game, \.gm-link\) \{[^}]*min-height: 44px;/);
  assert.match(readSource('Home.css'), /@media \(max-width: 600px\) and \(min-height: 481px\) and \(max-height: 800px\) \{\s*\.cv-hero-ui \{ bottom: 20px;/);
  assert.doesNotMatch(readSource('HomeRanked.jsx'), /matchup odds/);
});

const other = { first_name: 'Other', last_name: 'Person', email: 'other@example.test' };
const signIns = {
  login: email => login(email, 'x'),
  signup: email => signup('A', 'B', email, 'x'),
};

for (const [name, attempt] of Object.entries(signIns)) {
  const answer = (token, record) => ({ success: true, token, user: record });

  for (const [label, order] of [['older', [0, 1]], ['newer', [1, 0]]]) {
    test(`${name}: the newest attempt wins when the ${label} answer arrives first`, async t => {
      storageFor(t);
      const { requests } = client(t);
      const results = [attempt('a@example.test'), attempt('b@example.test')];
      const answers = [answer('a-token', user), answer('b-token', other)];
      for (const index of order) await requests[index].reply(answers[index]);
      assert.deepEqual([(await results[0]).success, (await results[1]).success], [false, true]);
      assert.equal(getAuthToken(), 'b-token');
      assert.deepEqual(getUser(), other);
    });
  }

  test(`${name}: an answer that arrives after another tab signed in leaves that session alone`, async t => {
    storageFor(t);
    const { requests } = client(t);
    const pending = attempt('a@example.test');
    setAuth('newer', other);
    await requests[0].reply(answer('a-token', user));
    const result = await pending;
    assert.equal(result.success, false);
    assert.match(result.message, /your sign-in changed/i);
    assert.equal(getAuthToken(), 'newer');
  });
}

for (const [name, attempt] of Object.entries(signIns)) {
  test(`${name}: an answer that arrives after someone signed in and out again signs nobody in`, async t => {
    const storage = storageFor(t);
    const { requests } = client(t);
    const pending = attempt('a@example.test');
    // Another tab signs in, then this one logs out: the token is null again, as when the form was sent.
    storage.setItem('authToken', 'b-token');
    clearAuth();
    await requests[0].reply({ success: true, token: 'a-token', user });
    assert.equal((await pending).success, false);
    assert.equal(getAuthToken(), null);
  });
}

const Profile = load('src/pages/Profile.jsx');
const fanduel = { preset: 'fanduel', label: 'FanDuel', weights: { pts: 1, reb: 1.2, ast: 1.5, stl: 3, blk: 3, tov: -1 } };
const scoringBody = { success: true, scoring: fanduel, presets: [{ id: 'fanduel', ...fanduel }] };

for (const step of ['load', 'save']) {
  test(`a late scoring ${step} cannot write onto the account that signed in since`, async t => {
    const ui = await openPage(t, Profile, 'old');
    if (step === 'save') {
      await ui.requests[0].reply(scoringBody);
      await ui.click(ui.button('Save scoring'));
    }
    const late = ui.requests.at(-1);
    await act(async () => { setAuth('new', other); });
    await late.reply(scoringBody);
    assert.deepEqual(getUser(), other);
    assert.equal(getAuthToken(), 'new');
    assert.doesNotMatch(ui.container.textContent, /Saved\. Fantasy/);
    assert.equal(ui.button('Save scoring'), undefined, "nothing to save until the new account's own scoring loads");
    const own = { ...fanduel, weights: { ...fanduel.weights, pts: 4 } };
    await ui.requests.at(-1).reply({ ...scoringBody, scoring: own });
    assert.deepEqual(getScoring(), own);
    await ui.click(ui.button('Custom' + "Your league's own points per stat"));
    await ui.click(ui.button('Save scoring'));
    assert.equal(JSON.parse(ui.requests.at(-1).body).weights.pts, 4);
  });
}

test('scoring that the browser will not store keeps the session and is not reported as stored', async t => {
  const ui = await openPage(t, Profile, 'valid');
  ui.storage.setItem = () => { throw new Error('full'); };
  await ui.requests[0].reply(scoringBody);
  assert.equal(getAuthToken(), 'valid');
  await ui.click(ui.button('Save scoring'));
  await ui.requests[1].reply(scoringBody);
  assert.equal(getAuthToken(), 'valid');
  assert.deepEqual(getUser(), user);
  assert.match(ui.container.textContent, /Saved to your account, but this browser couldn't store it/);
});

test('setScoring updates the stored user, and says when it could not', t => {
  const storage = storageFor(t);
  setAuth('valid', user);
  assert.equal(setScoring(fanduel), true);
  assert.deepEqual(getScoring(), fanduel);
  storage.setItem = () => { throw new Error('full'); };
  assert.equal(setScoring({ preset: 'espn' }), false);
  assert.deepEqual([getAuthToken(), getScoring()], ['valid', fanduel]);
});

async function submitDeletion(t) {
  const ui = await openPage(t, Profile, 'old');
  await ui.requests[0].reply(scoringBody);
  await ui.click(ui.button('Delete account'));
  await ui.type(ui.byId('profile-delete-password'), 'x');
  await ui.dispatch(ui.container.all(el => el.tagName === 'FORM')[0], 'submit');
  return ui;
}

test('a finished account deletion signs out and returns Home', async t => {
  const ui = await submitDeletion(t);
  await ui.requests[1].reply({ success: true });
  assert.equal(getAuthToken(), null);
  assert.equal(ui.container.textContent, 'Home page');
});

test('an account deletion that finishes after a newer login leaves that login and its page alone', async t => {
  const ui = await submitDeletion(t);
  await act(async () => { setAuth('new', other); });
  await ui.requests[1].reply({ success: true });
  assert.equal(getAuthToken(), 'new');
  assert.notEqual(ui.container.textContent, 'Home page');
  assert.equal(ui.button('Delete my account permanently'), undefined, 'the form does not stay armed for the other account');
});

test('a deleted account loses a newer sign-in of its own too', async t => {
  const ui = await submitDeletion(t);
  await act(async () => { setAuth('again', user); });
  await ui.requests[1].reply({ success: true });
  assert.equal(getAuthToken(), null);
  assert.equal(ui.container.textContent, 'Home page');
});

test('switching accounts under a mounted Home starts over; the same person does not', async t => {
  const ui = await openHome(t, 'first');
  const previews = () => ui.requests.filter(request => request.url.startsWith('/api/game-predictions')).length;
  assert.equal(previews(), 1);
  // New token, scoring and name, same account.
  await act(async () => { setAuth('second', { ...user, first_name: 'Renamed', fantasy_scoring: fanduel }); });
  assert.deepEqual([previews(), ui.scrolls.length], [1, 0]);
  await ui.otherTab(storage => {
    storage.setItem('nba_favorites', '[]');
    storage.setItem('authToken', 'third');
    storage.setItem('user', JSON.stringify(other));
  });
  assert.deepEqual(ui.state(), { ...IN, favourites: false });
  assert.equal(previews(), 2);
  assert.deepEqual(ui.scrolls, [{ top: 0, behavior: 'instant' }]);
});

test('an account is told apart by its id, and by its email when the stored record has none', async t => {
  const ui = await openHome(t);
  for (const [record, scrolls] of [[{ ...user, id: 1 }, 1], [{ ...user, id: 1, email: 'changed@example.test' }, 1], [{ ...user, id: 2 }, 2], [user, 3], [other, 4]]) {
    await act(async () => { setAuth('token', record); });
    assert.equal(ui.scrolls.length, scrolls, JSON.stringify(record));
  }
});

test('an open account menu follows a switch and a logout made in another tab', async t => {
  const ui = await openHome(t, 'first');
  const panel = () => ui.container.all(el => el.attrs.class?.startsWith('profile-dropdown'))[0];
  await ui.click(ui.container.all(el => el.attrs['aria-label'] === 'Account')[0]);
  assert.match(panel().textContent, /test@example\.test.*Logout/);
  await ui.otherTab(storage => { storage.setItem('authToken', 'second'); storage.setItem('user', JSON.stringify(other)); });
  assert.match(panel().textContent, /other@example\.test.*Logout/);
  await ui.otherTab(storage => { storage.removeItem('authToken'); storage.removeItem('user'); });
  assert.match(panel().textContent, /Login/);
  assert.doesNotMatch(panel().textContent, /Logout|@example/);
});

test('logging out from the menu keeps its content while it fades closed', async t => {
  const ui = await openHome(t, 'first');
  const panel = () => ui.container.all(el => el.attrs.class?.startsWith('profile-dropdown'))[0];
  await ui.click(ui.container.all(el => el.attrs['aria-label'] === 'Account')[0]);
  await ui.click(ui.button('Logout'));
  assert.equal(getAuthToken(), null);
  assert.equal(panel().attrs.class.trim(), 'profile-dropdown');
  assert.match(panel().textContent, /test@example\.test.*Logout/);
});

test("Reset keeps another tab's opt-out, and an opt-out this tab could not save", async t => {
  const KEY = 'courtvision-home';
  const storage = storageFor(t);
  const ui = client(t);
  const HomeRanked = load('src/components/HomeRanked.jsx');
  await ui.render(h(HomeRanked, { isLoggedIn: false, favourites: [], games: { status: 'loading', today: null, games: [], retry() {} } }));
  await ui.click(ui.button('Customize'));
  const isOn = () => ui.role('switch')[0].attrs['aria-checked'];
  storage.setItem(KEY, JSON.stringify({ v: 1, personalized: false, opens: {} }));
  await ui.click(ui.button('Reset'));
  assert.equal(JSON.parse(storage.getItem(KEY)).personalized, false);
  assert.equal(isOn(), 'false');

  await ui.click(ui.role('switch')[0]);
  const { setItem } = storage;
  storage.setItem = () => { throw new Error('full'); };
  await ui.click(ui.role('switch')[0]);
  storage.setItem = setItem;
  await ui.click(ui.button('Reset'));
  assert.equal(JSON.parse(storage.getItem(KEY)).personalized, false);
});

test('a late login or signup cannot start a session after leaving the form', async t => {
  storageFor(t);
  const controller = new AbortController();
  // Even a transport that delivers success after cancellation cannot change the session.
  t.mock.method(globalThis, 'fetch', async () => ({
    ok: true, json: async () => ({ success: true, token: 'late', user }),
  }));
  const pending = login('a@example.test', 'test', controller.signal);
  controller.abort();
  assert.equal((await pending).success, false);
  assert.equal(getAuthToken(), null);
  const signupController = new AbortController();
  const creation = signup('A', 'B', 'a@example.test', 'test', signupController.signal);
  signupController.abort();
  assert.equal((await creation).success, false);
  assert.equal(getAuthToken(), null);
});
