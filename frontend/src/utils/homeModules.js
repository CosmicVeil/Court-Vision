// Home's ranked group: which modules it holds, how often each one's area was opened on this device,
// and the order that gives. A plain rule, not a model. Only calendar dates are stored, in
// localStorage, and nothing is sent anywhere.
export const HOME_PREFS_KEY = 'courtvision-home';
// The default order.
export const RANKED_MODULES = ['games', 'favourites', 'nextGame', 'leaders', 'reportCard'];
// No page of its own, so nothing counts as opening it and it never climbs on visits.
const PAGELESS = ['reportCard'];

// Version 2 added the manual `order`; version 1 is still read.
const VERSION = 2;
const WINDOW_DAYS = 14;
const LEAD_DAYS = 3;
const DAY_MS = 24 * 60 * 60 * 1000;

// The module a page belongs to, or null. Matched like React Router: any case, trailing slash ignored.
export function getModuleForPath(pathname) {
  const path = (pathname || '').toLowerCase().replace(/\/+$/, '');
  if (path === '/games' || path.startsWith('/games/')) return 'games';
  if (path === '/predictions/games' || path === '/recommendations/games') return 'nextGame';
  if (path === '/predictions' || path === '/recommendations' || path.startsWith('/recommendations/')) return 'leaders';
  return path === '/favourites' ? 'favourites' : null;
}

// The reader's own calendar day, "YYYY-MM-DD".
export function localDay(now = new Date()) {
  const pad = value => String(value).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

const dayNumber = value => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(typeof value === 'string' ? value : '');
  if (!match) return NaN;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  // Date.UTC rolls February 30 over to March 1; such a date was never a real day.
  return date.toISOString().slice(0, 10) === value ? date.getTime() / DAY_MS : NaN;
};

// Distinct days inside the window, today included. Future dates (a changed clock) go too.
function recentDays(days, today) {
  const isRecent = day => {
    const age = dayNumber(today) - dayNumber(day);
    return age >= 0 && age < WINDOW_DAYS;
  };
  return Array.isArray(days) ? [...new Set(days)].filter(isRecent).sort() : [];
}

const pruneOpens = (opens, today) => Object.fromEntries(RANKED_MODULES
  .filter(id => !PAGELESS.includes(id))
  .map(id => [id, recentDays(opens?.[id], today)])
  .filter(([, days]) => days.length > 0));

// A stored manual order: distinct known modules, with any it lacks appended in default order.
// Undefined when there is none, null when it is corrupt.
function readOrder(order) {
  if (order === undefined) return undefined;
  const isValid = Array.isArray(order) && new Set(order).size === order.length
    && order.every(id => RANKED_MODULES.includes(id));
  return isValid ? [...order, ...RANKED_MODULES.filter(id => !order.includes(id))] : null;
}

// Reading window.localStorage itself throws when the browser blocks it.
function browserStorage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

// Set when the switch, Reset or a manual order could not be saved, and to which storage. It holds until
// a later write works or the page is closed, so an opt-out counts for the visit even when it can't be saved.
// `personalized` is undefined after Reset alone, which says nothing about the switch: the stored one,
// which another tab can change, still counts. `order` is only set by a manual order. Visits are never
// kept here, because nobody chose them.
let unsaved = null;

const getUnsaved = storage => (unsaved?.storage === storage ? unsaved : null);

export const areHomePrefsSaved = () => unsaved === null;

function readStoredPrefs(storage, today) {
  const defaults = { personalized: true, opens: {} };
  try {
    const raw = storage.getItem(HOME_PREFS_KEY);
    const saved = JSON.parse(raw);
    if (saved?.v !== VERSION && saved?.v !== 1) return defaults;
    const { personalized } = saved;
    // Version 1 had no manual order. With the switch on, the order is automatic.
    const order = saved.v === VERSION && personalized === false ? readOrder(saved.order) : undefined;
    const prefs = typeof personalized !== 'boolean' || order === null ? defaults
      : { personalized, opens: personalized ? pruneOpens(saved.opens, today) : {}, ...(order && { order }) };
    // Expired days leave the device as soon as they are noticed, not only on the next recorded visit.
    const clean = JSON.stringify({ v: VERSION, ...prefs });
    if (clean !== raw) writeItem(storage, clean);
    return prefs;
  } catch {
    return defaults;
  }
}

function writeItem(storage, value) {
  try {
    storage.setItem(HOME_PREFS_KEY, value);
    return true;
  } catch {
    return false;
  }
}

// Anything missing, corrupt, blocked or from another version reads as the defaults.
export function readHomePrefs({ storage = browserStorage(), today = localDay() } = {}) {
  const stored = readStoredPrefs(storage, today);
  const waiting = getUnsaved(storage);
  // No history: switching off, Reset and a manual order all forget it.
  return waiting
    ? { personalized: waiting.personalized ?? stored.personalized, opens: {}, ...(waiting.order && { order: waiting.order }) }
    : stored;
}

// Returns whether the browser stored them; anything that was waiting to be saved is then settled.
function savePrefs(storage, prefs) {
  const saved = writeItem(storage, JSON.stringify({ v: VERSION, ...prefs }));
  if (saved) unsaved = null;
  return saved;
}

// Counts a day once, however often the area is opened on it. Records nothing while switched off.
export function recordModuleOpen(pathname, { storage = browserStorage(), today = localDay() } = {}) {
  const id = getModuleForPath(pathname);
  if (!id) return;
  const prefs = readHomePrefs({ storage, today });
  if (!prefs.personalized || prefs.opens[id]?.includes(today)) return;
  savePrefs(storage, { ...prefs, opens: { ...prefs.opens, [id]: [...(prefs.opens[id] || []), today] } });
}

// Switching off also forgets the history. Either way a manual order is dropped.
export function setHomePersonalized(personalized, { storage = browserStorage(), today = localDay() } = {}) {
  const prefs = { personalized, opens: personalized ? readHomePrefs({ storage, today }).opens : {} };
  if (!savePrefs(storage, prefs)) unsaved = { storage, personalized };
  return prefs;
}

// A switch choice still waiting to be saved, or undefined.
export const getUnsavedChoice = (storage = browserStorage()) => getUnsaved(storage)?.personalized;

// A full order chosen by hand. It switches visit ordering off, so the page never moves on its own.
export function setHomeOrder(order, { storage = browserStorage() } = {}) {
  const prefs = { personalized: false, opens: {}, order };
  if (!savePrefs(storage, prefs)) unsaved = { storage, personalized: false, order };
  return prefs;
}

// Forgets the history and any manual order. The switch stays as stored, which may be another tab's newer choice, unless
// `personalized` is this tab's own unsaved one.
export function resetHomeHistory({ personalized, storage = browserStorage(), today = localDay() } = {}) {
  const prefs = { personalized: personalized ?? readStoredPrefs(storage, today).personalized, opens: {} };
  if (!savePrefs(storage, prefs)) unsaved = { storage, personalized };
  return prefs;
}

// Each module in default order climbs past the one above it only while it leads that one by
// LEAD_DAYS, so small differences and ties never reorder anything.
export function rankModules(modules, opens = {}) {
  const count = id => (PAGELESS.includes(id) ? 0 : opens?.[id]?.length ?? 0);
  const order = [];
  for (const id of modules) {
    let at = order.length;
    while (at > 0 && count(id) - count(order[at - 1]) >= LEAD_DAYS) at -= 1;
    order.splice(at, 0, id);
  }
  return order;
}

// The order shown: a manual one exactly as chosen, minus modules not available now; otherwise by visits.
export const getHomeOrder = (modules, prefs) => (prefs.order
  ? prefs.order.filter(id => modules.includes(id))
  : rankModules(modules, prefs.opens));

// The full order after placing a shown module at `toIndex` among the shown ones (past either end it stops
// at the end); the shown modules it passes slide one place. Modules not shown keep their place in `base`,
// the order they were last kept in.
export function placeModule(shown, id, toIndex, base = RANKED_MODULES) {
  const next = shown.filter(other => other !== id);
  if (next.length < shown.length) next.splice(Math.min(Math.max(toIndex, 0), next.length), 0, id);
  base.forEach((hidden, at) => { if (!shown.includes(hidden)) next.splice(at, 0, hidden); });
  return next;
}

// The full order after moving a shown module one place up (step -1) or down (1).
export const moveModule = (shown, id, step, base = RANKED_MODULES) => placeModule(shown, id, shown.indexOf(id) + step, base);

// The module that explains a changed order: the first one now sitting above its default place.
export function getMovedModule(modules, order) {
  const index = order.findIndex((id, at) => modules.indexOf(id) > at);
  return index < 0 ? null : { id: order[index], isFirst: index === 0 };
}
