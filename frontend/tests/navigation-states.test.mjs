import assert from 'node:assert/strict';
import test from 'node:test';
import { act, createElement as h } from 'react';
import { client, router, storageFor } from './home-client-helpers.mjs';
import { loadFrontendModule } from './render-helpers.mjs';

const page = name => loadFrontendModule('src/pages/' + name + '.jsx').default;
const AppShell = loadFrontendModule('src/components/AppShell.jsx').default;

test('switching charts drops old content, ignores late answers and follows logout', async t => {
  const storage = storageFor(t, { authToken: 'member' });
  const ui = client(t);
  let navigate;
  function Chart() {
    navigate = router.useNavigate();
    return h(RecommendationChart);
  }
  const RecommendationChart = page('RecommendationChart');
  await ui.render(h(router.Routes, null, h(router.Route, { element: h(AppShell) },
    h(router.Route, { path: '/recommendations/:stat', element: h(Chart) }))), '/recommendations/PPG');
  const respond = stat => ui.requests.find(r => r.url.endsWith('/' + stat)).reply([
    { PLAYER_NAME: stat + ' Player', TEAM: 'TOR', POSITION: 'F' },
  ]);
  await respond('PPG');
  assert.match(ui.container.textContent, /PPG Player/);
  await act(async () => navigate('/recommendations/APG'));
  assert.doesNotMatch(ui.container.textContent, /PPG Player|Sign in to see/);
  await act(async () => navigate('/recommendations/RPG'));
  await respond('RPG');
  await respond('APG');
  assert.match(ui.container.textContent, /RPG Player/);
  assert.doesNotMatch(ui.container.textContent, /APG Player/);
  await act(async () => {
    storage.removeItem('authToken');
    globalThis.window.dispatchEvent(new Event('courtvision-auth'));
  });
  assert.match(ui.container.textContent, /Sign in to see/);
  assert.doesNotMatch(ui.container.textContent, /RPG Player/);
});

test('spotlight failures never publish example players as recommendations', async t => {
  storageFor(t, { authToken: 'member' });
  const ui = client(t);
  await ui.render(h(page('Recommendations')));
  const requests = ui.requests.filter(r => r.url.startsWith('/api/recommendations/'));
  assert.ok(requests.length > 1);
  await requests[0].fail(new Error('offline'));
  for (const request of requests.slice(1)) await request.reply({}, 500);
  assert.match(ui.container.textContent, /Spotlight recommendations are unavailable/);
  assert.equal(ui.container.all(el => el.attrs.class?.includes('spotlight-card')).length, 0);
});

test('a failed today request is retryable and distinct from a confirmed empty slate', async t => {
  const ui = client(t);
  t.mock.method(console, 'error', () => {});
  await ui.render(h(page('LiveGames')));
  const today = () => ui.requests.filter(r => r.url.endsWith('/games/today')).at(-1);
  await today().reply({}, 500);
  assert.match(ui.byId('lg-panel').textContent, /Couldn’t load/);
  assert.doesNotMatch(ui.container.textContent, /NO LIVE GAMES/);
  await ui.click(ui.button('Try again'));
  assert.doesNotMatch(ui.byId('lg-panel').textContent, /Couldn’t load|NO LIVE GAMES/);
  await today().reply({ games: [] });
  assert.match(ui.byId('lg-panel').textContent, /NO LIVE GAMES/);
});

test('season changes hide the old standings and a late success cannot erase a newer failure', async t => {
  const ui = client(t);
  const create = globalThis.document.createElement;
  globalThis.document.createElement = tag => Object.assign(create(tag), tag === 'select' ? { options: [] } : {});
  await ui.render(h(page('Standings')));
  const response = season => ({ season, seasons: [2027, 2026, 2025], east: [{ team: 'East' + season, tricode: 'TOR', rank: 1 }], west: [] });
  await ui.requests[0].reply(response(2027));
  assert.match(ui.container.textContent, /East2027/);
  const select = ui.byId('standings-season-select');
  const change = year => {
    select.value = String(year);
    return ui.dispatch(select, 'change');
  };
  await change(2026);
  assert.doesNotMatch(ui.container.textContent, /East2027/);
  await change(2025);
  await ui.requests[2].reply({}, 500);
  await ui.requests[1].reply(response(2026));
  assert.match(ui.container.textContent, /Failed to fetch standings/);
  assert.doesNotMatch(ui.container.textContent, /East202[67]/);
  await change(2027);
  await ui.requests[3].reply(response(2027));
  assert.match(ui.container.textContent, /East2027/);
});

test('game picks hide old rows immediately and ignore a superseded date even if it resolves', async t => {
  storageFor(t, { authToken: 'member' });
  const ui = client(t);
  await ui.render(h(page('GameRecommendations')));
  const dates = ['2027-02-01', '2027-02-02', '2027-02-03'];
  const picks = index => ({
    date: dates[index], slate_dates: dates,
    recommendations: { over: { pts: [{
      id: index + 1, name: 'Pick' + index, team: 'TOR', opponent: 'BOS', predicted_pts: 22, last10_pts: 15,
    }] } },
  });
  await ui.requests[0].reply(picks(0));
  assert.match(ui.container.textContent, /Pick0/);
  await ui.click(ui.byId('gr-day-tab-' + dates[1]));
  assert.doesNotMatch(ui.container.textContent, /Pick0|not available|Sign in/);
  await ui.click(ui.byId('gr-day-tab-' + dates[2]));
  await ui.requests[2].reply(picks(2));
  await ui.requests[1].reply(picks(1));
  assert.match(ui.container.textContent, /Pick2/);
  assert.doesNotMatch(ui.container.textContent, /Pick0|Pick1/);
});

test('server sorting hides the prior page and ignores an out-of-order response', async t => {
  storageFor(t);
  const ui = client(t);
  const create = globalThis.document.createElement;
  globalThis.document.createElement = tag => Object.assign(create(tag), tag === 'select' ? { options: [] } : {});
  globalThis.getComputedStyle = globalThis.window.getComputedStyle;
  t.after(() => { delete globalThis.getComputedStyle; });
  await ui.render(h(page('Stats')));
  const rows = name => ({ players: [{ id: 17, name, team: 'TOR', stats: { ppg_last: 22 } }], pagination: { total_pages: 2, total: 125 } });
  const loads = () => ui.requests.filter(request => request.url.startsWith('/api/players?'));
  await loads()[0].reply(rows('First Player'));
  assert.match(ui.container.textContent, /First Player/);
  const sort = key => ui.click(ui.container.all(el => el.attrs.class?.startsWith('sort-btn') && el.textContent.startsWith(key))[0]);
  await sort('PPG');
  assert.doesNotMatch(ui.container.textContent, /First Player/);
  assert.match(ui.container.textContent, /Updating/);
  await sort('APG');
  assert.match(loads()[2].url, /sort_by=apg/);
  await loads()[2].reply(rows('Assist Leader'));
  await loads()[1].reply(rows('Scoring Leader'));
  assert.match(ui.container.textContent, /Assist Leader/);
  assert.doesNotMatch(ui.container.textContent, /First Player|Scoring Leader/);
});
