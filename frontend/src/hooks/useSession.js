import { useMemo, useSyncExternalStore } from 'react';
import { getAccountKey, getSessionKey, getUser, subscribeAuth } from '../utils/auth';

// The signed-in session, live: components using it re-render together on login, logout, expiry and
// changes made in another tab. `user` can be null while signed in if the stored record is unreadable.
// `accountKey` says whose session it is ('' signed out): use it to start over for another person. It
// stays the same through a new token, a scoring change or an edited name.
export default function useSession() {
  const key = useSyncExternalStore(subscribeAuth, getSessionKey, getSessionKey);
  const user = useMemo(() => (key ? getUser() : null), [key]);
  const isLoggedIn = key !== '';
  return { isLoggedIn, user, accountKey: isLoggedIn ? getAccountKey(user) : '' };
}
