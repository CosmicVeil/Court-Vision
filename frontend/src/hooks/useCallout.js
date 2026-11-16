import { useEffect, useRef, useState } from 'react';

/**
 * useCallout — during a live game, briefly surface the newest "key event"
 * (made 3, dunk, steal, block) as a big callout over the court, then clear it.
 *
 * Returns: { play, side } | null
 *   play — the originating play object (has category, player, team, scoreValue)
 *   side — 'home' | 'away', so the chart can place it near that team's end
 *
 * When `active` is false, always returns null.
 */
const CALLOUT_MS = 3500;
const KEY_CATEGORIES = new Set(['three', 'dunk', 'steal', 'block', 'score']);

export function useCallout(plays = [], teams = {}, active = false) {
  const [callout, setCallout] = useState(null);
  const lastIdRef = useRef(null);
  const initRef = useRef(false);
  const timerRef = useRef(null);

  useEffect(() => {
    if (!active) {
      setCallout(null);
      clearTimeout(timerRef.current);
      // Mark current tail as seen so re-activating doesn't replay old plays.
      lastIdRef.current = plays.length ? plays[plays.length - 1].id : null;
      initRef.current = true;
      return;
    }

    if (!plays.length) return;
    const newestId = plays[plays.length - 1].id;

    if (!initRef.current) {
      initRef.current = true;
      lastIdRef.current = newestId;
      return;
    }
    if (newestId === lastIdRef.current) return;

    const lastIndex = plays.findIndex(p => p.id === lastIdRef.current);
    const fresh = lastIndex >= 0 ? plays.slice(lastIndex + 1) : plays;
    const keyPlay = [...fresh].reverse().find(p => KEY_CATEGORIES.has(p.category));
    lastIdRef.current = newestId;

    if (keyPlay) {
      const side = keyPlay.team === teams.home ? 'home' : 'away';
      setCallout({ play: keyPlay, side });
      clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => setCallout(null), CALLOUT_MS);
    }
  }, [plays, teams, active]);

  useEffect(() => () => clearTimeout(timerRef.current), []);

  return callout;
}
