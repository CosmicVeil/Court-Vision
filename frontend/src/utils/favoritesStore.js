// The signed-in account's favourites, shared by every page. The server holds the list; this keeps a
// copy for the current session and shows changes before the server has confirmed them.
import { expireSession, getAccountKey, getAuthToken, isCurrentSession, subscribeAuth } from './auth.js';
import {
  declineBrowserFavorites, getBrowserFavorites, hasDeclinedBrowserFavorites, normalizeFavoritePlayer,
  removeBrowserFavorite, toPlayerId,
} from './favorites.js';

const SAVED_URL = '/api/players/saved';
const BROWSER_KEYS = ['nba_favorites', 'nba_favorites_declined'];

const listeners = new Set();

const countBrowserFavorites = (token) => (
  token && !hasDeclinedBrowserFavorites(getAccountKey()) ? getBrowserFavorites().length : 0);

// Everything known about one login. Requests hold on to the session they were sent under, so a late
// answer can only ever change that object, and nothing reads it once another has replaced it.
const createSession = (token) => {
  const session = {
    token,
    status: token ? 'loading' : 'signed-out', // loading | ready | error
    confirmed: [], // what the server has
    changes: new Map(), // player id -> { player, saved }: what the user wants and the server hasn't confirmed
    sending: new Map(), // player id -> promise, so one player's changes go out one at a time
    writes: 0, // writes answered so far; tells a load that it may have missed one
    loading: null,
    message: '',
    browserCount: countBrowserFavorites(token),
    importing: false,
  };
  session.view = createView(session);
  return session;
};

// What components see: the server's list with unconfirmed changes on top.
const createView = (session) => {
  const { confirmed, changes } = session;
  const added = [...changes.values()].filter(change => change.saved && !confirmed.some(player => player.id === change.player.id));
  const favorites = [
    ...added.map(change => change.player).reverse(),
    ...confirmed.filter(player => changes.get(player.id)?.saved !== false),
  ];
  return {
    session: session.token, status: session.status, favorites, ids: new Set(favorites.map(player => player.id)),
    message: session.message, browserCount: session.browserCount, importing: session.importing,
  };
};

let current = null;

// The session for whoever is signed in right now. Checked on every read, so the previous person's
// list is unreachable the moment the token changes, even before any event says so.
const getSession = () => {
  const token = getAuthToken();
  if (!current || current.token !== token) current = createSession(token);
  return current;
};

const isLive = (session) => session === current && isCurrentSession(session.token);

const update = (session, patch) => {
  Object.assign(session, patch);
  session.view = createView(session);
  if (isLive(session)) listeners.forEach(listener => listener());
};

export const getFavoritesView = () => getSession().view;

export const subscribeFavorites = (listener) => {
  const onStorage = event => {
    if (event.key !== null && !BROWSER_KEYS.includes(event.key)) return;
    const session = getSession();
    update(session, { browserCount: countBrowserFavorites(session.token) });
  };
  listeners.add(listener);
  window.addEventListener('storage', onStorage);
  const unsubscribeAuth = subscribeAuth(listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', onStorage);
    unsubscribeAuth();
  };
};

// The token is passed explicitly: a queued change must go to the account it was made in.
const request = async (session, path, options) => {
  const response = await fetch(`${SAVED_URL}${path}`, {
    ...options, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.token}` },
  });
  if (response.status === 401) expireSession(session.token);
  if (!response.ok) throw Object.assign(new Error(`Favourites request failed with ${response.status}`), { status: response.status });
  return response.json();
};

// A row's own `id` is never read: ids are NBA.com person ids, in player_id.
const fromRow = (row) => normalizeFavoritePlayer({ ...row, id: toPlayerId(row.player_id) });

const fetchList = async (session) => {
  let writes;
  let body;
  do {
    writes = session.writes;
    body = await request(session, '');
    // A change confirmed meanwhile may be missing from this answer, so ask again.
  } while (writes !== session.writes && isLive(session));
  if (!Array.isArray(body?.saved_players)) throw new Error('Unexpected favourites response');
  return body.saved_players.map(fromRow).filter(player => player.id !== null);
};

// Loads the list, or refreshes one already shown. A failed refresh keeps the list on screen; a failed
// first load is an error, never an empty list.
export const loadFavorites = () => {
  const session = getSession();
  if (!session.token) return Promise.resolve();
  if (session.status === 'error') update(session, { status: 'loading' });
  session.loading ??= fetchList(session)
    .then(
      confirmed => update(session, { confirmed, status: 'ready' }),
      error => {
        if (isLive(session)) console.error('Error loading favourites:', error);
        if (session.status !== 'ready') update(session, { status: 'error' });
      },
    )
    .finally(() => { session.loading = null; });
  return session.loading;
};

const send = ({ player, saved }, session) => (saved
  ? request(session, '', {
    method: 'POST',
    body: JSON.stringify({ player_id: player.id, player_name: player.name, team: player.team, position: player.position }),
  })
  : request(session, `/${player.id}`, { method: 'DELETE' }));

const withChange = (confirmed, { player, saved }) => {
  if (!saved) return confirmed.filter(item => item.id !== player.id);
  return confirmed.some(item => item.id === player.id) ? confirmed : [player, ...confirmed];
};

// Sends one player's changes until the server agrees with the latest one. Only the last answer
// counts: a failure the user has already moved on from is retried as whatever they want now.
// Resolves to null, or to { error, saved } for the change that failed.
const sendChanges = async (id, session) => {
  let failure = null;
  while (session.changes.has(id)) {
    const change = session.changes.get(id);
    failure = null;
    try {
      await send(change, session);
    } catch (error) {
      failure = { error, saved: change.saved };
    }
    session.writes += 1;
    if (!failure) session.confirmed = withChange(session.confirmed, change);
    const latest = session.changes.get(id);
    if (latest === change || (!failure && latest.saved === change.saved)) session.changes.delete(id);
    update(session, {});
    // Signed out or switched since: whatever is still waiting was never sent, and won't be.
    if (!isLive(session)) break;
  }
  session.sending.delete(id);
  return failure;
};

const change = (player, saved, session) => {
  session.changes.set(player.id, { player, saved });
  update(session, { message: '' });
  if (!session.sending.has(player.id)) session.sending.set(player.id, sendChanges(player.id, session));
  return session.sending.get(player.id);
};

const showMessage = message => update(getSession(), { message });

// Shows the change at once and undoes it if the server refuses.
export const toggleFavorite = async (input) => {
  const session = getSession();
  if (!session.token) return;
  const player = normalizeFavoritePlayer(input);
  player.id = toPlayerId(player.id);
  if (player.id === null) {
    showMessage(`${player.name} can't be saved yet because we don't have an NBA.com ID for them.`);
    return;
  }
  const saved = !session.view.ids.has(player.id);
  const isFirst = !session.sending.has(player.id);
  const failure = await change(player, saved, session);
  if (!failure || !isFirst) return; // later clicks share the first one's answer, so it is reported once
  if (failure.error.status === 401) {
    if (!getAuthToken()) showMessage('Your session has ended. Log in again to change your favourites.');
  } else if (isLive(session)) {
    showMessage(`Couldn't ${failure.saved ? 'save' : 'remove'} ${player.name}. Please try again.`);
    loadFavorites(); // the request may have worked and only its answer been lost
  }
};

export const dismissFavoritesMessage = () => showMessage('');

// Moves the browser's old list into this account, oldest first so the order survives. Each player
// leaves the browser only after the server has confirmed it, so stopping anywhere loses nobody.
export const importBrowserFavorites = async () => {
  const session = getSession();
  if (!session.token || session.importing) return;
  const players = getBrowserFavorites().map(normalizeFavoritePlayer);
  update(session, { importing: true, message: '' });
  let moved = 0;
  for (const player of players) {
    const failure = await change(player, true, session);
    if (!failure) {
      removeBrowserFavorite(player.id);
      moved += 1;
    }
    if (failure || !isLive(session)) break;
  }
  update(session, {
    importing: false,
    browserCount: countBrowserFavorites(session.token),
    message: moved === players.length ? `${moved} saved ${moved === 1 ? 'player' : 'players'} added to your account.`
      : `Added ${moved} of ${players.length} players. The rest are still in this browser, so you can try again.`,
  });
  if (isLive(session)) loadFavorites(); // brings their current stats
};

export const declineImport = () => {
  declineBrowserFavorites(getAccountKey());
  update(getSession(), { browserCount: 0 });
};
