// The Games page must tell a failed request apart from a day without games.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement as h } from 'react';
import { client } from './home-client-helpers.mjs';
import { loadFrontendModule } from './render-helpers.mjs';

const { default: LiveGames } = loadFrontendModule('src/pages/LiveGames.jsx');
const TODAY = '/api/games/today';
const UPCOMING = '/api/games/upcoming?page=';
const PAST = '/api/games/past?page=';
const RETRY = '↻TRY AGAIN';
const NO_GAMES = /NO LIVE GAMES SCHEDULED TODAY/;
const NOT_LOADED = /COULDN'T LOAD TODAY'S GAMES/;

const match = (gameId, home = 'BOS') => ({
  gameId, status: 1, statusText: '7:30 PM ET',
  away: { tricode: 'TOR', name: 'Raptors' }, home: { tricode: home, name: home },
});
const page = (number, gameId) => ({ games: [match(gameId, gameId)], count: 45, total_pages: 3, page: number });

async function mountPage(t) {
  t.mock.timers.enable({ apis: ['setInterval'] });
  t.mock.method(console, 'error', () => {});
  const ui = client(t);
  await ui.render(h(LiveGames));
  const calls = url => ui.requests.filter(request => request.url === url);
  return {
    ...ui, calls,
    last: url => calls(url).at(-1),
    text: () => ui.byId('lg-panel').textContent,
    stats: () => ui.container.all(el => el.tagName === 'DD').map(el => el.textContent),
    stale: () => 'data-open' in ui.container.all(el => el.attrs.class === 'stale-notice')[0].attrs,
    openTab: id => ui.click(ui.byId(`lg-tab-${id}`)),
    syncAgain: () => t.mock.timers.tick(30000),
  };
}

test('a failed first request shows an error with a retry, never "no games"', async t => {
  const ui = await mountPage(t);
  await ui.last(TODAY).reply({ error: 'Failed to fetch games', games: [] }, 500);
  assert.match(ui.text(), NOT_LOADED);
  assert.doesNotMatch(ui.text(), NO_GAMES);
  // The counts stay unknown instead of claiming zero games.
  assert.deepEqual(ui.stats().slice(0, 2), ['–', '–']);
  assert.equal(ui.stale(), false);

  // The error stays up while the retry runs, then gives way to the games.
  await ui.click(ui.button(RETRY));
  assert.equal(ui.calls(TODAY).length, 2);
  assert.match(ui.text(), NOT_LOADED);
  await ui.last(TODAY).reply({ games: [match('1')], stale: false });
  assert.doesNotMatch(ui.text(), NOT_LOADED);
  assert.equal(ui.stats()[1], '1');
});

test('a network failure and an unexpected body are outages too', async t => {
  const ui = await mountPage(t);
  await ui.last(TODAY).fail(new TypeError('Failed to fetch'));
  assert.match(ui.text(), NOT_LOADED);
  await ui.click(ui.button(RETRY));
  await ui.last(TODAY).reply({});
  assert.match(ui.text(), NOT_LOADED);
});

test('a day without games keeps its own message', async t => {
  const ui = await mountPage(t);
  await ui.last(TODAY).reply({ games: [], stale: false });
  assert.match(ui.text(), NO_GAMES);
  assert.equal(ui.button(RETRY), undefined);
  assert.equal(ui.stats()[1], '0');
  assert.equal(ui.stale(), false);
});

test('games that loaded stay up through a later failure, marked as maybe out of date', async t => {
  const ui = await mountPage(t);
  await ui.last(TODAY).reply({ games: [match('1')], stale: false });
  assert.equal(ui.stale(), false);

  ui.syncAgain();
  await ui.last(TODAY).reply({}, 500);
  assert.equal(ui.stale(), true);
  assert.equal(ui.stats()[1], '1');
  assert.doesNotMatch(ui.text(), NOT_LOADED);

  ui.syncAgain();
  await ui.last(TODAY).reply({ games: [match('1')], stale: false });
  assert.equal(ui.stale(), false);
});

test("the API repeating its last scores is marked stale and keeps the scores' own time", async t => {
  const ui = await mountPage(t);
  const updatedAt = '2026-12-28T01:15:00+00:00';
  await ui.last(TODAY).reply({ games: [match('1')], stale: true, updated_at: updatedAt });
  assert.equal(ui.stale(), true);
  assert.equal(ui.stats()[3], new Date(updatedAt).toLocaleTimeString());
});

test('a slow failure that arrives after a newer answer is ignored', async t => {
  const ui = await mountPage(t);
  const slow = ui.last(TODAY);
  ui.syncAgain();
  await ui.last(TODAY).reply({ games: [match('1')], stale: false });
  await slow.reply({}, 500);
  assert.equal(ui.stale(), false);
  assert.equal(ui.stats()[1], '1');
});

for (const [id, url, title] of [['upcoming', UPCOMING, /COULDN'T LOAD UPCOMING GAMES/], ['past', PAST, /COULDN'T LOAD PAST GAMES/]]) {
  test(`${id} games: a failed page shows an error, keeps the pager and can be retried`, async t => {
    const ui = await mountPage(t);
    await ui.openTab(id);
    await ui.last(`${url}1`).reply({}, 503);
    assert.match(ui.text(), title);
    await ui.click(ui.button(RETRY));
    assert.equal(ui.calls(`${url}1`).length, 2);
    await ui.last(`${url}1`).reply(page(1, 'FIRST'));
    assert.match(ui.text(), /FIRST/);

    await ui.click(ui.button('Next →'));
    await ui.last(`${url}2`).reply({}, 503);
    assert.match(ui.text(), title);
    assert.doesNotMatch(ui.text(), /FIRST/, "page 1's games must not pass for page 2's");
    // Page 1 is still in memory, so going back shows it at once.
    await ui.click(ui.button('← Previous'));
    assert.match(ui.text(), /FIRST/);
    assert.doesNotMatch(ui.text(), title);
  });
}
