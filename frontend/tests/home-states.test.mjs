import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readSource } from './helpers.mjs';
import { loadFrontendModule } from './render-helpers.mjs';

const router = createRequire(import.meta.url)('react-router-dom');

// Pages read localStorage while rendering; effects (fetches, scroll) never run here.
let stored = {};
globalThis.localStorage = { getItem: key => stored[key] ?? null, setItem() {}, removeItem() {} };
// The Profile page reads the current theme from the root element.
globalThis.document ??= { documentElement: { dataset: { theme: 'dark' } } };
const SIGNED_IN = {
  authToken: 'test-token',
  user: JSON.stringify({ first_name: 'Test', last_name: 'User', email: 'test@example.test' }),
};

let path = '/';
const { default: App } = loadFrontendModule('src/App.jsx', [], {
  'react-router-dom': {
    ...router,
    BrowserRouter: ({ children }) => createElement(router.MemoryRouter, { initialEntries: [path] }, children),
  },
});
const render = (at, storage = {}) => {
  path = at;
  stored = storage;
  return renderToStaticMarkup(createElement(App));
};
const count = (html, pattern) => (html.match(pattern) || []).length;

test('signed-out visitors get the intro, signed-in ones the compact top, with one h1 and one search each', () => {
  const out = render('/');
  assert.match(out, /cv-hero-wrapper/);
  assert.doesNotMatch(out, /hm-top/);
  const heroActions = out.match(/<div class="hero-cta"[^>]*>(.*?)<\/div>/s)?.[1] ?? '';
  assert.match(heroActions, /href="\/stats"[^>]*>EXPLORE STATS/);
  assert.match(heroActions, /href="\/recommendations"[^>]*>GET RECOMMENDATIONS/);
  assert.doesNotMatch(out, /href="#home-games"/);
  assert.match(out, /CREATE FREE ACCOUNT/);

  const signedIn = render('/', SIGNED_IN);
  assert.match(signedIn, /class="hm-top"/);
  assert.doesNotMatch(signedIn, /cv-(hero|ball|hoop|letter|main-title)/, 'nothing of the animation is mounted');
  assert.doesNotMatch(signedIn, /CREATE FREE ACCOUNT/);

  for (const html of [out, signedIn]) {
    assert.equal(count(html, /<h1[\s>]/g), 1);
    assert.equal(count(html, /role="combobox"/g), 1);
    assert.match(html, /id="home-games"/);
  }
});

test('each login state renders its own version, keyed by account so a switch starts fresh', () => {
  assert.match(render('/', SIGNED_IN), /hm-top/);
  assert.match(render('/'), /cv-hero-wrapper/);
  // The switch itself, on a mounted Home, is tested in session.test.mjs and home-session-client.test.mjs.
  const home = readSource('Home.jsx');
  assert.match(home, /<HomeContent key=\{accountKey\}/);
  assert.ok(home.indexOf('<JumpToTopOnChange') < home.indexOf('<HomeContent key'), 'jumps before the new version measures itself');
});

test('favourites hold their place while the account list loads, and never come from the browser', () => {
  const saved = { nba_favorites: JSON.stringify([{ id: 2544, name: 'Test Player', team: 'LAL', position: 'F' }]) };
  const signedIn = render('/', { ...SIGNED_IN, ...saved });
  assert.match(signedIn, /id="home-favourites".*Loading your favourites/s);
  assert.doesNotMatch(signedIn, /Test Player/);
  assert.doesNotMatch(render('/', saved), /id="home-favourites"|saved player/);
});

test('the order comes from this device before the first render, and says why it changed', () => {
  const day = offset => {
    const date = new Date();
    date.setDate(date.getDate() - offset);
    return [date.getFullYear(), date.getMonth() + 1, date.getDate()].map(part => String(part).padStart(2, '0')).join('-');
  };
  const order = html => [...html.matchAll(/id="home-(next-game|leaders)"/g)].map(match => match[1]);
  const usual = render('/');
  assert.deepEqual(order(usual), ['next-game', 'leaders']);
  assert.doesNotMatch(usual, /because you open it often/);
  const habit = render('/', { 'courtvision-home': JSON.stringify({ v: 1, personalized: true, opens: { leaders: [0, 1, 2].map(day) } }) });
  assert.deepEqual(order(habit), ['leaders', 'next-game']);
  assert.match(habit, /Season leaders: shown first because you open it often/);
});

test('Explore sits above the Customize control, which sits directly above all the modules that can move', () => {
  for (const html of [render('/'), render('/', SIGNED_IN)]) {
    const at = [/cv-hero-wrapper|class="hm-top"/, /id="home-explore"/, /hm-control"/, /id="home-games"/, /id="home-next-game"/,
      /id="home-leaders"/, /id="home-cta-title"/].map(pattern => html.search(pattern));
    assert.ok(at.every(index => index >= 0), String(at));
    assert.deepEqual([...at].sort((a, b) => a - b), at);
  }
});

test('links that lead to a sign-in card say so to signed-out visitors only', () => {
  const explore = html => html.slice(html.indexOf('id="home-explore"'), html.indexOf('hm-control'));
  assert.equal(count(explore(render('/')), /Free account/g), 2);
  assert.equal(count(explore(render('/', SIGNED_IN)), /Free account/g), 0);
});

test('every route has exactly one <main>, reachable from the skip link', () => {
  const routes = ['/', '/stats', '/standings', '/teams/LAL', '/recommendations', '/recommendations/games', '/recommendations/pts',
    '/favourites', '/games', '/games/1', '/predictions', '/predictions/games', '/players/2544', '/players/by-name/Test',
    '/login', '/create-account', '/privacy', '/profile', '/nope'];
  for (const storage of [{}, SIGNED_IN]) {
    for (const route of routes) {
      const html = render(route, storage);
      assert.equal(count(html, /<main[\s>]/g), 1, route);
      assert.equal(count(html, /href="#main-content"/g), 1, route);
      assert.equal(count(html, /id="main-content"/g), 1, route);
    }
  }
});

test('signing in or up navigates without reloading the whole page', () => {
  for (const file of ['Login.jsx', 'SignUp.jsx']) assert.doesNotMatch(readSource(file), /location\.reload/, file);
});

test('account-only recommendations start on the sign-in prompt for guests and load for members', () => {
  for (const path of ['/recommendations', '/recommendations/games', '/recommendations/PPG']) {
    const guest = render(path);
    assert.match(guest, /Sign in to see/);
    assert.doesNotMatch(guest, /Loading recommendations/);
    const member = render(path, SIGNED_IN);
    assert.match(member, /Loading recommendations/);
    assert.doesNotMatch(member, /Sign in to see/);
  }
});
