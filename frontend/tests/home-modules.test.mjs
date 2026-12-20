import assert from 'node:assert/strict';
import test from 'node:test';
import {
  HOME_PREFS_KEY, RANKED_MODULES, areHomePrefsSaved, getModuleForPath, getMovedModule, localDay, rankModules, readHomePrefs,
  recordModuleOpen, resetHomeHistory, setHomePersonalized,
} from '../src/utils/homeModules.js';

const today = '2026-12-20';
const fakeStorage = value => {
  const data = new Map(value === undefined ? [] : [[HOME_PREFS_KEY, typeof value === 'string' ? value : JSON.stringify(value)]]);
  return {
    getItem: key => data.get(key) ?? null,
    setItem: (key, next) => data.set(key, next),
    saved: () => JSON.parse(data.get(HOME_PREFS_KEY) ?? 'null'),
  };
};
const days = count => Array.from({ length: count }, (_, i) => `2026-12-${20 - i}`);

test('a module moves up only with a lead of three days; ties and small leads keep the default order', () => {
  assert.deepEqual(rankModules(RANKED_MODULES, {}), RANKED_MODULES);
  assert.deepEqual(rankModules(RANKED_MODULES, { nextGame: days(5), leaders: days(5), favourites: days(5) }), RANKED_MODULES);
  assert.deepEqual(rankModules(RANKED_MODULES, { leaders: days(2) }), RANKED_MODULES);
  assert.deepEqual(rankModules(RANKED_MODULES, { leaders: days(3) }), ['leaders', 'favourites', 'nextGame']);
  // Leads nextGame by 3 but favourites by only 1: it climbs one place.
  assert.deepEqual(rankModules(RANKED_MODULES, { favourites: days(3), nextGame: days(1), leaders: days(4) }),
    ['favourites', 'leaders', 'nextGame']);
  assert.deepEqual(rankModules(['nextGame', 'leaders'], { favourites: days(9) }), ['nextGame', 'leaders']);
});

test('the reason line names the module that moved, and nothing when none did', () => {
  assert.equal(getMovedModule(RANKED_MODULES, RANKED_MODULES), null);
  assert.deepEqual(getMovedModule(RANKED_MODULES, ['leaders', 'favourites', 'nextGame']), { id: 'leaders', isFirst: true });
  assert.deepEqual(getMovedModule(RANKED_MODULES, ['favourites', 'leaders', 'nextGame']), { id: 'leaders', isFirst: false });
});

test('paths map to the module they belong to', () => {
  const expected = {
    '/predictions/games': 'nextGame', '/recommendations/games': 'nextGame', '/Predictions/Games/': 'nextGame',
    '/predictions': 'leaders', '/recommendations': 'leaders', '/recommendations/pts': 'leaders',
    '/favourites': 'favourites', '/': null, '/games': null, '/players/2544': null,
  };
  for (const [path, id] of Object.entries(expected)) assert.equal(getModuleForPath(path), id, path);
});

test('opening an area is stored as one date a day, pruned past 14 days', () => {
  const storage = fakeStorage({ v: 1, personalized: true, opens: { nextGame: ['2026-12-06', '2026-12-07', '2027-01-01', 'junk'] } });
  recordModuleOpen('/predictions/games', { storage, today });
  recordModuleOpen('/recommendations/games', { storage, today });
  recordModuleOpen('/stats', { storage, today });
  assert.deepEqual(storage.saved(), { v: 1, personalized: true, opens: { nextGame: ['2026-12-07', '2026-12-20'] } });
});

test('corrupt, old or blocked storage reads as the defaults and never throws', () => {
  const defaults = { personalized: true, opens: {} };
  const blocked = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };
  for (const storage of [null, blocked, ...['{', 'null', '[]', '"x"', { v: 0, opens: { leaders: days(5) } }].map(fakeStorage)]) {
    assert.deepEqual(readHomePrefs({ storage, today }), defaults);
  }
  assert.deepEqual(readHomePrefs({ storage: fakeStorage({ v: 1, opens: { leaders: 'x', nextGame: null } }), today }), defaults);
  assert.doesNotThrow(() => recordModuleOpen('/predictions', { storage: blocked, today }));
  assert.equal(setHomePersonalized(false, { storage: blocked, today }).personalized, false, 'the choice still applies on screen');
});

test('switching off clears the history and stops recording; switching on starts from nothing', () => {
  const storage = fakeStorage({ v: 1, personalized: true, opens: { leaders: days(6) } });
  assert.deepEqual(setHomePersonalized(false, { storage, today }), { personalized: false, opens: {} });
  recordModuleOpen('/predictions', { storage, today });
  assert.deepEqual(storage.saved(), { v: 1, personalized: false, opens: {} });
  assert.deepEqual(setHomePersonalized(true, { storage, today }), { personalized: true, opens: {} });
});

test('reset forgets the history and keeps the switch where it was', () => {
  const storage = fakeStorage({ v: 1, personalized: true, opens: { leaders: days(6) } });
  assert.deepEqual(resetHomeHistory({ storage, today }), { personalized: true, opens: {} });
  assert.deepEqual(storage.saved().opens, {});
});

test('days are the reader\'s own calendar days', () => {
  assert.equal(localDay(new Date(2026, 0, 5, 23, 59)), '2026-01-05');
});

test('an opt-out that could not be saved still holds for the visit, until a write works', () => {
  const storage = fakeStorage({ v: 1, personalized: true, opens: { leaders: days(6) } });
  const write = storage.setItem;
  storage.setItem = () => { throw new Error('full'); };
  const options = { storage, today };
  setHomePersonalized(false, options);
  assert.equal(areHomePrefsSaved(), false);
  assert.deepEqual(readHomePrefs(options), { personalized: false, opens: {} }, 'leaving Home and coming back');
  recordModuleOpen('/predictions', options);
  assert.deepEqual(readHomePrefs(options), { personalized: false, opens: {} }, 'and nothing is recorded');
  storage.setItem = write;
  setHomePersonalized(false, options);
  assert.equal(areHomePrefsSaved(), true);
  assert.deepEqual(storage.saved(), { v: 1, personalized: false, opens: {} });
});

test("a visit that could not be recorded never outlives another tab's opt-out", () => {
  const storage = fakeStorage({ v: 1, personalized: true, opens: { leaders: [today] } });
  const options = { storage, today };
  const { setItem } = storage;
  const optOutElsewhere = () => setItem.call(storage, HOME_PREFS_KEY, JSON.stringify({ v: 1, personalized: false, opens: {} }));
  const stored = () => JSON.parse(storage.getItem(HOME_PREFS_KEY));
  const full = () => { throw new Error('full'); };

  storage.setItem = full;
  recordModuleOpen('/predictions/games', options);
  assert.equal(areHomePrefsSaved(), true, 'nobody chose anything, so nothing is waiting to be saved');
  optOutElsewhere();
  storage.setItem = setItem;
  recordModuleOpen('/favourites', options);
  assert.deepEqual(stored(), { v: 1, personalized: false, opens: {} });

  // The same after a Reset that could not be saved: it said nothing about the switch.
  setHomePersonalized(true, options);
  storage.setItem = full;
  resetHomeHistory(options);
  optOutElsewhere();
  storage.setItem = setItem;
  recordModuleOpen('/favourites', options);
  assert.deepEqual(stored(), { v: 1, personalized: false, opens: {} });
  resetHomeHistory(options);
});
