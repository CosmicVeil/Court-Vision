import assert from 'node:assert/strict';
import test from 'node:test';
import {
  HOME_PREFS_KEY, localDay, rankModules, readHomePrefs, recordModuleOpen, resetHomeHistory,
  setHomePersonalized,
} from '../src/utils/homeModules.js';
import { storageFor } from './home-client-helpers.mjs';

const today = '2024-03-05';
const defaults = { personalized: true, opens: {} };
const prefs = (t, opens, personalized = true) => storageFor(t, {
  [HOME_PREFS_KEY]: JSON.stringify({ v: 1, personalized, opens }),
});
const order = ['favourites', 'nextGame', 'leaders'];
const days = count => Array.from({ length: count }, (_, i) => localDay(new Date(2024, 2, 5 - i)));

test('ties stay stable even when two modules both clear the three-day margin', () => {
  const modules = Object.freeze([...order]);
  for (const base of [0, 1, 8, 11]) {
    for (const lead of [0, 1, 2, 3]) {
      const opens = { favourites: days(base), nextGame: days(base + lead), leaders: days(base + lead) };
      assert.deepEqual(rankModules(modules, opens), lead < 3 ? order : ['nextGame', 'leaders', 'favourites']);
    }
  }
  assert.deepEqual(rankModules(modules, { nextGame: days(3), leaders: days(6) }),
    ['leaders', 'nextGame', 'favourites']);
});

test('duplicate days cannot turn a two-day advantage into a promotion', t => {
  const storage = prefs(t, { leaders: [...days(2), ...days(2)] });
  assert.deepEqual(rankModules(order, readHomePrefs({ storage, today }).opens), order);
});

test('read and write keep ages 0–13, leap day and nothing in the future or outside the window', t => {
  const recent = ['2024-02-21', '2024-02-29', today];
  const storage = prefs(t, {
    leaders: ['2024-02-20', '2024-03-07', '2024-2-22', null, 42, {}, ...recent, today],
    favourites: ['2024-02-20'], other: [today],
  });
  assert.deepEqual(readHomePrefs({ storage, today }), { personalized: true, opens: { leaders: recent } });
  recordModuleOpen('/predictions/games', { storage, today: '2024-03-06' });
  assert.deepEqual(JSON.parse(storage.getItem(HOME_PREFS_KEY)), {
    v: 1, personalized: true,
    opens: { leaders: ['2024-02-29', today], nextGame: ['2024-03-06'] },
  });
});

test('an impossible calendar date cannot manufacture a third distinct day', t => {
  const storage = prefs(t, { leaders: ['2024-02-29', '2024-02-30', '2024-03-01'] });
  assert.deepEqual(rankModules(order, readHomePrefs({ storage, today }).opens), order);
});

test('reading preferences removes expired history from this device even without another recorded visit', t => {
  const storage = prefs(t, { nextGame: ['2024-02-20', today] });
  assert.deepEqual(readHomePrefs({ storage, today }).opens, { nextGame: [today] });
  assert.deepEqual(JSON.parse(storage.getItem(HOME_PREFS_KEY)).opens, { nextGame: [today] });
});

test('a corrupt preference flag falls back to defaults instead of applying its history', t => {
  const storage = prefs(t, { leaders: days(3) }, 'false');
  assert.deepEqual(readHomePrefs({ storage, today }), defaults);
});

test('blocked browser storage access degrades safely for every preference operation', t => {
  storageFor(t);
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() { throw new Error('blocked'); } });
  assert.deepEqual(readHomePrefs(), defaults);
  recordModuleOpen('/favourites');
  assert.deepEqual(setHomePersonalized(false), { personalized: false, opens: {} });
  assert.deepEqual(resetHomeHistory(), defaults);
});

test('reset while opted out stays off, and enabling cannot resurrect old history', t => {
  const storage = prefs(t, { favourites: days(5) }, false);
  const opts = { storage, today };
  assert.deepEqual(readHomePrefs(opts), { personalized: false, opens: {} });
  assert.deepEqual(resetHomeHistory(opts), { personalized: false, opens: {} });
  for (const path of ['/favourites', '/predictions/games', '/recommendations']) recordModuleOpen(path, opts);
  assert.deepEqual(JSON.parse(storage.getItem(HOME_PREFS_KEY)), { v: 1, personalized: false, opens: {} });
  assert.deepEqual(setHomePersonalized(true, opts), defaults);
  recordModuleOpen('/predictions', opts);
  assert.deepEqual(readHomePrefs(opts).opens, { leaders: [today] });
});
