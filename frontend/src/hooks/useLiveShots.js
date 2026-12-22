import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * useLiveShots — plays new shots one at a time, so the court reads as a sequence instead of
 * a burst. This is a small queue:
 *
 *   new shots arrive (a poll can bring several)  ->  wait in `queue`
 *   one at a time:  queue -> `flight` (the ball is in the air) -> `live` (highlighted, for VISIBLE_MS) -> a normal dot
 *
 * Before this, every new shot popped at the same instant and only the newest one got a ball.
 *
 * When `active` is false (All-shots mode, or a scheduled game) nothing is tracked. The
 * first time it becomes active, the shots already there are the baseline: history is never replayed.
 *
 * Returns:
 *   live         — [{ index, _fading }] recent dots (index = position in the source shots array);
 *                  _fading means its highlight is over
 *   pending      — indices still waiting or in the air: the chart must not draw them as dots yet
 *   flight       — { index, key, speed } for the shot in the air right now, or null
 *   finishFlight — call when the ball animation ends; moves the shot into `live`
 */
const VISIBLE_MS = 7000;
const FADE_MS = 1200;
const GAP_MS = 160;     // breathing room between two shots
const BACKLOG = 4;      // with this many shots waiting, play at double speed so the court never lags far behind

export function useLiveShots(shots = [], active = false) {
  const [live, setLive] = useState([]);
  const [queue, setQueue] = useState([]);
  const [flight, setFlight] = useState(null);
  const timersRef = useRef([]);
  const seenRef = useRef(0);       // how many shots have been queued or skipped as history
  const primedRef = useRef(false); // has the baseline been taken since becoming active?
  const flightRef = useRef(null);  // the same as `flight`, readable synchronously from callbacks
  const keyRef = useRef(0);

  const clearTimers = useCallback(() => {
    timersRef.current.forEach(clearTimeout);
    timersRef.current = [];
  }, []);

  // Inactive: forget everything. The next activation starts from whatever is there then.
  useEffect(() => {
    if (active) return;
    clearTimers();
    primedRef.current = false;
    flightRef.current = null;
    setLive(list => (list.length ? [] : list));
    setQueue(list => (list.length ? [] : list));
    setFlight(null);
  }, [active, clearTimers]);

  // New shots join the back of the queue.
  useEffect(() => {
    if (!active) return;
    if (!primedRef.current) {
      primedRef.current = true;
      seenRef.current = shots.length;
      return;
    }
    if (shots.length < seenRef.current) seenRef.current = 0; // another game, or the list was rebuilt
    if (shots.length === seenRef.current) return;
    const fresh = [];
    for (let index = seenRef.current; index < shots.length; index += 1) fresh.push(index);
    seenRef.current = shots.length;
    setQueue(waiting => [...waiting, ...fresh]);
  }, [shots, active]);

  // Start the next shot once the court is free.
  useEffect(() => {
    if (!active || flight || !queue.length) return undefined;
    const timer = setTimeout(() => {
      const [next, ...rest] = queue;
      keyRef.current += 1;
      const started = { index: next, key: keyRef.current, speed: rest.length >= BACKLOG ? 2 : 1 };
      flightRef.current = started;
      setQueue(rest);
      setFlight(started);
    }, GAP_MS);
    return () => clearTimeout(timer);
  }, [active, flight, queue]);

  const finishFlight = useCallback(() => {
    const done = flightRef.current;
    if (!done) return;
    flightRef.current = null;
    setFlight(null);
    setLive(list => (list.some(s => s.index === done.index) ? list : [...list, { index: done.index, _fading: false }]));
    timersRef.current.push(
      setTimeout(() => setLive(list => list.map(s => (s.index === done.index ? { ...s, _fading: true } : s))), VISIBLE_MS),
      setTimeout(() => setLive(list => list.filter(s => s.index !== done.index)), VISIBLE_MS + FADE_MS),
    );
  }, []);

  useEffect(() => clearTimers, [clearTimers]);

  const pending = flight ? [...queue, flight.index] : queue;
  return { live, pending, flight, finishFlight };
}
