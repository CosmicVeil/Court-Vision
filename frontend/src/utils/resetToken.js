// The token from an emailed reset link (/reset-password#token=...). It can change the account's
// password, so it is taken out of the address bar as soon as this module loads, which is before
// main.jsx starts Google Analytics, and kept only in memory.
//
// Each token belongs to the history entry its link opened: the entry's state holds an id, and this maps
// ids to tokens. So going Back from a second link returns to the first one's token, not the second's.
const tokens = new Map();

// The current history entry's token, moved out of the address bar first if it is still there; or null.
export const takeResetToken = () => {
  if (typeof window === 'undefined' || !window.location) return null;
  const { pathname, search, hash } = window.location;
  if (!/^\/reset-password\/*$/i.test(pathname)) return null;
  const found = new URLSearchParams(hash.slice(1)).get('token');
  if (found) {
    // The time keeps ids unique across reloads, which empty the map but not the history.
    const resetLink = `${Date.now()}-${tokens.size}`;
    tokens.set(resetLink, found);
    window.history.replaceState({ ...window.history.state, resetLink }, '', `${pathname}${search}`);
  }
  return tokens.get(window.history.state?.resetLink) ?? null;
};

// Forgets a used token, wherever it was opened.
export const clearResetToken = (used) => {
  for (const [id, token] of tokens) if (token === used) tokens.delete(id);
};

takeResetToken();
