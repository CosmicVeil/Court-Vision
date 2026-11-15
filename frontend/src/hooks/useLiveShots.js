import { useEffect, useRef, useState } from 'react';

/**
 * useLiveShots — in live mode, surface only the most recent shots so they can
 * "pop" on the court and then fade out, rather than showing the whole game.
 *
 * As new shots arrive (list grows), each new shot is shown for VISIBLE_MS, then
 * marked `_fading` for FADE_MS, then removed. When `active` is false (All-shots
 * mode or a scheduled game) nothing is tracked and an empty list is returned.
 *
 * Returns: array of { index, _fading } — the parent matches by `index` against
 * its projected shots. `index` is the shot's position in the source array.
 */
const VISIBLE_MS = 6000;
const FADE_MS = 1500;

export function useLiveShots(shots = [], active = false) {
  const [live, setLive] = useState([]);
  const timersRef = useRef([]);
  const seenRef = useRef(0);

  // Reset everything when live mode turns off or the game changes (list shrinks).
  useEffect(() => {
    if (!active) {
      timersRef.current.forEach(clearTimeout);
      timersRef.current = [];
      seenRef.current = shots.length; // treat existing shots as already seen
      setLive([]);
    }
  }, [active, shots.length]);

  useEffect(() => {
    if (!active) return undefined;

    // First activation: don't replay history, start from the current end.
    if (seenRef.current > shots.length) seenRef.current = 0;
    const startFrom = seenRef.current;
    const fresh = shots.slice(startFrom);
    seenRef.current = shots.length;

    fresh.forEach((_, offset) => {
      const index = startFrom + offset;
      setLive(prev => (prev.some(s => s.index === index)
        ? prev
        : [...prev, { index, _fading: false }]));

      const fadeTimer = setTimeout(() => {
        setLive(prev => prev.map(s => (s.index === index ? { ...s, _fading: true } : s)));
      }, VISIBLE_MS);

      const removeTimer = setTimeout(() => {
        setLive(prev => prev.filter(s => s.index !== index));
      }, VISIBLE_MS + FADE_MS);

      timersRef.current.push(fadeTimer, removeTimer);
    });

    return undefined;
  }, [shots, active]);

  // Clear any pending timers on unmount.
  useEffect(() => () => timersRef.current.forEach(clearTimeout), []);

  return live;
}
