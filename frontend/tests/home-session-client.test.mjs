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
// useHomeGames while the slate is still loading.
const loading = { status: 'loading', today: null, games: [], retry() {} };
const sectionIds = ui => ui.container.all(el => /^home-(games|leaders|next-game|favourites)$/.test(el.attrs.id))
  .map(el => el.attrs.id);
// Customize's draggable tiles, in the order drawn (by the position each one shows). Each reads "<position><title>".
const position = el => Number(el.textContent.match(/^\d+/)[0]);
const tiles = ui => ui.container.all(el => el.attrs['aria-roledescription'] === 'draggable section')
  .sort((a, b) => position(a) - position(b));
const tileNames = ui => tiles(ui).map(el => el.textContent.replace(/^\d+/, ''));
const tile = (ui, title) => tiles(ui).find(el => el.textContent.replace(/^\d+/, '') === title);
const status = ui => ui.role('status')[0].textContent;
const focused = node => globalThis.document.activeElement === node;
// A keydown on the tile; returns whether the page's own handling (scrolling, clicking) was prevented.
// `repeat: true` is a keyboard auto-repeat (the key held down).
const press = async (ui, target, key, repeat = false) => {
  let prevented = false;
  await ui.dispatch(target, 'keydown', { key, repeat, preventDefault() { prevented = true; } });
  return prevented;
};
// A running slide's current `translate` (what getComputedStyle reports mid-animation), as [x, y].
const drawnAt = node => (node.animatedTranslate ?? '0px 0px').split(' ').map(parseFloat);
// Lays the tiles out in one row, 100px apart (90px wide), by the grid place (CSS order) each has now,
// and records pointer capture. Like a browser, offsetLeft is the layout place and the rect also counts
// a running slide. Returns the captured pointer ids.
const layOutRow = ui => {
  const captured = [];
  for (const el of tiles(ui)) {
    const item = el.parentNode;
    Object.defineProperty(item, 'offsetLeft', { configurable: true, get: () => Number(item.style.order) * 100 });
    Object.defineProperty(item, 'offsetTop', { configurable: true, get: () => 0 });
    item.getBoundingClientRect = () => {
      const left = Number(item.style.order) * 100 + drawnAt(item)[0];
      return { left, top: 0, right: left + 90, bottom: 40, width: 90, height: 40 };
    };
    el.setPointerCapture = id => captured.push(id);
  }
  return captured;
};
// Turns reduced motion on or off and records every slide (Web Animations) on the tiles and their grid
// items as "<title> tile|item <from>". A slide runs until the test cancels it or the code does.
const recordSlides = (ui, reduce) => {
  const view = globalThis.window;
  view.matchMedia = () => Object.assign(new EventTarget(), { matches: reduce });
  view.getComputedStyle = node => ({ translate: node.animatedTranslate ?? 'none', getPropertyValue: () => '' });
  const runs = [];
  for (const el of tiles(ui)) {
    const title = el.textContent.replace(/^\d+/, '');
    for (const [node, kind] of [[el, 'tile'], [el.parentNode, 'item']]) {
      node.animate = (keyframes, options) => {
        const run = {
          name: `${title} ${kind} ${keyframes[0].translate}`, keyframes, options, playState: 'running',
          cancel() { this.playState = 'idle'; delete node.animatedTranslate; },
        };
        runs.push(run);
        return run;
      };
    }
  }
  return runs;
};
const pointer = (ui, target, type, clientX, pointerType = 'mouse') => ui.dispatch(target, type, {
  pointerId: 1, pointerType, isPrimary: true, clientX, clientY: 20,
});
const windowKey = key => act(async () => {
  globalThis.window.dispatchEvent(Object.assign(new Event('keydown'), { key }));
});
const guestOrder = ['Games', 'Next-game projections', 'Season leaders', 'Season report card'];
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
  assert.deepEqual(prefs(storage), { v: 2, personalized: true, opens: { nextGame: day } });
  await ui.go('/recommendations/games#top');
  await ui.go('/recommendations/pts');
  await ui.go('/predictions');
  await ui.go('/favourites/');
  await ui.go('/games');
  assert.deepEqual(prefs(storage).opens, { nextGame: day, leaders: day, favourites: day, games: day });
  setHomePersonalized(false);
  await ui.go('/recommendations/games');
  await ui.go('/favourites');
  assert.deepEqual(prefs(storage), { v: 2, personalized: false, opens: {} });
  assert.equal(ui.requests.length, 0);
});

test('HomeRanked holds the initial order across re-renders and updates in place on Customize and Reset', async t => {
  const storage = storageFor(t, { [HOME_PREFS_KEY]: habit() });
  const ui = client(t);
  const render = today => ui.render(h(HomeRanked, { isLoggedIn: true, favourites: [saved], games: { ...loading, today } }));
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
  assert.deepEqual(prefs(storage), { v: 2, personalized: false, opens: {} });
  await ui.click(ui.button('Reset'));
  assert.equal(toggle.attrs['aria-checked'], 'false');
  await ui.click(toggle);
  assert.deepEqual(prefs(storage), { v: 2, personalized: true, opens: {} });
});

test('a section picked up and slid with the keyboard is announced at each step, keeps focus, and is saved whole only on drop', async t => {
  const storage = storageFor(t, { [HOME_PREFS_KEY]: habit() });
  const ui = client(t);
  await ui.render(h(HomeRanked, { isLoggedIn: true, favourites: [saved], games: loading }));
  assert.deepEqual(sectionIds(ui), ['home-leaders', 'home-games', 'home-favourites', 'home-next-game']);
  await ui.click(ui.button('Customize'));
  // One focusable tile per module, in the order shown, each pointing at the instructions; no move buttons.
  assert.deepEqual(tileNames(ui), ['Season leaders', 'Games', 'Your favourites', 'Next-game projections', 'Season report card']);
  assert.ok(tiles(ui).every(el => el.attrs.tabindex === '0'));
  assert.match(ui.byId(tile(ui, 'Games').attrs['aria-describedby']).textContent, /Space or Enter.*arrow keys.*Escape/);
  assert.equal(ui.container.all(el => el.tagName === 'BUTTON' && /^Move (up|down)/.test(el.textContent)).length, 0);
  const before = prefs(storage);

  const games = tile(ui, 'Games');
  games.focus();
  assert.equal(await press(ui, games, 'Enter'), true);
  assert.equal(status(ui), 'Games picked up, position 2 of 5.');
  assert.equal(games.attrs['aria-pressed'], 'true');
  // Each arrow slides it one place: Right/Down later, Left/Up earlier, without scrolling the page.
  assert.equal(await press(ui, games, 'ArrowRight'), true);
  assert.equal(status(ui), 'Games, position 3 of 5.');
  assert.deepEqual(tileNames(ui), ['Season leaders', 'Your favourites', 'Games', 'Next-game projections', 'Season report card']);
  assert.ok(focused(games), 'focus stays on the tile it moved');
  assert.equal(await press(ui, games, 'ArrowDown'), true);
  assert.equal(status(ui), 'Games, position 4 of 5.');
  assert.ok(focused(games));
  await press(ui, games, 'ArrowUp');
  assert.equal(status(ui), 'Games, position 3 of 5.');
  await press(ui, games, 'ArrowLeft');
  assert.equal(status(ui), 'Games, position 2 of 5.');
  await press(ui, games, 'ArrowRight');
  // Tab still leaves the tile.
  assert.equal(await press(ui, games, 'Tab'), false);
  // Positions on the way are neither saved nor applied to the sections.
  assert.deepEqual(sectionIds(ui), ['home-leaders', 'home-games', 'home-favourites', 'home-next-game']);
  assert.deepEqual(prefs(storage), before);

  assert.equal(await press(ui, games, ' '), true);
  assert.equal(status(ui), 'Games moved to position 3 of 5.');
  assert.deepEqual(sectionIds(ui), ['home-leaders', 'home-favourites', 'home-games', 'home-next-game']);
  assert.deepEqual(prefs(storage), {
    v: 2, personalized: false, opens: {}, order: ['leaders', 'favourites', 'games', 'nextGame', 'reportCard'],
  });
  assert.equal(games.attrs['aria-pressed'], undefined);
  assert.ok(focused(games), 'focus stays on the dropped tile');
  assert.equal(ui.role('switch')[0].attrs['aria-checked'], 'false');
  assert.doesNotMatch(ui.container.textContent, /because you open it often/);
  assert.match(ui.container.textContent, /Shown in your order/);

  // Past the first place it stays first.
  const favourites = tile(ui, 'Your favourites');
  favourites.focus();
  await press(ui, favourites, ' ');
  await press(ui, favourites, 'ArrowUp');
  await press(ui, favourites, 'ArrowUp');
  assert.equal(status(ui), 'Your favourites, position 1 of 5.');
  await press(ui, favourites, 'Enter');
  assert.equal(status(ui), 'Your favourites moved to position 1 of 5.');
  assert.ok(focused(favourites));

  // Switching visit ordering back on drops the manual order.
  await ui.click(ui.role('switch')[0]);
  assert.deepEqual(prefs(storage), { v: 2, personalized: true, opens: {} });
  assert.deepEqual(sectionIds(ui), ['home-games', 'home-favourites', 'home-next-game', 'home-leaders']);
  assert.doesNotMatch(ui.container.textContent, /Shown in your order/);
});

test('holding Space or Enter down picks up or drops once, while held arrows keep sliding', async t => {
  const storage = storageFor(t);
  const ui = client(t);
  await ui.render(h(HomeRanked, { isLoggedIn: false, favourites: [], games: loading }));
  await ui.click(ui.button('Customize'));
  const games = tile(ui, 'Games');
  games.focus();
  // A held Enter: the first keydown picks up; its auto-repeats neither drop it nor reach the page.
  await press(ui, games, 'Enter');
  assert.equal(await press(ui, games, 'Enter', true), true);
  assert.equal(await press(ui, games, 'Enter', true), true);
  assert.equal(games.attrs['aria-pressed'], 'true');
  assert.equal(status(ui), 'Games picked up, position 1 of 4.');
  // Arrow auto-repeat still slides it place by place.
  await press(ui, games, 'ArrowRight');
  await press(ui, games, 'ArrowRight', true);
  assert.equal(status(ui), 'Games, position 3 of 4.');
  assert.equal(storage.getItem(HOME_PREFS_KEY), null);
  // A held Space: the first keydown drops it; its auto-repeats do not pick it up again.
  await press(ui, games, ' ');
  assert.equal(await press(ui, games, ' ', true), true);
  assert.equal(await press(ui, games, ' ', true), true);
  assert.equal(games.attrs['aria-pressed'], undefined);
  assert.equal(status(ui), 'Games moved to position 3 of 4.');
  assert.deepEqual(tileNames(ui), ['Next-game projections', 'Season leaders', 'Games', 'Season report card']);
  assert.ok(focused(games));
});

test('Escape puts a keyboard-held section back where it started, and dropping it there saves nothing', async t => {
  const storage = storageFor(t);
  const ui = client(t);
  await ui.render(h(HomeRanked, { isLoggedIn: false, favourites: [], games: loading }));
  await ui.click(ui.button('Customize'));
  const next = tile(ui, 'Next-game projections');
  next.focus();
  await press(ui, next, 'Enter');
  await press(ui, next, 'ArrowLeft');
  await press(ui, next, 'ArrowLeft');
  assert.equal(tileNames(ui)[0], 'Next-game projections');
  assert.equal(await press(ui, next, 'Escape'), true);
  assert.equal(status(ui), 'Next-game projections back at position 2 of 4.');
  assert.deepEqual(tileNames(ui), guestOrder);
  assert.equal(next.attrs['aria-pressed'], undefined);
  assert.ok(focused(next), 'focus stays on the tile put back');
  // Arrows do nothing once it is put down.
  await press(ui, next, 'ArrowRight');
  assert.deepEqual(tileNames(ui), guestOrder);

  await press(ui, next, ' ');
  await press(ui, next, 'ArrowRight');
  await press(ui, next, 'ArrowLeft');
  await press(ui, next, ' ');
  assert.equal(status(ui), 'Next-game projections back at position 2 of 4.');
  assert.equal(storage.getItem(HOME_PREFS_KEY), null);
  assert.equal(ui.role('switch')[0].attrs['aria-checked'], 'true');
  assert.deepEqual(sectionIds(ui), ['home-games', 'home-next-game', 'home-leaders']);
});

test('closing Customize while a section is held puts it back unsaved', async t => {
  const storage = storageFor(t);
  const ui = client(t);
  await ui.render(h(HomeRanked, { isLoggedIn: false, favourites: [], games: loading }));
  await ui.click(ui.button('Customize'));
  const games = tile(ui, 'Games');
  await press(ui, games, 'Enter');
  await press(ui, games, 'ArrowRight');
  await ui.click(ui.button('Customize'));
  await ui.click(ui.button('Customize'));
  assert.deepEqual(tileNames(ui), guestOrder);
  assert.equal(games.attrs['aria-pressed'], undefined);
  // The next Enter picks it up again rather than dropping it.
  await press(ui, games, 'Enter');
  assert.equal(status(ui), 'Games picked up, position 1 of 4.');
  assert.equal(storage.getItem(HOME_PREFS_KEY), null);
});

test('Reset and the switch put a held section back, so a later Enter cannot save the stale preview', async t => {
  const storage = storageFor(t);
  const ui = client(t);
  await ui.render(h(HomeRanked, { isLoggedIn: false, favourites: [], games: loading }));
  await ui.click(ui.button('Customize'));
  const games = tile(ui, 'Games');
  games.focus();
  await press(ui, games, 'Enter');
  await press(ui, games, 'ArrowRight');
  await ui.click(ui.button('Reset'));
  assert.deepEqual(tileNames(ui), guestOrder);
  assert.equal(games.attrs['aria-pressed'], undefined);
  assert.deepEqual(prefs(storage), { v: 2, personalized: true, opens: {} });
  await press(ui, games, 'Enter');
  assert.equal(status(ui), 'Games picked up, position 1 of 4.');

  await press(ui, games, 'ArrowRight');
  await ui.click(ui.role('switch')[0]);
  assert.deepEqual(tileNames(ui), guestOrder);
  assert.equal(games.attrs['aria-pressed'], undefined);
  assert.deepEqual(prefs(storage), { v: 2, personalized: false, opens: {} });
  await press(ui, games, 'Enter');
  assert.equal(status(ui), 'Games picked up, position 1 of 4.');
  assert.equal(prefs(storage).order, undefined);

  // A pointer drag in progress ends too, and its release is not a drop.
  await press(ui, games, 'Escape');
  const captured = layOutRow(ui);
  await pointer(ui, games, 'pointerdown', 45);
  await pointer(ui, games, 'pointermove', 160);
  assert.deepEqual(captured, [1]);
  assert.equal(tileNames(ui)[1], 'Games');
  await ui.click(ui.button('Reset'));
  assert.deepEqual(tileNames(ui), guestOrder);
  assert.equal(games.style.translate, '');
  await pointer(ui, games, 'pointerup', 160);
  assert.deepEqual(tileNames(ui), guestOrder);
  assert.equal(prefs(storage).order, undefined);
});

test('moving focus off a held section puts it back, so Escape elsewhere leaves nothing held', async t => {
  const storage = storageFor(t);
  const ui = client(t);
  await ui.render(h(HomeRanked, { isLoggedIn: false, favourites: [], games: loading }));
  await ui.click(ui.button('Customize'));
  const games = tile(ui, 'Games');
  const leaders = tile(ui, 'Season leaders');
  games.focus();
  await press(ui, games, 'Enter');
  await press(ui, games, 'ArrowRight');
  assert.equal(tileNames(ui)[1], 'Games');
  // Tab: the browser blurs the held tile (focusout) and focuses the next one.
  await ui.dispatch(games, 'focusout', { relatedTarget: leaders });
  leaders.focus();
  assert.deepEqual(tileNames(ui), guestOrder);
  assert.equal(games.attrs['aria-pressed'], undefined);
  assert.equal(status(ui), 'Games back at position 1 of 4.');
  assert.ok(focused(leaders), 'focus stays where the reader moved it');
  await press(ui, leaders, 'Escape');
  assert.deepEqual(tileNames(ui), guestOrder);
  // The tile now focused works on its own; nothing was saved.
  await press(ui, leaders, 'Enter');
  assert.equal(status(ui), 'Season leaders picked up, position 3 of 4.');
  assert.equal(storage.getItem(HOME_PREFS_KEY), null);
});

test('tiles that change place slide from where they are drawn, and an interrupted slide restarts from there', async t => {
  storageFor(t);
  const ui = client(t);
  await ui.render(h(HomeRanked, { isLoggedIn: false, favourites: [], games: loading }));
  layOutRow(ui);
  const runs = recordSlides(ui, false);
  await ui.click(ui.button('Customize'));
  assert.deepEqual(runs, [], 'opening the panel slides nothing');
  const games = tile(ui, 'Games');
  games.focus();
  await press(ui, games, 'Enter');
  assert.deepEqual(runs, [], 'picking up slides nothing');
  await press(ui, games, 'ArrowRight');
  assert.deepEqual(runs.map(run => run.name), ['Next-game projections item 100px 0px', 'Games item -100px 0px']);
  assert.deepEqual(runs[0].keyframes[1], { translate: '0 0' });
  assert.equal(runs[0].options.duration, 250);
  assert.match(runs[0].options.easing, /cubic-bezier/);

  // Reversed before the slides finish: each restarts from where it is drawn now, not from its last place.
  const [nextSlide, gamesSlide] = runs;
  tile(ui, 'Next-game projections').parentNode.animatedTranslate = '30px 0px';
  games.parentNode.animatedTranslate = '-40px 0px';
  await press(ui, games, 'ArrowLeft');
  assert.equal(nextSlide.playState, 'idle');
  assert.equal(gamesSlide.playState, 'idle');
  assert.deepEqual(runs.slice(2).map(run => run.name), ['Games item 60px 0px', 'Next-game projections item -70px 0px']);
});

test('after a resize reflows the grid, only the tiles that change place slide', async t => {
  storageFor(t);
  const observers = [];
  const saved = globalThis.ResizeObserver;
  globalThis.ResizeObserver = class {
    constructor(callback) { this.callback = callback; observers.push(this); }
    observe(target) { this.target = target; }
    disconnect() { observers.splice(observers.indexOf(this), 1); }
  };
  t.after(() => { globalThis.ResizeObserver = saved; });
  const ui = client(t);
  await ui.render(h(HomeRanked, { isLoggedIn: false, favourites: [], games: loading }));
  layOutRow(ui);
  const runs = recordSlides(ui, false);
  await ui.click(ui.button('Customize'));
  // One row becomes two columns, with no React commit in between.
  for (const el of tiles(ui)) {
    const item = el.parentNode;
    Object.defineProperty(item, 'offsetLeft', { configurable: true, get: () => (Number(item.style.order) % 2) * 100 });
    Object.defineProperty(item, 'offsetTop', { configurable: true, get: () => Math.floor(Number(item.style.order) / 2) * 60 });
  }
  // Other parts of Home may watch their own size; this one watches the tile grid.
  const grid = () => observers.filter(observer => observer.target?.attrs?.class === 'hm-drag-list');
  assert.equal(grid().length, 1);
  grid()[0].callback();
  const games = tile(ui, 'Games');
  games.focus();
  await press(ui, games, 'Enter');
  await press(ui, games, 'ArrowRight');
  assert.deepEqual(runs.map(run => run.name), ['Next-game projections item 100px 0px', 'Games item -100px 0px']);
  await ui.click(ui.button('Customize'));
  assert.equal(grid().length, 0, 'closing the panel stops watching');
});

test('a tile grabbed mid-slide stays where it is drawn, and a released tile glides into its place', async t => {
  storageFor(t);
  const ui = client(t);
  await ui.render(h(HomeRanked, { isLoggedIn: false, favourites: [], games: loading }));
  layOutRow(ui);
  const runs = recordSlides(ui, false);
  await ui.click(ui.button('Customize'));
  const games = tile(ui, 'Games');
  games.focus();
  await press(ui, games, 'Enter');
  await press(ui, games, 'ArrowRight');
  await press(ui, games, 'Enter');
  // The drop re-orders the DOM but not the drawing, so nothing new slides.
  assert.deepEqual(runs.map(run => run.name), ['Next-game projections item 100px 0px', 'Games item -100px 0px']);
  const gamesSlide = runs[1];

  // Grabbed while still 40px short of its place (drawn at 60): it stays under the pointer.
  games.parentNode.animatedTranslate = '-40px 0px';
  await pointer(ui, games, 'pointerdown', 105);
  await pointer(ui, games, 'pointermove', 120);
  assert.equal(gamesSlide.playState, 'idle');
  assert.equal(games.style.translate, '-25px 0px');
  assert.equal(tileNames(ui)[1], 'Games');
  await pointer(ui, games, 'pointermove', 260);
  assert.equal(tileNames(ui)[2], 'Games');
  assert.equal(games.style.translate, '15px 0px');
  // Season leaders slides out of the way; the held tile follows the pointer instead.
  assert.deepEqual(runs.slice(2).map(run => run.name), ['Season leaders item 100px 0px']);

  await pointer(ui, games, 'pointerup', 260);
  assert.equal(games.style.translate, '');
  assert.deepEqual(runs.slice(3).map(run => run.name), ['Games tile 15px 0px']);
  assert.equal(status(ui), 'Games moved to position 3 of 4.');
});

test('with reduced motion nothing slides or glides', async t => {
  storageFor(t);
  const ui = client(t);
  await ui.render(h(HomeRanked, { isLoggedIn: false, favourites: [], games: loading }));
  layOutRow(ui);
  const runs = recordSlides(ui, true);
  await ui.click(ui.button('Customize'));
  const games = tile(ui, 'Games');
  games.focus();
  await press(ui, games, 'Enter');
  await press(ui, games, 'ArrowRight');
  await press(ui, games, 'Enter');
  await pointer(ui, games, 'pointerdown', 145);
  await pointer(ui, games, 'pointermove', 260);
  await pointer(ui, games, 'pointerup', 260);
  assert.equal(status(ui), 'Games moved to position 3 of 4.');
  assert.deepEqual(runs, []);
});

test('dragging a tile with the mouse slides the others live and saves the order on release', async t => {
  const storage = storageFor(t);
  const ui = client(t);
  await ui.render(h(HomeRanked, { isLoggedIn: false, favourites: [], games: loading }));
  await ui.click(ui.button('Customize'));
  const captured = layOutRow(ui);
  const games = tile(ui, 'Games');

  await pointer(ui, games, 'pointerdown', 45);
  assert.deepEqual(captured, [1]);
  // A few pixels is still a press, not a drag.
  await pointer(ui, games, 'pointermove', 48);
  assert.equal(games.attrs['aria-pressed'], undefined);
  assert.deepEqual(tileNames(ui), guestOrder);
  // Past that it follows the pointer, and the others slide to show where it will land.
  await pointer(ui, games, 'pointermove', 160);
  assert.equal(games.attrs['aria-pressed'], 'true');
  assert.deepEqual(tileNames(ui), ['Next-game projections', 'Games', 'Season leaders', 'Season report card']);
  // 115px moved, its slot is 100px on: drawn 15px past it.
  assert.equal(games.style.translate, '15px 0px');
  await pointer(ui, games, 'pointermove', 260);
  assert.deepEqual(tileNames(ui), ['Next-game projections', 'Season leaders', 'Games', 'Season report card']);
  assert.equal(games.style.translate, '15px 0px');
  // Nothing is saved or applied to the sections until it is dropped.
  assert.equal(storage.getItem(HOME_PREFS_KEY), null);
  assert.deepEqual(sectionIds(ui), ['home-games', 'home-next-game', 'home-leaders']);

  await pointer(ui, games, 'pointerup', 260);
  assert.equal(status(ui), 'Games moved to position 3 of 4.');
  assert.deepEqual(sectionIds(ui), ['home-next-game', 'home-leaders', 'home-games']);
  // Favourites, not shown, keeps its place.
  assert.deepEqual(prefs(storage), { v: 2, personalized: false, opens: {}, order: ['nextGame', 'favourites', 'leaders', 'games', 'reportCard'] });
  assert.equal(games.attrs['aria-pressed'], undefined);
  assert.equal(games.style.translate, '');
  assert.equal(ui.role('switch')[0].attrs['aria-checked'], 'false');
  // Later moves after the drop do nothing.
  await pointer(ui, games, 'pointermove', 400);
  assert.deepEqual(tileNames(ui), ['Next-game projections', 'Season leaders', 'Games', 'Season report card']);
});

test('a click on a tile without moving does nothing', async t => {
  const storage = storageFor(t);
  const ui = client(t);
  await ui.render(h(HomeRanked, { isLoggedIn: false, favourites: [], games: loading }));
  await ui.click(ui.button('Customize'));
  layOutRow(ui);
  const leaders = tile(ui, 'Season leaders');
  await pointer(ui, leaders, 'pointerdown', 245);
  await pointer(ui, leaders, 'pointermove', 247);
  await pointer(ui, leaders, 'pointerup', 247);
  await ui.click(leaders);
  assert.deepEqual(tileNames(ui), guestOrder);
  assert.equal(leaders.attrs['aria-pressed'], undefined);
  assert.equal(status(ui), '');
  assert.equal(storage.getItem(HOME_PREFS_KEY), null);
});

test('a cancelled pointer or Escape during a drag restores the order and saves nothing', async t => {
  const storage = storageFor(t);
  const ui = client(t);
  await ui.render(h(HomeRanked, { isLoggedIn: false, favourites: [], games: loading }));
  await ui.click(ui.button('Customize'));
  layOutRow(ui);
  const report = tile(ui, 'Season report card');

  await pointer(ui, report, 'pointerdown', 345);
  await pointer(ui, report, 'pointermove', 40);
  assert.equal(tileNames(ui)[0], 'Season report card');
  await pointer(ui, report, 'pointercancel', 40);
  assert.deepEqual(tileNames(ui), guestOrder);
  assert.equal(status(ui), 'Season report card back at position 4 of 4.');
  assert.equal(report.style.translate, '');

  await pointer(ui, report, 'pointerdown', 345);
  await pointer(ui, report, 'pointermove', 140);
  assert.equal(tileNames(ui)[1], 'Season report card');
  await windowKey('Escape');
  assert.deepEqual(tileNames(ui), guestOrder);
  assert.equal(report.attrs['aria-pressed'], undefined);
  // The release that follows is not a drop.
  await pointer(ui, report, 'pointerup', 140);
  assert.deepEqual(tileNames(ui), guestOrder);
  assert.equal(storage.getItem(HOME_PREFS_KEY), null);
  assert.deepEqual(sectionIds(ui), ['home-games', 'home-next-game', 'home-leaders']);
});

test('on touch only the grip starts a drag, so swiping across the tiles still scrolls', async t => {
  const storage = storageFor(t);
  const ui = client(t);
  await ui.render(h(HomeRanked, { isLoggedIn: false, favourites: [], games: loading }));
  await ui.click(ui.button('Customize'));
  const captured = layOutRow(ui);
  const games = tile(ui, 'Games');
  const grip = games.all(el => el.attrs.class === 'hm-drag-grip')[0];

  await pointer(ui, games, 'pointerdown', 45, 'touch');
  await pointer(ui, games, 'pointermove', 245, 'touch');
  await pointer(ui, games, 'pointerup', 245, 'touch');
  assert.deepEqual(captured, []);
  assert.deepEqual(tileNames(ui), guestOrder);

  await pointer(ui, grip, 'pointerdown', 80, 'touch');
  await pointer(ui, grip, 'pointermove', 180, 'touch');
  assert.deepEqual(tileNames(ui), ['Next-game projections', 'Games', 'Season leaders', 'Season report card']);
  await pointer(ui, grip, 'pointerup', 180, 'touch');
  assert.deepEqual(captured, [1]);
  assert.deepEqual(prefs(storage).order, ['nextGame', 'favourites', 'games', 'leaders', 'reportCard']);
});

test('Reset drops a manual order, and positions count only the modules shown', async t => {
  const storage = storageFor(t, { [HOME_PREFS_KEY]: JSON.stringify({
    v: 2, personalized: false, opens: {}, order: ['reportCard', 'leaders', 'favourites', 'nextGame', 'games'],
  }) });
  const ui = client(t);
  await ui.render(h(HomeRanked, { isLoggedIn: false, favourites: [], games: loading }));
  assert.deepEqual(sectionIds(ui), ['home-leaders', 'home-next-game', 'home-games']);
  await ui.click(ui.button('Customize'));
  assert.equal(tile(ui, 'Your favourites'), undefined, 'no tile for a module that is not shown');
  const games = tile(ui, 'Games');
  await press(ui, games, 'Enter');
  await press(ui, games, 'ArrowUp');
  await press(ui, games, 'Enter');
  assert.ok(ui.role('status').some(el => el.textContent === 'Games moved to position 3 of 4.'));
  // Favourites keeps its place among the rest.
  assert.deepEqual(prefs(storage).order, ['reportCard', 'leaders', 'favourites', 'games', 'nextGame']);
  await ui.click(ui.button('Reset'));
  assert.deepEqual(prefs(storage), { v: 2, personalized: false, opens: {} });
  assert.deepEqual(sectionIds(ui), ['home-games', 'home-next-game', 'home-leaders']);
});

test('a manual order the browser would not save says so and still applies for the visit', async t => {
  const storage = storageFor(t);
  storage.setItem = () => { throw new Error('full'); };
  const ui = client(t);
  await ui.render(h(HomeRanked, { isLoggedIn: false, favourites: [], games: loading }));
  await ui.click(ui.button('Customize'));
  const games = tile(ui, 'Games');
  await press(ui, games, 'Enter');
  await press(ui, games, 'ArrowDown');
  await press(ui, games, 'Enter');
  assert.deepEqual(sectionIds(ui), ['home-next-game', 'home-games', 'home-leaders']);
  const message = ui.role('status').find(el => /moved to position/.test(el.textContent));
  assert.match(message.textContent, /^Games moved to position 2 of 4\. Your browser wouldn't save this/);
  assert.notEqual(message.attrs.class, 'visually-hidden');
});

test('Reset must not turn personalization back on after an in-memory opt-out', async t => {
  const storage = storageFor(t);
  storage.setItem = () => { throw new Error('Quota exceeded'); };
  const ui = client(t);
  await ui.render(h(HomeRanked, { isLoggedIn: false, favourites: [], games: loading }));
  await ui.click(ui.button('Customize'));
  await ui.click(ui.role('switch')[0]);
  assert.equal(ui.role('switch')[0].attrs['aria-checked'], 'false');
  await ui.click(ui.button('Reset'));
  assert.equal(ui.role('switch')[0].attrs['aria-checked'], 'false');
});

test('HomeRanked does not show saved players when explicitly signed out, even with stale props', t => {
  storageFor(t);
  const html = renderComponent(HomeRanked, { isLoggedIn: false, favourites: [saved], games: { ...loading, today: [] } });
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
