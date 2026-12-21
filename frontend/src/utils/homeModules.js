// Home's ranked group: which modules it holds, how often each one's area was opened on this device,
// and the order that gives. A plain rule, not a model. Of visits only calendar dates are stored, in
// localStorage, separately for each account and for signed-out visits, and they are never sent anywhere.
// An order chosen by hand is kept on this device when signed out, and on the account when signed in
// (stored user `home_order`, saved by HomeRanked with PUT /api/profile/home-order).
import { getAccountKey, getUser, isAuthenticated, setHomeOrder as storeAccountOrder } from './auth.js';

export const HOME_PREFS_KEY = 'courtvision-home';
// The default order.
export const RANKED_MODULES = ['games', 'favourites', 'nextGame', 'leaders', 'reportCard'];
// No page of its own, so nothing counts as opening it and it never climbs on visits.
const PAGELESS = ['reportCard'];

// Version 2 added the manual `order` and `accounts`; version 1 is still read.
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

// Whose history it is: an account key, or '' signed out. Null when someone is signed in but their stored
// record doesn't say who: they get the defaults and nothing is stored, rather than another person's history.
function currentOwner() {
  const user = getUser();
  return isAuthenticated() && !(user?.id ?? user?.email) ? null : getAccountKey(user);
}

// What each owner's switch, Reset or manual order could not save, and to which storage. It holds until a
// later write works or the page is closed, so an opt-out counts for the visit even when it can't be saved.
// `personalized` is undefined after Reset alone, which says nothing about the switch: the stored one,
// which another tab can change, still counts. `order` is only set by a signed-out manual order. Visits are
// never kept here, because nobody chose them.
const unsaved = new Map();

const getUnsaved = (storage, owner) => (unsaved.get(owner)?.storage === storage ? unsaved.get(owner) : null);

export const areHomePrefsSaved = (owner = currentOwner()) => !unsaved.has(owner);

const DEFAULTS = { personalized: true, opens: {} };
const isDefault = prefs => prefs.personalized && Object.keys(prefs.opens).length === 0;

// One owner's switch and days. Only the signed-out visitor keeps an order here; an account's is on the account.
function cleanPrefs(saved, today, withOrder) {
  const { personalized } = saved ?? {};
  if (typeof personalized !== 'boolean') return DEFAULTS;
  // With the switch on, the order is automatic.
  const order = withOrder && personalized === false ? readOrder(saved.order) : undefined;
  if (order === null) return DEFAULTS;
  return { personalized, opens: personalized ? pruneOpens(saved.opens, today) : {}, ...(order && { order }) };
}

// The signed-out visitor's preferences sit at the top level, where they were before accounts had their own.
// An account with nothing worth keeping is left out.
const serialize = ({ guest, accounts }) => {
  const kept = Object.entries(accounts).filter(([, prefs]) => !isDefault(prefs));
  return JSON.stringify({ v: VERSION, ...guest, ...(kept.length > 0 && { accounts: Object.fromEntries(kept) }) });
};

// Everyone's preferences on this device. Cleaned together, so the days of an account that never comes
// back expire too. Version 1 had no manual order and no accounts.
function readStore(storage, today) {
  const empty = { guest: DEFAULTS, accounts: {} };
  try {
    const raw = storage.getItem(HOME_PREFS_KEY);
    const saved = JSON.parse(raw);
    if (saved?.v !== VERSION && saved?.v !== 1) return empty;
    const accounts = saved.v === VERSION && saved.accounts && typeof saved.accounts === 'object' ? saved.accounts : {};
    const store = {
      guest: cleanPrefs(saved, today, saved.v === VERSION),
      accounts: Object.fromEntries(Object.entries(accounts).map(([owner, prefs]) => [owner, cleanPrefs(prefs, today, false)])),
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
  return (owner !== null && accounts[owner]) || DEFAULTS;
}

function writeItem(storage, value) {
  try {
    storage.setItem(HOME_PREFS_KEY, value);
    return true;
  } catch {
    return false;
  }
}

// An order chosen on the account: every module exactly once. Anything else is null, meaning automatic.
// The server checks the same (backend/app/utils/home_order.py).
export const normalizeHomeOrder = order => (Array.isArray(order) && order.length === RANKED_MODULES.length
  && RANKED_MODULES.every(id => order.includes(id)) ? order : null);

// The signed-in user's own order, or null. It comes with the login answer and is kept on the stored user.
export const getAccountOrder = () => (isAuthenticated() ? normalizeHomeOrder(getUser()?.home_order) : null);

// Clears the signed-in account's order from its stored user (HomeRanked tells the server).
const dropAccountOrder = owner => {
  if (owner && owner === currentOwner() && getAccountOrder()) storeAccountOrder(null);
};

// Anything missing, corrupt, blocked or from another version reads as the defaults. An account's own order
// wins over its visits, which are kept underneath for when it goes back to automatic.
export function readHomePrefs({ storage = browserStorage(), today = localDay(), owner = currentOwner(), accountOrder } = {}) {
  const order = owner ? (accountOrder !== undefined ? accountOrder : owner === currentOwner() ? getAccountOrder() : null) : null;
  if (order) return { personalized: false, opens: {}, order };
  const stored = readStoredPrefs(storage, today, owner);
  const waiting = getUnsaved(storage, owner);
  // No history: switching off, Reset and a manual order all forget it.
  return waiting
    ? { personalized: waiting.personalized ?? stored.personalized, opens: {}, ...(waiting.order && { order: waiting.order }) }
    : stored;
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
  // Underneath any account order, so the visits are there when the switch goes back on.
  const prefs = readHomePrefs({ storage, today, owner, accountOrder: null });
  if (!prefs.personalized || prefs.opens[id]?.includes(today)) return;
  savePrefs(storage, today, owner, { ...prefs, opens: { ...prefs.opens, [id]: [...(prefs.opens[id] || []), today] } });
}

// Switching off also forgets the history. Either way a manual order is dropped, the account's included.
export function setHomePersonalized(personalized, { storage = browserStorage(), today = localDay(), owner = currentOwner() } = {}) {
  dropAccountOrder(owner);
  const prefs = { personalized, opens: personalized ? readHomePrefs({ storage, today, owner, accountOrder: null }).opens : {} };
  if (!savePrefs(storage, today, owner, prefs)) unsaved.set(owner, { storage, personalized });
  return prefs;
}

// A switch choice still waiting to be saved, or undefined.
export const getUnsavedChoice = (storage = browserStorage(), owner = currentOwner()) => getUnsaved(storage, owner)?.personalized;

// A full order chosen by hand, so the page never moves on its own. Signed out it switches visit ordering
// off on this device. Signed in it goes on the account's stored user (HomeRanked saves it to the server),
// and the account's visits stay underneath for when the switch goes back on.
export function setHomeOrder(order, { storage = browserStorage(), today = localDay(), owner = currentOwner() } = {}) {
  const prefs = { personalized: false, opens: {}, order };
  if (owner) {
    storeAccountOrder(order);
    return prefs;
  }
  if (!savePrefs(storage, today, owner, prefs)) unsaved.set(owner, { storage, personalized: false, order });
  return prefs;
}

// Forgets the history and any manual order, the account's included. The switch stays as stored, which may
// be another tab's newer choice, unless `personalized` is this tab's own unsaved one.
export function resetHomeHistory({ personalized, storage = browserStorage(), today = localDay(), owner = currentOwner() } = {}) {
  dropAccountOrder(owner);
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
