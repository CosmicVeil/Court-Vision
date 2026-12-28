import assert from 'node:assert/strict';
import test from 'node:test';
import { act, createElement as h } from 'react';
import { client } from './home-client-helpers.mjs';
import { loadFrontendModule } from './render-helpers.mjs';

const { default: useHomeGames } = loadFrontendModule('src/hooks/useHomeGames.js');
const { default: HomeGames } = loadFrontendModule('src/components/HomeGames.jsx');
const match = gameId => ({
  gameId, status: 1, gameTime: '2026-12-21T00:30:00Z',
  away: { tricode: 'TOR' }, home: { tricode: 'BOS' },
});
const today = '/api/games/today';
const upcoming = '/api/games/upcoming';
const best = '/api/stats/top-pra';

async function mountGames(t) {
  const ui = client(t);
  let state;
  const changed = t.mock.fn();
  function Games() {
    state = useHomeGames();
    return h(HomeGames, { games: state, favourites: [], onContentChange: changed });
  }
  await ui.render(h(Games));
  return {
    ...ui, changed, state: () => state,
    calls: url => ui.requests.filter(req => req.url === url),
    text: () => ui.byId('home-games').textContent,
  };
}

test('HTTP failure renders Retry, which restarts today without refetching weekly best', async t => {
  const ui = await mountGames(t);
  t.mock.method(console, 'error', () => {});
  assert.equal(ui.state().status, 'loading');
  assert.equal(ui.calls(today).length, 1);
  assert.equal(ui.calls(best).length, 1);
  await ui.calls(today)[0].reply({ games: [] }, 500);
  assert.equal(ui.state().today, null);
  assert.match(ui.text(), /Couldn't load games/);
  assert.equal(ui.calls(upcoming).length, 0);
  await ui.click(ui.button('Retry'));
  assert.equal(ui.state().status, 'loading');
  assert.doesNotMatch(ui.text(), /Retry|No games/);
  await ui.calls(today)[1].reply({ games: [match(42)] });
  assert.match(ui.text(), /Game details/);
  assert.equal(ui.calls(upcoming).length, 0);
  assert.equal(ui.calls(best).length, 1);
  await ui.calls(best)[0].reply({}, 503);
  assert.match(ui.text(), /Game details/);
  assert.doesNotMatch(ui.text(), /Couldn't load games/);
});

test('only a successful empty pair gets the empty note, weekly best loads independently', async t => {
  const ui = await mountGames(t);
  await ui.calls(best)[0].reply({ player: { name: 'Weekly Winner', pts: 40, reb: 10, ast: 7, pra: 57 } });
  assert.match(ui.text(), /Weekly Winner/);
  assert.equal(ui.changed.mock.callCount(), 1);
  assert.equal(ui.calls(upcoming).length, 0);
  await ui.calls(today)[0].reply({ games: [] });
  assert.equal(ui.calls(upcoming).length, 1);
  assert.doesNotMatch(ui.text(), /No games/);
  await ui.calls(upcoming)[0].reply({ games: [] });
  assert.equal(ui.state().status, 'empty');
  assert.match(ui.text(), /No games on the schedule/);
  assert.doesNotMatch(ui.text(), /Retry|Couldn't load/);
});

test('failed upcoming retains a successful empty today, then retry can show Next games', async t => {
  const ui = await mountGames(t);
  t.mock.method(console, 'error', () => {});
  await ui.calls(today)[0].reply({ games: [] });
  await ui.calls(upcoming)[0].fail(new Error('offline'));
  assert.deepEqual(ui.state().today, []);
  assert.match(ui.text(), /Couldn't load games/);
  await ui.click(ui.button('Retry'));
  await ui.calls(today)[1].reply({ games: [] });
  await ui.calls(upcoming)[1].reply({ games: [match(55)] });
  assert.match(ui.text(), /Next games.*No games today.*Game details/);
  assert.doesNotMatch(ui.text(), /Retry/);
});

test('late today and upcoming answers cannot overwrite a newer retry, even if abort is ignored', async t => {
  const ui = await mountGames(t);
  const first = ui.calls(today)[0];
  await act(async () => { ui.state().retry(); });
  assert.ok(first.signal.aborted);
  await ui.calls(today)[1].reply({ games: [] });
  const second = ui.calls(upcoming)[0];
  await act(async () => { ui.state().retry(); });
  assert.ok(second.signal.aborted);
  await ui.calls(today)[2].reply({ games: [match('latest')] });
  await second.reply({ games: [match('stale')] });
  await first.fail(new Error('late failure'));
  assert.equal(ui.state().status, 'today');
  assert.deepEqual(ui.state().games, [match('latest')]);
  assert.deepEqual(ui.container.all(el => el.attrs.href?.startsWith('/games/')).map(el => el.attrs.href),
    ['/games/latest']);
});

test('unmount aborts both requests and suppresses late weekly notifications', async t => {
  const ui = await mountGames(t);
  await ui.render(null);
  assert.ok(ui.calls(today)[0].signal.aborted);
  assert.ok(ui.calls(best)[0].signal.aborted);
  await ui.calls(best)[0].reply({ player: { name: 'Too late' } });
  assert.equal(ui.changed.mock.callCount(), 0);
});

test("this week's best line repeated during an outage says it may be out of date", async t => {
  const line = { player_id: 1, name: 'Best Player', team: 'LAL', position: 'G', pts: 30, reb: 10, ast: 10, pra: 50, opponent: 'BOS', game_date: '2026-12-27' };
  const ui = await mountGames(t);
  await ui.calls(best)[0].reply({ player: line, stale: true });
  assert.match(ui.text(), /Best Player.*may be out of date/);
});

test("a fresh best line carries no out-of-date note", async t => {
  const ui = await mountGames(t);
  await ui.calls(best)[0].reply({ player: { name: 'Best Player', pts: 30, reb: 10, ast: 10, pra: 50 } });
  assert.match(ui.text(), /Best Player/);
  assert.doesNotMatch(ui.text(), /out of date/);
});
