import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { buildApiUrl } from '../config/api';
import { getAuthToken, isCurrentSession, setHomeOrder } from '../utils/auth';
import { MODULE_TITLES, getAutomaticOrder, normalizeHomeOrder, readHomePrefs } from '../utils/homeModules';
import { enterDelay } from '../utils/scrollReveal';

const ENDPOINT = buildApiUrl('profile/home-order');
const automaticOrder = () => getAutomaticOrder(readHomePrefs().opens);

// Profile's "Home page" card: the order of Home's movable sections. A saved order lives on the account
// (PUT /api/profile/home-order) with a copy on the stored user, which Home reads before its first paint.
// `endSession(token, report)` is the Profile page's: for an answer that ends, or no longer fits, the session.
export default function HomeOrderSettings({ endSession }) {
  const [order, setOrder] = useState(automaticOrder);
  // What the account holds: an order, or null while Home is ordered automatically.
  const [savedOrder, setSavedOrder] = useState(null);
  const [loaded, setLoaded] = useState(false);
  const [status, setStatus] = useState({ kind: 'loading', message: '' });
  const saving = status.kind === 'saving';

  useEffect(() => {
    const controller = new AbortController();
    (async () => {
      const token = getAuthToken();
      try {
        const response = await fetch(ENDPOINT, { signal: controller.signal });
        if (controller.signal.aborted) return;
        if (response.status === 401) return endSession(token, setStatus);
        if (!response.ok) throw new Error(`Status ${response.status}`);
        const data = await response.json();
        if (controller.signal.aborted) return;
        if (!isCurrentSession(token)) return endSession(token, setStatus);
        // Also how an order saved on another device reaches this one.
        const current = normalizeHomeOrder(data.order);
        setHomeOrder(current);
        setSavedOrder(current);
        if (current) setOrder(current);
        setLoaded(true);
        setStatus({ kind: 'idle', message: '' });
      } catch (err) {
        if (err.name !== 'AbortError') setStatus({ kind: 'error', message: 'Could not load your home page order.' });
      }
    })();
    return () => controller.abort();
    // Once per account: the Profile page keys its settings by it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Reordering can move the pressed button's row in the DOM, which drops focus. Put it back, so a
  // keyboard user can press the same button again.
  const pressedRef = useRef(null);
  useLayoutEffect(() => {
    pressedRef.current?.focus();
    pressedRef.current = null;
  }, [order]);

  const move = (event, index, step) => {
    const target = index + step;
    if (target < 0 || target >= order.length) return;
    const next = [...order];
    [next[index], next[target]] = [next[target], next[index]];
    pressedRef.current = event.currentTarget;
    setOrder(next);
    if (!saving) setStatus({ kind: 'idle', message: `${MODULE_TITLES[order[index]]} is now ${target + 1} of ${order.length}. Not saved yet.` });
  };

  const save = async (next) => {
    if (saving) return;
    const token = getAuthToken();
    setStatus({ kind: 'saving', message: 'Saving…' });
    try {
      const response = await fetch(ENDPOINT, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ order: next }),
      });
      if (response.status === 401) return endSession(token, setStatus);
      // A proxy error page (HTML 502) is not JSON; fall back to the generic message below.
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.success) throw new Error(data.message || 'Could not save your home page order.');
      if (!isCurrentSession(token)) return endSession(token, setStatus);
      const stored = setHomeOrder(next);
      setSavedOrder(next);
      if (!next) setOrder(automaticOrder());
      if (!stored) {
        setStatus({ kind: 'error', message: "Saved to your account, but this browser couldn't store it, so Home here may still use your previous order." });
      } else {
        setStatus({ kind: 'saved', message: next ? 'Saved. Home now uses your order.' : 'Reset. Home is ordered automatically again.' });
      }
    } catch (err) {
      setStatus({ kind: 'error', message: err.message || 'Could not save your home page order.' });
    }
  };

  const reset = () => {
    if (savedOrder) return save(null);
    // Nothing on the account to undo, only moves made here.
    setOrder(automaticOrder());
    setStatus({ kind: 'idle', message: 'Home is ordered automatically.' });
  };

  return (
    <section className="profile-card" aria-labelledby="profile-home-title" data-enter style={enterDelay(1)}>
      <p className="profile-eyebrow">HOME</p>
      <h2 id="profile-home-title">Home page order</h2>
      <p className="profile-note">
        {savedOrder
          ? 'Home uses the order you saved, on every device, until you reset it.'
          : 'Home is ordered automatically: Games first, then the areas you open most in this browser. Save your own order to use that instead, on every device.'}
        {' '}Your favourites only appear once you have saved a player.
      </p>

      {loaded && (
        <>
          <ol className="profile-order">
            {order.map((id, index) => (
              <li key={id}>
                <span className="profile-order-name">{MODULE_TITLES[id]}</span>
                {/* aria-disabled, not disabled: a disabled button would drop focus at the end of the list. */}
                <button type="button" className="profile-order-move" aria-label={`Move ${MODULE_TITLES[id]} up`}
                  aria-disabled={index === 0} onClick={event => move(event, index, -1)}>
                  <span aria-hidden="true">↑</span>
                </button>
                <button type="button" className="profile-order-move" aria-label={`Move ${MODULE_TITLES[id]} down`}
                  aria-disabled={index === order.length - 1} onClick={event => move(event, index, 1)}>
                  <span aria-hidden="true">↓</span>
                </button>
              </li>
            ))}
          </ol>
          <div className="profile-actions">
            <button type="button" className="profile-button" aria-disabled={saving} onClick={() => save(order)}>Save order</button>
            <button type="button" className="profile-button-ghost" aria-disabled={saving} onClick={reset}>Reset to automatic</button>
          </div>
        </>
      )}
      {/* Always mounted: screen readers only announce changes inside a status that was already there. */}
      <p className={`profile-status profile-order-status ${status.kind}`} role="status">
        {status.kind === 'loading' ? 'Loading…' : status.message}
      </p>
    </section>
  );
}
