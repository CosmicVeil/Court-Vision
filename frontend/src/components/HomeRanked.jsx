import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import AIPredictions from './AIPredictions';
import HomeFavourites from './HomeFavourites';
import HomeGames from './HomeGames';
import HomeModule from './HomeModule';
import HomeReportCard from './HomeReportCard';
import NextGamePreview from './NextGamePreview';
import { buildApiUrl } from '../config/api';
import { expireSession, getAuthToken, isCurrentSession, setHomeOrder as storeAccountOrder } from '../utils/auth';
import { getFlipMoves } from '../utils/flip';
import {
  RANKED_MODULES, areHomePrefsSaved, getAccountOrder, getHomeOrder, getMovedModule, getUnsavedChoice, placeModule, readHomePrefs,
  resetHomeHistory, setHomeOrder, setHomePersonalized,
} from '../utils/homeModules';

const TITLES = {
  games: 'Games', favourites: 'Your favourites', nextGame: 'Next-game projections', leaders: 'Season leaders',
  reportCard: 'Season report card',
};

const reasonFor = moved => {
  if (!moved) return '';
  return moved.isFirst ? `${TITLES[moved.id]}: shown first because you open it often` : `${TITLES[moved.id]}: moved up because you open it often`;
};

// How far a press has to travel before it is a drag, so a click never moves anything.
const DRAG_THRESHOLD_PX = 5;
// --duration-base and --ease-brand; the Web Animations API needs them as literals.
const SLIDE_MS = 250;
const EASING = 'cubic-bezier(.22, 1, .36, 1)';
const KEYS_EARLIER = ['ArrowLeft', 'ArrowUp'];
const KEYS_LATER = ['ArrowRight', 'ArrowDown'];

const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const isInside = (node, container) => {
  for (let at = node; at; at = at.parentNode) if (at === container) return true;
  return false;
};
// The slot (a tile's place at drag start) whose centre is nearest the point.
const nearestSlot = (slots, x, y) => slots.reduce((best, slot, at) => {
  const distance = Math.hypot(slot.left + slot.width / 2 - x, slot.top + slot.height / 2 - y);
  return distance < best.distance ? { at, distance } : best;
}, { at: 0, distance: Infinity }).at;
// The slide each element is running, so a new one can start from where the old one has got to.
const slides = new WeakMap();
// How far a running slide draws the element from its layout place, as [x, y]; [0, 0] when still.
const slideOffset = element => {
  if (!slides.has(element)) return [0, 0];
  const [x = 0, y = 0] = String(window.getComputedStyle(element).translate).split(' ').map(parseFloat);
  return [Number.isFinite(x) ? x : 0, Number.isFinite(y) ? y : 0];
};
const stopSlide = element => {
  slides.get(element)?.cancel();
  slides.delete(element);
};
// A tile drawn at an offset glides back to where the layout puts it, replacing any slide it was in.
const glide = (element, dx, dy) => {
  stopSlide(element);
  if ((!dx && !dy) || reducedMotion()) return;
  const slide = element.animate([{ translate: `${dx}px ${dy}px` }, { translate: '0 0' }], { duration: SLIDE_MS, easing: EASING });
  slides.set(element, slide);
  slide.onfinish = () => {
    if (slides.get(element) === slide) slides.delete(element);
  };
};

// The one part of Home whose order can change. The order is read from this device before the first
// render and then only moves when the reader uses the control.
export default function HomeRanked({ games, favourites, favouritesStatus = 'ready', isLoggedIn, onPlayerClick, onContentChange }) {
  const [prefs, setPrefs] = useState(() => readHomePrefs());
  const [customizing, setCustomizing] = useState(false);
  const [message, setMessage] = useState({ text: '', failed: false });
  const panelId = useId();
  const hintId = useId();
  // The tile being moved, `{ id, from, to, mode }`, where `to` is where it would land now. Only drawn,
  // never saved, until it is dropped. dragRef holds the same for handlers that run between renders.
  const [drag, setDrag] = useState(null);
  const dragRef = useRef(null);
  // The pointer press on a tile: where it started and, once it is a drag, each place's rect at the start.
  const pressRef = useRef(null);
  // Tiles (the focusable part), their grid items and grips, by module.
  const tileEls = useRef({});
  const itemEls = useRef({});
  const gripEls = useRef({});
  // The tile to focus after the next commit, a dropped tile's glide into place, and the last layout.
  const focusAfter = useRef(null);
  const releaseRef = useRef(null);
  const layoutRef = useRef(null);
  const listRef = useRef(null);

  // Hidden only once the list is known to be empty, so the module keeps its place while it loads.
  const available = RANKED_MODULES.filter(id => id !== 'favourites' || (isLoggedIn && (favouritesStatus !== 'ready' || favourites.length > 0)));
  const order = getHomeOrder(available, prefs);
  // A manual order is the reader's own, so it is never explained by visits.
  const reason = prefs.order ? 'Shown in your order' : reasonFor(getMovedModule(available, order));
  // Where each tile is drawn: the saved order, or where the moving one would land.
  const shown = drag ? placeModule(order, drag.id, drag.to, order) : order;
  const count = order.length;

  // After each commit: keep focus on the tile that was moved (the list re-renders, and a drop re-orders
  // the DOM), slide the tiles that changed place (FLIP), and glide a released tile into its place.
  useLayoutEffect(() => {
    const focusId = focusAfter.current;
    focusAfter.current = null;
    if (focusId) tileEls.current[focusId]?.focus();

    const release = releaseRef.current;
    releaseRef.current = null;
    if (release) {
      // Cleared here, in the same frame as the commit that puts it in its place, so it never flashes there first.
      const tile = tileEls.current[release.id];
      tile.style.translate = '';
      glide(tile, release.dx, release.dy);
    }

    // The pointer-held tile is drawn at the pointer; its translate counts from its new place.
    drawHeld();

    // Hidden tiles have no layout, so nothing slides in when the panel opens.
    if (!customizing) {
      layoutRef.current = null;
      return;
    }
    const key = shown.join();
    const next = new Map(shown.map(id => {
      const item = itemEls.current[id];
      return [id, { x: item.offsetLeft, y: item.offsetTop }];
    }));
    const previous = layoutRef.current;
    layoutRef.current = { key, positions: next };
    // Only a change of order slides anything; a resize or a data refresh does not.
    if (!previous || previous.key === key || reducedMotion()) return;
    const still = [release?.id, dragRef.current?.mode === 'pointer' && dragRef.current.id];
    // All reads first: a tile still sliding starts its next slide from where it is drawn now.
    const moves = getFlipMoves(previous.positions, next).filter(move => !still.includes(move.key)).map(move => {
      const [x, y] = slideOffset(itemEls.current[move.key]);
      return { ...move, dx: move.dx + x, dy: move.dy + y };
    });
    for (const { key: id, dx, dy } of moves) glide(itemEls.current[id], dx, dy);
  });

  // A resize can reflow the grid (say four columns to two) without a commit. Re-read the places then, as
  // useFlip does, so the next move doesn't slide tiles from where they used to be.
  useEffect(() => {
    const list = listRef.current;
    if (!customizing || !list || typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(() => {
      const last = layoutRef.current;
      if (!last) return;
      layoutRef.current = { ...last, positions: new Map([...last.positions.keys()].map(id => {
        const item = itemEls.current[id];
        return [id, { x: item.offsetLeft, y: item.offsetTop }];
      })) };
    });
    observer.observe(list);
    return () => observer.disconnect();
  }, [customizing]);

  // Escape during a pointer drag, wherever focus is.
  useEffect(() => {
    if (drag?.mode !== 'pointer') return undefined;
    const onKey = event => {
      if (event.key === 'Escape') endPointer(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // Never claims more than happened: an unsaved choice holds until the page is closed or reloaded.
  const report = (done, saved, unsaved = '') => {
    const ok = areHomePrefsSaved();
    setMessage({ failed: !ok, text: ok ? done + saved : `${done}${unsaved} Your browser wouldn't save this, so it lasts until you close or reload the site.` });
  };
  // Signed in, a chosen order lives on the account. The page changes straight away; if the server refuses,
  // the stored copy and the page go back to `previous`. Only the newest request may roll back, and never
  // onto a session that has changed since.
  const saveTurn = useRef(0);
  const saveToAccount = async (order, previous) => {
    const turn = saveTurn.current += 1;
    const token = getAuthToken();
    try {
      const response = await fetch(buildApiUrl('profile/home-order'), {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ order }),
      });
      if (response.status === 401) {
        expireSession(token);
        return;
      }
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.success) throw new Error('Not saved');
    } catch {
      if (turn !== saveTurn.current || !isCurrentSession(token)) return;
      storeAccountOrder(previous);
      setPrefs(readHomePrefs());
      setMessage({ failed: true, text: order
        ? "Your order couldn't be saved to your account, so it's back as it was."
        : "Your account's order couldn't be cleared, so it's back." });
    }
  };
  // The switch, Reset and closing the panel put a held tile back unsaved, so no stale preview stays.
  const letGo = () => {
    const held = dragRef.current;
    pressRef.current = null;
    if (!held) return;
    tileEls.current[held.id].style.translate = '';
    setHeld(null);
  };
  const toggle = () => {
    letGo();
    const accountOrder = isLoggedIn ? getAccountOrder() : null;
    const next = setHomePersonalized(!prefs.personalized);
    if (accountOrder) saveToAccount(null, accountOrder);
    setPrefs(next);
    report(next.personalized ? 'Personal order is on.' : 'Personal order is off.',
      next.personalized ? '' : ' Default order restored and history cleared.');
  };
  const reset = () => {
    letGo();
    const accountOrder = isLoggedIn ? getAccountOrder() : null;
    setPrefs(resetHomeHistory({ personalized: getUnsavedChoice() }));
    if (accountOrder) saveToAccount(null, accountOrder);
    report('Order reset', ' and history cleared.', ' for now.');
  };

  // ---- Moving a tile: the same steps for the keyboard and the pointer ----
  const announce = text => setMessage({ failed: false, text });
  const setHeld = next => {
    dragRef.current = next;
    setDrag(next);
  };
  // Focus returns to the tile, unless the reader moved it elsewhere (refocus false).
  const putBack = (refocus = true) => {
    const { id, from } = dragRef.current;
    setHeld(null);
    if (refocus) focusAfter.current = id;
    announce(`${TITLES[id]} back at position ${from + 1} of ${count}.`);
  };
  // Saves the whole order only when the tile lands somewhere new; modules not shown keep their place.
  const drop = () => {
    const { id, from, to } = dragRef.current;
    if (to === from) {
      putBack();
      return;
    }
    setHeld(null);
    focusAfter.current = id;
    const accountOrder = isLoggedIn ? getAccountOrder() : null;
    const next = setHomeOrder(placeModule(order, id, to, prefs.order));
    setPrefs(next);
    if (isLoggedIn) saveToAccount(next.order, accountOrder);
    report(`${TITLES[id]} moved to position ${to + 1} of ${count}.`, '');
  };

  const onTileKeyDown = (event, id) => {
    const held = dragRef.current;
    if (pressRef.current || (held && (held.mode !== 'keyboard' || held.id !== id))) return;
    const isPick = event.key === ' ' || event.key === 'Enter';
    // A held Space/Enter picks up or drops once: its auto-repeats are swallowed (no scroll or click),
    // so they cannot drop the tile just picked up or pick up the one just dropped. Arrows still repeat.
    if (isPick && event.repeat) {
      event.preventDefault();
      return;
    }
    if (!held) {
      if (!isPick) return;
      event.preventDefault();
      const from = order.indexOf(id);
      setHeld({ id, from, to: from, mode: 'keyboard' });
      focusAfter.current = id;
      announce(`${TITLES[id]} picked up, position ${from + 1} of ${count}.`);
    } else if (isPick) {
      event.preventDefault();
      drop();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      putBack();
    } else if (KEYS_EARLIER.includes(event.key) || KEYS_LATER.includes(event.key)) {
      event.preventDefault();
      const to = Math.min(Math.max(held.to + (KEYS_LATER.includes(event.key) ? 1 : -1), 0), count - 1);
      setHeld({ ...held, to });
      focusAfter.current = id;
      announce(`${TITLES[id]}, position ${to + 1} of ${count}.`);
    }
  };

  // The pointer-held tile follows the pointer: its offset from where the layout now puts it. Written
  // straight to the element, so moving the pointer re-renders nothing unless the landing place changes.
  // Where the held tile is drawn relative to the place `at`: the pointer's travel, plus how far a slide
  // had it from its place when it was grabbed (ox, oy).
  function heldOffset(press, from, at) {
    return [
      press.ox + press.dx - (press.slots[at].left - press.slots[from].left),
      press.oy + press.dy - (press.slots[at].top - press.slots[from].top),
    ];
  }

  function drawHeld() {
    const press = pressRef.current;
    const held = dragRef.current;
    if (!press?.slots || held?.mode !== 'pointer') return;
    const [dx, dy] = heldOffset(press, held.from, held.to);
    tileEls.current[held.id].style.translate = `${dx}px ${dy}px`;
  }

  // Ends a pointer drag: dropped where it is, or put back. Either way the tile glides from where it is
  // drawn into its place, once the commit has put it there.
  function endPointer(dropped) {
    const press = pressRef.current;
    pressRef.current = null;
    const held = dragRef.current;
    if (held?.mode !== 'pointer') return;
    const [dx, dy] = heldOffset(press, held.from, dropped ? held.to : held.from);
    releaseRef.current = { id: held.id, dx, dy };
    if (dropped) drop();
    else putBack();
  }

  // Mouse and pen drag from anywhere on the tile; touch only from the grip, so a swipe across the
  // tiles still scrolls the page.
  const onTilePointerDown = (event, id) => {
    if (dragRef.current || pressRef.current || event.button !== 0 || event.isPrimary === false) return;
    if (event.pointerType === 'touch' && !isInside(event.target, gripEls.current[id])) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    pressRef.current = { id, pointerId: event.pointerId, x: event.clientX, y: event.clientY };
  };

  const onTilePointerMove = event => {
    const press = pressRef.current;
    if (!press || event.pointerId !== press.pointerId) return;
    press.dx = event.clientX - press.x;
    press.dy = event.clientY - press.y;
    let held = dragRef.current;
    if (!held) {
      // Until it has moved a few pixels it is still a click.
      if (Math.hypot(press.dx, press.dy) < DRAG_THRESHOLD_PX) return;
      // Measured once: where each place is, so the moves below only do arithmetic. A tile still sliding
      // is measured at its place, not where the slide draws it.
      press.slots = order.map(id => {
        const rect = itemEls.current[id].getBoundingClientRect();
        const [x, y] = slideOffset(itemEls.current[id]);
        return { left: rect.left - x, top: rect.top - y, width: rect.width, height: rect.height };
      });
      // A tile grabbed mid-slide (its place's or its own release glide) stays where it is drawn and
      // follows the pointer from there.
      const item = itemEls.current[press.id];
      const tile = tileEls.current[press.id];
      const [itemX, itemY] = slideOffset(item);
      const [tileX, tileY] = slideOffset(tile);
      stopSlide(item);
      stopSlide(tile);
      press.ox = itemX + tileX;
      press.oy = itemY + tileY;
      const from = order.indexOf(press.id);
      held = { id: press.id, from, to: from, mode: 'pointer' };
      setHeld(held);
    }
    // The place whose centre is nearest the tile's own centre.
    const start = press.slots[held.from];
    const to = nearestSlot(press.slots, start.left + start.width / 2 + press.ox + press.dx,
      start.top + start.height / 2 + press.oy + press.dy);
    if (to !== held.to) setHeld({ ...held, to });
    // A new place is drawn after the commit moves the tile there.
    else drawHeld();
  };

  const onTilePointerUp = event => {
    if (event.pointerId !== pressRef.current?.pointerId) return;
    if (dragRef.current) endPointer(true);
    else pressRef.current = null;
  };

  const onTilePointerCancel = event => {
    if (event.pointerId !== pressRef.current?.pointerId) return;
    if (dragRef.current) endPointer(false);
    else pressRef.current = null;
  };

  const toggleCustomizing = () => {
    letGo();
    setCustomizing(value => !value);
  };

  // A tile held with the keyboard is put back when focus leaves it (Tab, a click elsewhere), so the
  // preview never outlives the tile that Escape and the arrows act on.
  const onTileBlur = id => {
    const held = dragRef.current;
    if (held?.mode === 'keyboard' && held.id === id) putBack(false);
  };

  const modules = {
    games: () => <HomeGames key="games" games={games} favourites={favourites} onPlayerClick={onPlayerClick} onContentChange={onContentChange} />,
    favourites: () => <HomeFavourites key="favourites" favourites={favourites} status={favouritesStatus} today={games.today} />,
    nextGame: () => (
      <HomeModule key="nextGame" name="next-game" title={TITLES.nextGame} link={{ to: '/predictions/games', label: 'All next-game projections' }}
        lead="Projected from recent form, rest, opponent and injuries.">
        <NextGamePreview onPlayerClick={onPlayerClick} onLoaded={onContentChange} isLoggedIn={isLoggedIn} />
      </HomeModule>
    ),
    leaders: () => (
      <HomeModule key="leaders" name="leaders" title={TITLES.leaders} link={{ to: '/predictions', label: 'All season predictions' }}
        lead="Who our model projects to lead this season, based on past seasons' stats.">
        <AIPredictions onPlayerClick={onPlayerClick} onContentChange={onContentChange} />
      </HomeModule>
    ),
    reportCard: () => <HomeReportCard key="reportCard" onContentChange={onContentChange} />,
  };

  return (
    <>
      <div className="home-section hm-control">
        <div className="hm-inner">
          <div className="hm-control-line">
            {reason && <p className="hm-control-reason">{reason}</p>}
            <button type="button" className="hm-control-btn" aria-expanded={customizing} aria-controls={panelId}
              onClick={toggleCustomizing}>
              Customize
            </button>
          </div>
          <div id={panelId} className="hm-control-panel" hidden={!customizing}>
            <button type="button" role="switch" aria-checked={prefs.personalized} className="hm-switch" onClick={toggle}>
              <span className="hm-switch-track" aria-hidden="true" />
              Put what I open most first
            </button>
            <button type="button" className="hm-control-btn" onClick={reset}>Reset</button>
            <p>
              Uses the days you opened each area in the last two weeks, kept on this device only. Dragging a section to a new
              place turns this off{isLoggedIn ? ' and saves your order to your account, for every device you sign in on' : ''}.
            </p>
            {/* The DOM keeps the saved order while a tile moves (so it keeps pointer capture and focus);
                CSS order draws each tile in its place. */}
            <ol ref={listRef} className="hm-drag-list" aria-label="Section order">
              {order.map(id => {
                const at = shown.indexOf(id);
                const isHeld = drag?.id === id;
                return (
                  <li key={id} ref={el => { itemEls.current[id] = el; }} className={isHeld ? 'is-held' : undefined} style={{ order: at }}>
                    <div ref={el => { tileEls.current[id] = el; }} className="hm-drag" role="button" tabIndex={0}
                      aria-roledescription="draggable section" aria-describedby={hintId} aria-pressed={isHeld || undefined}
                      onKeyDown={event => onTileKeyDown(event, id)} onBlur={() => onTileBlur(id)} onPointerDown={event => onTilePointerDown(event, id)}
                      onPointerMove={onTilePointerMove} onPointerUp={onTilePointerUp} onPointerCancel={onTilePointerCancel}>
                      <span className="hm-drag-at" aria-hidden="true" data-numeric>{at + 1}</span>
                      <span className="hm-drag-name">{TITLES[id]}</span>
                      <span className="hm-drag-grip" ref={el => { gripEls.current[id] = el; }} aria-hidden="true">
                        <svg viewBox="0 0 12 18" focusable="false">
                          {[3, 9, 15].flatMap(cy => [3, 9].map(cx => <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r="1.6" />))}
                        </svg>
                      </span>
                    </div>
                  </li>
                );
              })}
            </ol>
            <p id={hintId} className="visually-hidden">
              Press Space or Enter to pick up a section, the arrow keys to slide it, Space or Enter to drop it, or Escape to put it back.
            </p>
          </div>
          <p className={message.failed ? undefined : 'visually-hidden'} role="status">{message.text}</p>
        </div>
      </div>
      {order.map(id => modules[id]())}
    </>
  );
}
