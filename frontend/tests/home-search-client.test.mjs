import assert from 'node:assert/strict';
import test from 'node:test';
import { act, createElement as h } from 'react';
import { client } from './home-client-helpers.mjs';
import { loadFrontendModule } from './render-helpers.mjs';

const { default: PlayerSearch } = loadFrontendModule('src/components/PlayerSearch.jsx');
const james = { id: '2544', name: 'LeBron James' };
const curry = { id: 201939, name: 'Stephen Curry' };

async function search(t) {
  const ui = client(t);
  const selected = [];
  t.mock.timers.enable({ apis: ['setTimeout'] });
  await ui.render(h(PlayerSearch, { onSelect: player => selected.push(player) }));
  const input = ui.role('combobox')[0];
  return {
    ...ui, input, selected,
    key: key => ui.dispatch(input, 'keydown', { key }),
    async query(value) {
      await ui.type(input, value);
      await act(async () => { t.mock.timers.tick(300); });
      return ui.requests.at(-1);
    },
    announcement: () => ui.role('status')[0].textContent,
  };
}

test('search debounces, announces the count, and supports Escape, arrows and Enter', async t => {
  const ui = await search(t);
  await ui.query(' j ');
  assert.equal(ui.requests.length, 0);
  await ui.type(ui.input, 'ja');
  const req = await ui.query(' james ');
  assert.equal(ui.requests.length, 1);
  assert.equal(req.url, '/api/players/search-all?query=james');
  assert.equal(ui.announcement(), '');
  await req.reply({ players: [james, { id: 2, name: 'James Harden' }] });
  assert.match(ui.announcement(), /^2 players found/);
  assert.equal(ui.input.attrs['aria-controls'], ui.role('listbox')[0].attrs.id);
  await ui.key('ArrowUp');
  assert.equal(ui.input.attrs['aria-activedescendant'], ui.role('option')[1].attrs.id);
  await ui.key('Escape');
  await ui.key('Enter');
  assert.deepEqual(ui.selected, []);
  assert.equal(ui.input.attrs['aria-expanded'], 'false');
  await ui.key('ArrowDown');
  await ui.key('Enter');
  assert.deepEqual(ui.selected, [james]);
  assert.equal(ui.input.value, '');
});

test('a late response after a newer result cannot change the selection', async t => {
  const ui = await search(t);
  const old = await ui.query('james');
  const current = await ui.query('curry');
  assert.ok(old.signal.aborted);
  await current.reply({ players: [curry] });
  await old.reply({ players: [james] });
  assert.match(ui.announcement(), /^1 player found/);
  await ui.key('Enter');
  assert.deepEqual(ui.selected, [curry]);
});

test('arrows and Enter cannot select an old match while the new query is pending', async t => {
  const ui = await search(t);
  await (await ui.query('james')).reply({ players: [james] });
  await ui.query('curry');
  await ui.key('ArrowDown');
  await ui.key('Enter');
  assert.deepEqual(ui.selected, []);
});

test('a search failure is distinct from no matches and Escape survives a late response', async t => {
  const ui = await search(t);
  t.mock.method(console, 'error', () => {});
  await (await ui.query('xyz')).reply({ players: [] });
  assert.equal(ui.announcement(), 'No players found');
  await (await ui.query('jam')).reply({ players: [] }, 503);
  assert.equal(ui.announcement(), 'Search unavailable');
  const retry = await ui.query('james');
  await ui.key('Escape');
  await retry.reply({ players: [james] });
  assert.equal(ui.announcement(), '');
  assert.equal(ui.role('option').length, 0);
});
