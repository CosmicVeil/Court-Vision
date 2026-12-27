// The token from an emailed reset link (/reset-password#token=...). It can change the account's
// password, so it is taken out of the address bar as soon as this module loads, which is before
// main.jsx starts Google Analytics, and kept only in memory.
let token = null;

// Moves a token from the address bar into memory, if there is one, and returns the current token.
export const takeResetToken = () => {
  if (typeof window === 'undefined' || !window.location) return token;
  const { pathname, search, hash } = window.location;
  const found = /^\/reset-password\/*$/i.test(pathname) && new URLSearchParams(hash.slice(1)).get('token');
  if (found) {
    token = found;
    window.history.replaceState(window.history.state, '', `${pathname}${search}`);
  }
  return token;
};

// Forgets a used token, unless a newer link has replaced it.
export const clearResetToken = (used) => { if (token === used) token = null; };

takeResetToken();
