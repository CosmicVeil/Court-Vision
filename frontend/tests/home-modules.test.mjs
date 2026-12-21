import assert from 'node:assert/strict';
import test from 'node:test';
import {
  HOME_PREFS_KEY, RANKED_MODULES, areHomePrefsSaved, getHomeOrder, getModuleForPath, getMovedModule, getUnsavedChoice, localDay,
  moveModule, placeModule, rankModules, readHomePrefs, recordModuleOpen, resetHomeHistory, setHomeOrder, setHomePersonalized,
} from '../src/utils/homeModules.js';

const today = '2026-12-20';
// The original three; these rules hold for any list of modules.
const THREE = ['favourites', 'nextGame', 'leaders'];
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
  assert.deepEqual(rankModules(THREE, {}), THREE);
  assert.deepEqual(rankModules(THREE, { nextGame: days(5), leaders: days(5), favourites: days(5) }), THREE);
  assert.deepEqual(rankModules(THREE, { leaders: days(2) }), THREE);
  assert.deepEqual(rankModules(THREE, { leaders: days(3) }), ['leaders', 'favourites', 'nextGame']);
  // Leads nextGame by 3 but favourites by only 1: it climbs one place.
  assert.deepEqual(rankModules(THREE, { favourites: days(3), nextGame: days(1), leaders: days(4) }),
    ['favourites', 'leaders', 'nextGame']);
  assert.deepEqual(rankModules(['nextGame', 'leaders'], { favourites: days(9) }), ['nextGame', 'leaders']);
});

test('all five modules rank by the same rule, from games first to the report card last', () => {
  assert.deepEqual(RANKED_MODULES, ['games', 'favourites', 'nextGame', 'leaders', 'reportCard']);
  assert.deepEqual(rankModules(RANKED_MODULES, {}), RANKED_MODULES);
  assert.deepEqual(rankModules(RANKED_MODULES, { leaders: days(3) }), ['leaders', 'games', 'favourites', 'nextGame', 'reportCard']);
  // nextGame leads games by exactly 3; leaders leads nextGame by 3 and everything else by more.
  assert.deepEqual(rankModules(RANKED_MODULES, { games: days(1), nextGame: days(4), leaders: days(7) }),
    ['leaders', 'nextGame', 'games', 'favourites', 'reportCard']);
  assert.deepEqual(rankModules(RANKED_MODULES, { games: days(9), favourites: days(7) }), RANKED_MODULES);
});

test('the report card has no page, so it never climbs on visits, but others climb past it', () => {
  assert.deepEqual(rankModules(RANKED_MODULES, { reportCard: days(14) }), RANKED_MODULES);
  assert.deepEqual(rankModules(['reportCard', 'leaders'], { reportCard: days(14), leaders: days(3) }), ['leaders', 'reportCard']);
  // Opens for it that somehow got stored are dropped on read.
  const storage = fakeStorage({ v: 2, personalized: true, opens: { reportCard: days(9), games: days(2) } });
  assert.deepEqual(readHomePrefs({ storage, today }), { personalized: true, opens: { games: days(2).sort() } });
});

test('the reason line names the module that moved, and nothing when none did', () => {
  assert.equal(getMovedModule(THREE, THREE), null);
  assert.deepEqual(getMovedModule(THREE, ['leaders', 'favourites', 'nextGame']), { id: 'leaders', isFirst: true });
  assert.deepEqual(getMovedModule(THREE, ['favourites', 'leaders', 'nextGame']), { id: 'leaders', isFirst: false });
});

test('paths map to the module they belong to', () => {
  const expected = {
    '/predictions/games': 'nextGame', '/recommendations/games': 'nextGame', '/Predictions/Games/': 'nextGame',
    '/predictions': 'leaders', '/recommendations': 'leaders', '/recommendations/pts': 'leaders',
    '/favourites': 'favourites', '/': null, '/players/2544': null,
    '/games': 'games', '/Games/': 'games', '/games/0022400001': 'games', '/games-archive': null, '/stats/games': null,
  };
  for (const [path, id] of Object.entries(expected)) assert.equal(getModuleForPath(path), id, path);
});

test('opening an area is stored as one date a day, pruned past 14 days', () => {
  const storage = fakeStorage({ v: 2, personalized: true, opens: { nextGame: ['2026-12-06', '2026-12-07', '2027-01-01', 'junk'] } });
  recordModuleOpen('/predictions/games', { storage, today });
  recordModuleOpen('/recommendations/games', { storage, today });
  recordModuleOpen('/stats', { storage, today });
  recordModuleOpen('/games/0022400001', { storage, today });
  recordModuleOpen('/games', { storage, today });
  assert.deepEqual(storage.saved(), { v: 2, personalized: true, opens: { nextGame: ['2026-12-07', '2026-12-20'], games: ['2026-12-20'] } });
});

const MANUAL = ['leaders', 'games', 'reportCard', 'favourites', 'nextGame'];

test('a manual order is saved whole, turns visit ordering off and is read back as it was', () => {
  const storage = fakeStorage({ v: 2, personalized: true, opens: { leaders: days(6) } });
  const manual = { personalized: false, opens: {}, order: MANUAL };
  assert.deepEqual(setHomeOrder(MANUAL, { storage, today }), manual);
  assert.deepEqual(storage.saved(), { v: 2, ...manual });
  assert.deepEqual(readHomePrefs({ storage, today }), manual);
  // Visits no longer count, so nothing on the page moves on its own.
  recordModuleOpen('/games', { storage, today });
  assert.deepEqual(storage.saved(), { v: 2, ...manual });
});

test('the shown order is exactly the manual one, skipping modules that are not available', () => {
  const available = ['games', 'nextGame', 'leaders', 'reportCard'];
  assert.deepEqual(getHomeOrder(available, { personalized: false, opens: {}, order: MANUAL }), ['leaders', 'games', 'reportCard', 'nextGame']);
  // Without a manual order the visit rule applies.
  assert.deepEqual(getHomeOrder(available, { personalized: true, opens: { leaders: days(3) } }), ['leaders', 'games', 'nextGame', 'reportCard']);
  assert.deepEqual(getHomeOrder(available, { personalized: false, opens: {} }), available);
});

test('moving a module swaps it with its shown neighbour and leaves hidden modules where they were', () => {
  const shown = ['games', 'nextGame', 'leaders', 'reportCard'];
  assert.deepEqual(moveModule(shown, 'nextGame', -1), ['nextGame', 'favourites', 'games', 'leaders', 'reportCard']);
  assert.deepEqual(moveModule(shown, 'leaders', 1), ['games', 'favourites', 'nextGame', 'reportCard', 'leaders']);
  assert.deepEqual(moveModule(['leaders', 'games', 'reportCard', 'nextGame'], 'games', 1, MANUAL),
    ['leaders', 'reportCard', 'games', 'favourites', 'nextGame']);
  // Past either end nothing moves.
  assert.deepEqual(moveModule(shown, 'games', -1), RANKED_MODULES);
  assert.deepEqual(moveModule(shown, 'reportCard', 1), RANKED_MODULES);
});

test('placing a module puts it at the index among the shown ones and slides the rest', () => {
  const shown = ['games', 'nextGame', 'leaders', 'reportCard'];
  // Later: the ones it passes move up one.
  assert.deepEqual(placeModule(shown, 'games', 2), ['nextGame', 'favourites', 'leaders', 'games', 'reportCard']);
  // Earlier: the ones it passes move down one.
  assert.deepEqual(placeModule(shown, 'reportCard', 0), ['reportCard', 'favourites', 'games', 'nextGame', 'leaders']);
  assert.deepEqual(placeModule(shown, 'leaders', 2), RANKED_MODULES);
});

test('placing past either end stops at the end, and an unknown module changes nothing', () => {
  const shown = ['games', 'nextGame', 'leaders', 'reportCard'];
  assert.deepEqual(placeModule(shown, 'nextGame', -3), ['nextGame', 'favourites', 'games', 'leaders', 'reportCard']);
  assert.deepEqual(placeModule(shown, 'nextGame', 9), ['games', 'favourites', 'leaders', 'reportCard', 'nextGame']);
  assert.deepEqual(placeModule(shown, 'favourites', 0), RANKED_MODULES);
});

test('placing keeps modules that are not shown at their place in the kept order', () => {
  // MANUAL with favourites hidden: favourites stays fourth whatever moves around it.
  const shown = ['leaders', 'games', 'reportCard', 'nextGame'];
  assert.deepEqual(placeModule(shown, 'nextGame', 0, MANUAL), ['nextGame', 'leaders', 'games', 'favourites', 'reportCard']);
  assert.deepEqual(placeModule(shown, 'leaders', 3, MANUAL), ['games', 'reportCard', 'nextGame', 'favourites', 'leaders']);
  // A base of just the shown modules gives only the shown order.
  assert.deepEqual(placeModule(shown, 'leaders', 1, shown), ['games', 'leaders', 'reportCard', 'nextGame']);
});

test('switching visit ordering back on drops the manual order', () => {
  const storage = fakeStorage({ v: 2, personalized: false, opens: {}, order: MANUAL });
  assert.deepEqual(setHomePersonalized(true, { storage, today }), { personalized: true, opens: {} });
  assert.deepEqual(storage.saved(), { v: 2, personalized: true, opens: {} });
  assert.deepEqual(getHomeOrder(RANKED_MODULES, readHomePrefs({ storage, today })), RANKED_MODULES);
});

test('reset drops the manual order and the history', () => {
  const storage = fakeStorage({ v: 2, personalized: false, opens: {}, order: MANUAL });
  assert.deepEqual(resetHomeHistory({ storage, today }), { personalized: false, opens: {} });
  assert.deepEqual(storage.saved(), { v: 2, personalized: false, opens: {} });
  assert.deepEqual(getHomeOrder(RANKED_MODULES, readHomePrefs({ storage, today })), RANKED_MODULES);
});

test('a manual order that could not be saved holds for the visit, and Reset still drops it', () => {
  const storage = fakeStorage({ v: 2, personalized: true, opens: { leaders: days(6) } });
  const write = storage.setItem;
  storage.setItem = () => { throw new Error('full'); };
  const options = { storage, today };
  setHomeOrder(MANUAL, options);
  assert.equal(areHomePrefsSaved(), false);
  assert.equal(getUnsavedChoice(storage), false);
  assert.deepEqual(readHomePrefs(options), { personalized: false, opens: {}, order: MANUAL });
  resetHomeHistory({ ...options, personalized: getUnsavedChoice(storage) });
  assert.deepEqual(readHomePrefs(options), { personalized: false, opens: {} });
  storage.setItem = write;
  setHomeOrder(MANUAL, options);
  assert.equal(areHomePrefsSaved(), true);
  assert.deepEqual(storage.saved(), { v: 2, personalized: false, opens: {}, order: MANUAL });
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
  const storage = fakeStorage({ v: 2, personalized: true, opens: { leaders: days(6) } });
  assert.deepEqual(setHomePersonalized(false, { storage, today }), { personalized: false, opens: {} });
  recordModuleOpen('/predictions', { storage, today });
  assert.deepEqual(storage.saved(), { v: 2, personalized: false, opens: {} });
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
  assert.deepEqual(storage.saved(), { v: 2, personalized: false, opens: {} });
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
  assert.deepEqual(stored(), { v: 2, personalized: false, opens: {} });

  // The same after a Reset that could not be saved: it said nothing about the switch.
  setHomePersonalized(true, options);
  storage.setItem = full;
  resetHomeHistory(options);
  optOutElsewhere();
  storage.setItem = setItem;
  recordModuleOpen('/favourites', options);
  assert.deepEqual(stored(), { v: 2, personalized: false, opens: {} });
  resetHomeHistory(options);
});
