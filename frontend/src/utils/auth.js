const API_BASE_URL = '/api';

const STORAGE_BLOCKED = "your browser is blocking storage for this site, so you can't stay signed in. Allow it and try again.";
const SIGN_IN_CHANGED = 'your sign-in changed while this was loading.';

// Reading localStorage throws when the browser blocks it; that counts as signed out.
const readItem = (key) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};

// Written by lastAnswer.js. Account-only data, so it goes when the session does.
export const LAST_ANSWERS_KEY = 'courtvision-last-answers';

// `storage` events only reach other tabs, so changes made in this one are announced with our own.
const AUTH_EVENT = 'courtvision-auth';
const announceAuth = () => {
  if (typeof window !== 'undefined') window.dispatchEvent?.(new Event(AUTH_EVENT));
};

// Counts sign-in attempts and every login and logout, here or in another tab. An attempt still waiting
// for its answer is out of date once this moves, even if the token ends up as it was (in, then out).
let signInTurn = 0;
if (typeof window !== 'undefined') {
  window.addEventListener?.('storage', event => { if (event.key === null || event.key === 'authToken') signInTurn += 1; });
}

// Calls back whenever the session changes, in this tab or another. Returns the unsubscribe function.
export const subscribeAuth = (onChange) => {
  // A null key means the whole storage was cleared.
  const onStorage = event => { if (event.key === null || event.key === 'authToken' || event.key === 'user') onChange(); };
  window.addEventListener(AUTH_EVENT, onChange);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(AUTH_EVENT, onChange);
    window.removeEventListener('storage', onStorage);
  };
};

export const getAuthToken = () => readItem('authToken');

export const getUser = () => {
  try {
    return JSON.parse(readItem('user'));
  } catch {
    return null;
  }
};

// Whether the session a request was sent under is still the one on this device. An answer can arrive
// after a logout or another login, so read getAuthToken() before sending, and ask this before acting
// on what comes back (null means "sent signed out").
export const isCurrentSession = (sentToken) => getAuthToken() === sentToken;

// One string that changes whenever the session does; '' when signed out. For useSession.
export const getSessionKey = () => {
  const token = getAuthToken();
  return token ? `${token}\n${readItem('user')}` : '';
};

export const isAuthenticated = () => {
  return !!getAuthToken();
};

// Whose session it is ('' signed out). Unlike the token, it is the same after the same person signs in again.
export const getAccountKey = (user = getUser()) => (isAuthenticated() ? String(user?.id ?? user?.email ?? 'signed-in') : '');

// Authorization header for gated endpoints. Empty when signed out so the
// request still reaches the server and comes back as a public preview / 401.
export const authHeaders = () => {
  const token = getAuthToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
};

// Starts a session: login and signup only. False when the browser won't store it, which leaves
// nobody signed in rather than a token without its user.
export const setAuth = (token, user) => {
  try {
    localStorage.setItem('authToken', token);
    localStorage.setItem('user', JSON.stringify(user));
  } catch {
    clearAuth();
    return false;
  }
  signInTurn += 1;
  announceAuth();
  return true;
};

// Updates the signed-in user's record. If the browser won't store it, the old record and the
// session stay as they were, and this returns false.
const updateUser = (user) => {
  try {
    localStorage.setItem('user', JSON.stringify(user));
  } catch {
    return false;
  }
  announceAuth();
  return true;
};

// The signed-in user's fantasy scoring ({ preset, label, weights }), kept on the stored user so
// every API request can send it; null when signed out (the backend then scores with FanDuel).
export const getScoring = () => (getAuthToken() ? getUser()?.fantasy_scoring || null : null);

// False when it wasn't stored. After a request, check isCurrentSession first: this writes to whoever
// is signed in now.
export const setScoring = (scoring) => {
  const user = getUser();
  return user ? updateUser({ ...user, fantasy_scoring: scoring }) : false;
};

// The same for the Home section order they chose (null for automatic), so Home knows it before its first paint.
export const setHomeOrder = (order) => {
  const user = getUser();
  return user ? updateUser({ ...user, home_order: order }) : false;
};

// Signs out on this device whatever the session: explicit logout only. When a server response
// ends the session (a rejected token, a deleted account), use expireSession.
export const clearAuth = () => {
  try {
    localStorage.removeItem('authToken');
    localStorage.removeItem('user');
    localStorage.removeItem(LAST_ANSWERS_KEY);
  } catch {
    // Blocked storage holds no session.
  }
  signInTurn += 1;
  announceAuth();
};

// Ends the session a server response is about: `sentToken` is the token the request went out with. A late
// answer to an older request (or to one sent signed out) must not clear a login made since. Returns
// whether a session was ended.
export const expireSession = (sentToken) => {
  if (!sentToken || !isCurrentSession(sentToken)) return false;
  clearAuth();
  return true;
};

// Each login or signup supersedes the ones before it, even if the form was left while one was still
// loading. Returns a check for when the answer arrives: is this still the newest attempt, and has
// nobody signed in or out since?
const startSignIn = () => {
  const turn = signInTurn += 1;
  const sentToken = getAuthToken();
  return () => turn === signInTurn && isCurrentSession(sentToken);
};

export const login = async (email, password) => {
  const isCurrent = startSignIn();
  try {
    const response = await fetch(`${API_BASE_URL}/auth/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ email, password }),
    });

    let data;
    try {
      data = await response.json();
    } catch (jsonError) {
      console.error('JSON parse error:', jsonError);
      return { 
        success: false, 
        message: `Server error (${response.status}). Please check if the backend server is running.` 
      };
    }

    if (!response.ok) {
      return { success: false, message: data.message || `Login failed (${response.status})` };
    }

    if (data.success && data.user && data.token) {
      if (!isCurrent()) return { success: false, message: `Not logged in: ${SIGN_IN_CHANGED} Try again.` };
      if (!setAuth(data.token, data.user)) return { success: false, message: `Login worked, but ${STORAGE_BLOCKED}` };
      return { success: true, user: data.user, message: data.message || 'Login successful' };
    }

    return { success: false, message: data.message || 'Login failed' };
  } catch (error) {
    console.error('Login error:', error);
    if (error.message.includes('Failed to fetch') || error.message.includes('NetworkError')) {
      const serverUrl = import.meta.env.VITE_API_URL || (import.meta.env.DEV ? 'http://localhost:5001' : 'https://court-vision-zxuj.onrender.com');
      return { 
        success: false, 
        message: `Cannot connect to server. Please make sure the backend server is running on ${serverUrl}` 
      };
    }
    return { success: false, message: `Network error: ${error.message}` };
  }
};

export const signup = async (firstName, lastName, email, password) => {
  const isCurrent = startSignIn();
  try {
    const response = await fetch(`${API_BASE_URL}/auth/signup`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        first_name: firstName,
        last_name: lastName,
        email,
        password,
      }),
    });

    let data;
    try {
      data = await response.json();
    } catch (jsonError) {
      console.error('JSON parse error:', jsonError);
      return { 
        success: false, 
        message: `Server error (${response.status}). Please check if the backend server is running.` 
      };
    }

    if (!response.ok) {
      return { success: false, message: data.message || `Signup failed (${response.status})` };
    }

    if (data.success) {
      if (!isCurrent()) return { success: false, message: `Your account was created, but ${SIGN_IN_CHANGED} Log in to use it.` };
      if (data.user && data.token && !setAuth(data.token, data.user)) {
        return { success: false, message: `Your account was created, but ${STORAGE_BLOCKED}` };
      }
      return { success: true, message: data.message || 'Account created successfully' };
    }

    return { success: false, message: data.message || 'Signup failed' };
  } catch (error) {
    console.error('Signup error:', error);
    if (error.message.includes('Failed to fetch') || error.message.includes('NetworkError')) {
      const serverUrl = import.meta.env.VITE_API_URL || (import.meta.env.DEV ? 'http://localhost:5001' : 'https://court-vision-zxuj.onrender.com');
      return { 
        success: false, 
        message: `Cannot connect to server. Please make sure the backend server is running on ${serverUrl}` 
      };
    }
    return { success: false, message: `Network error: ${error.message}` };
  }
};

// Neither password request signs anyone in, so unlike login and signup they leave the session alone.
const postPassword = async (path, body) => {
  try {
    const response = await fetch(`${API_BASE_URL}/auth/${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = await response.json();
    return { success: response.ok && data.success === true, message: data.message };
  } catch (error) {
    console.error(`${path} error:`, error);
    return { success: false, message: "Couldn't reach the server. Please try again." };
  }
};

export const requestPasswordReset = (email) => postPassword('forgot-password', { email });

export const resetPassword = (token, password) => postPassword('reset-password', { token, password });

export const logout = async () => {
  try {
    const token = getAuthToken();
    // Sign out on this device immediately; server invalidation can finish in the background.
    clearAuth();
    if (token) {
      await fetch(`${API_BASE_URL}/auth/logout`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
      });
    }
  } catch (error) {
    console.error('Logout error:', error);
  }
};

export const checkAuth = async () => {
  try {
    const token = getAuthToken();
    if (!token) {
      return { authenticated: false };
    }

    const response = await fetch(`${API_BASE_URL}/auth/verify`, {
      method: 'GET',
      headers: {
        'Authorization': `Bearer ${token}`,
      },
      signal: AbortSignal.timeout(5000),
    });

    const data = await response.json();

    if (response.ok && data.authenticated) {
      if (data.user && isCurrentSession(token)) updateUser(data.user);
      return { authenticated: true, user: data.user || getUser() };
    }

    // Only 401 means the token is bad; an outage must not sign anyone out.
    if (response.status === 401) expireSession(token);
    return { authenticated: false };
  } catch (error) {
    console.error('Auth check error:', error);
    return { authenticated: false };
  }
};
