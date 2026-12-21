// The order of Home's sections: how often each one's area was opened on this device, the order that
// gives, and the order a signed-in user chose instead, which always wins. A plain rule, not a model.
// Of visits only calendar dates are stored, in localStorage, per account, and never sent anywhere.
import { getAccountKey, getUser, isAuthenticated } from './auth.js';

export const HOME_PREFS_KEY = 'courtvision-home';
// What visits can reorder, in the default order.
export const RANKED_MODULES = ['favourites', 'nextGame', 'leaders'];
// What a signed-in user can reorder by hand, in the default order.
export const ACCOUNT_MODULES = ['games', ...RANKED_MODULES];
export const MODULE_TITLES = {
  games: 'Games', favourites: 'Your favourites', nextGame: 'Next-game projections', leaders: 'Season leaders',
};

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

// Whose history it is: an account key, or '' signed out. Null when someone is signed in but their stored
// record doesn't say who: they get the defaults and nothing is stored, rather than another person's history.
function currentOwner() {
  const user = getUser();
  return isAuthenticated() && !(user?.id ?? user?.email) ? null : getAccountKey(user);
}

// What each owner's switch or Reset could not save, and to which storage. It holds until a later write
// works or the page is closed, so an opt-out counts for the visit even when it can't be saved.
// `personalized` is undefined after Reset alone, which says nothing about the switch: the stored one,
// which another tab can change, still counts. Visits are never kept here, because nobody chose them.
const unsaved = new Map();

const getUnsaved = (storage, owner) => (unsaved.get(owner)?.storage === storage ? unsaved.get(owner) : null);

export const areHomePrefsSaved = (owner = currentOwner()) => !unsaved.has(owner);

const isDefault = prefs => prefs.personalized && Object.keys(prefs.opens).length === 0;

const cleanPrefs = (saved, today) => (typeof saved?.personalized !== 'boolean' ? { personalized: true, opens: {} }
  : { personalized: saved.personalized, opens: saved.personalized ? pruneOpens(saved.opens, today) : {} });

// The signed-out visitor's preferences sit at the top level, where they were before accounts had their own.
// An account with nothing worth keeping is left out.
const serialize = ({ guest, accounts }) => {
  const kept = Object.entries(accounts).filter(([, prefs]) => !isDefault(prefs));
  return JSON.stringify({ v: VERSION, ...guest, ...(kept.length > 0 && { accounts: Object.fromEntries(kept) }) });
};

// Everyone's preferences on this device. Cleaned together, so the days of an account that never comes
// back expire too.
function readStore(storage, today) {
  const empty = { guest: cleanPrefs(null), accounts: {} };
  try {
    const raw = storage.getItem(HOME_PREFS_KEY);
    const saved = JSON.parse(raw);
    if (saved?.v !== VERSION) return empty;
    const store = {
      guest: cleanPrefs(saved, today),
      accounts: Object.fromEntries(Object.entries(saved.accounts ?? {})
        .map(([owner, prefs]) => [owner, cleanPrefs(prefs, today)])),
    };
    // Expired days leave the device as soon as they are noticed, not only on the next recorded visit.
    const clean = serialize(store);
    if (clean !== raw) writeItem(storage, clean);
    return store;
  } catch {
    return empty;
  }
}

function readStoredPrefs(storage, today, owner) {
  const { guest, accounts } = readStore(storage, today);
  if (owner === '') return guest;
  return accounts[owner] ?? cleanPrefs(null);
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
export function readHomePrefs({ storage = browserStorage(), today = localDay(), owner = currentOwner() } = {}) {
  const stored = readStoredPrefs(storage, today, owner);
  const waiting = getUnsaved(storage, owner);
  // No history: switching off and Reset both forget it.
  return waiting ? { personalized: waiting.personalized ?? stored.personalized, opens: {} } : stored;
}

// Changes one owner's preferences and leaves everyone else's. Returns whether the browser stored them;
// anything of theirs that was waiting to be saved is then settled.
function savePrefs(storage, today, owner, prefs) {
  if (owner === null) return false;
  const { guest, accounts } = readStore(storage, today);
  const saved = writeItem(storage, serialize(owner === '' ? { guest: prefs, accounts }
    : { guest, accounts: { ...accounts, [owner]: prefs } }));
  if (saved) unsaved.delete(owner);
  return saved;
}

// Counts a day once, however often the area is opened on it. Records nothing while switched off.
export function recordModuleOpen(pathname, { storage = browserStorage(), today = localDay(), owner = currentOwner() } = {}) {
  const id = getModuleForPath(pathname);
  if (!id) return;
  const prefs = readHomePrefs({ storage, today, owner });
  if (!prefs.personalized || prefs.opens[id]?.includes(today)) return;
  savePrefs(storage, today, owner, { ...prefs, opens: { ...prefs.opens, [id]: [...(prefs.opens[id] || []), today] } });
}

// Switching off also forgets the history.
export function setHomePersonalized(personalized, { storage = browserStorage(), today = localDay(), owner = currentOwner() } = {}) {
  const prefs = { personalized, opens: personalized ? readHomePrefs({ storage, today, owner }).opens : {} };
  if (!savePrefs(storage, today, owner, prefs)) unsaved.set(owner, { storage, personalized });
  return prefs;
}

// A switch choice still waiting to be saved, or undefined.
export const getUnsavedChoice = (storage = browserStorage(), owner = currentOwner()) => getUnsaved(storage, owner)?.personalized;

// Forgets the history only. The switch stays as stored, which may be another tab's newer choice, unless
// `personalized` is this tab's own unsaved one.
export function resetHomeHistory({ personalized, storage = browserStorage(), today = localDay(), owner = currentOwner() } = {}) {
  const prefs = { personalized: personalized ?? readStoredPrefs(storage, today, owner).personalized, opens: {} };
  if (!savePrefs(storage, today, owner, prefs)) unsaved.set(owner, { storage, personalized });
  return prefs;
}

// Removes every trace of a deleted account from this device.
export function forgetHomeAccount(owner, { storage = browserStorage(), today = localDay() } = {}) {
  unsaved.delete(owner);
  const { guest, accounts } = readStore(storage, today);
  if (!Object.hasOwn(accounts, owner)) return;
  delete accounts[owner];
  writeItem(storage, serialize({ guest, accounts }));
}

// An order someone chose: every movable section exactly once. Anything else is null, meaning automatic.
// The server checks the same (backend/app/utils/home_order.py).
export const normalizeHomeOrder = order => (Array.isArray(order) && order.length === ACCOUNT_MODULES.length
  && ACCOUNT_MODULES.every(id => order.includes(id)) ? order : null);

// The signed-in user's own order, or null. It comes with the login answer and is kept on the stored user.
export const getHomeOrder = () => (isAuthenticated() ? normalizeHomeOrder(getUser()?.home_order) : null);

// The automatic order for an account. Games always leads: live scores matter now, whatever the habits say.
export const getAutomaticOrder = opens => ['games', ...rankModules(RANKED_MODULES, opens)];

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
