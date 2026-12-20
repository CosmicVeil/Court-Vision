// Home's ranked group: which modules it holds, how often each one's area was opened on this device,
// and the order that gives. A plain rule, not a model. Only calendar dates are stored, in
// localStorage, and nothing is sent anywhere.
export const HOME_PREFS_KEY = 'courtvision-home';
// The default order.
export const RANKED_MODULES = ['favourites', 'nextGame', 'leaders'];

const VERSION = 1;
const WINDOW_DAYS = 14;
const LEAD_DAYS = 3;
const DAY_MS = 24 * 60 * 60 * 1000;

// The module a page belongs to, or null. Matched like React Router: any case, trailing slash ignored.
export function getModuleForPath(pathname) {
  const path = (pathname || '').toLowerCase().replace(/\/+$/, '');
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
  .map(id => [id, recentDays(opens?.[id], today)])
  .filter(([, days]) => days.length > 0));

// Reading window.localStorage itself throws when the browser blocks it.
function browserStorage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

// Set when the switch or Reset could not be saved, and to which storage. It holds until a later write
// works or the page is closed, so an opt-out counts for the visit even when it can't be saved.
// `personalized` is undefined after Reset alone, which says nothing about the switch: the stored one,
// which another tab can change, still counts. Visits are never kept here, because nobody chose them.
let unsaved = null;

const getUnsaved = storage => (unsaved?.storage === storage ? unsaved : null);

export const areHomePrefsSaved = () => unsaved === null;

function readStoredPrefs(storage, today) {
  const defaults = { personalized: true, opens: {} };
  try {
    const raw = storage.getItem(HOME_PREFS_KEY);
    const saved = JSON.parse(raw);
    if (saved?.v !== VERSION) return defaults;
    const { personalized } = saved;
    const prefs = typeof personalized !== 'boolean' ? defaults
      : { personalized, opens: personalized ? pruneOpens(saved.opens, today) : {} };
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
  // No history: switching off and Reset both forget it.
  return waiting ? { personalized: waiting.personalized ?? stored.personalized, opens: {} } : stored;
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

// Switching off also forgets the history.
export function setHomePersonalized(personalized, { storage = browserStorage(), today = localDay() } = {}) {
  const prefs = { personalized, opens: personalized ? readHomePrefs({ storage, today }).opens : {} };
  if (!savePrefs(storage, prefs)) unsaved = { storage, personalized };
  return prefs;
}

// A switch choice still waiting to be saved, or undefined.
export const getUnsavedChoice = (storage = browserStorage()) => getUnsaved(storage)?.personalized;

// Forgets the history only. The switch stays as stored, which may be another tab's newer choice, unless
// `personalized` is this tab's own unsaved one.
export function resetHomeHistory({ personalized, storage = browserStorage(), today = localDay() } = {}) {
  const prefs = { personalized: personalized ?? readStoredPrefs(storage, today).personalized, opens: {} };
  if (!savePrefs(storage, prefs)) unsaved = { storage, personalized };
  return prefs;
}

// Each module in default order climbs past the one above it only while it leads that one by
// LEAD_DAYS, so small differences and ties never reorder anything.
export function rankModules(modules, opens = {}) {
  const count = id => opens?.[id]?.length ?? 0;
  const order = [];
  for (const id of modules) {
    let at = order.length;
    while (at > 0 && count(id) - count(order[at - 1]) >= LEAD_DAYS) at -= 1;
    order.splice(at, 0, id);
  }
  return order;
}

// The module that explains a changed order: the first one now sitting above its default place.
export function getMovedModule(modules, order) {
  const index = order.findIndex((id, at) => modules.indexOf(id) > at);
  return index < 0 ? null : { id: order[index], isFirst: index === 0 };
}
