import { useEffect, useRef, useState } from 'react';

/**
 * useCallout — during a live game, surface the newest "key event" (made 3, dunk, basket,
 * steal, block) as one card over the court, then slide it away.
 *
 * Returns: { play, side, leaving } | null
 *   play    — the originating play object (category, player, team, scoreValue)
 *   side    — 'home' | 'away'
 *   leaving — true for the last LEAVE_MS, so CSS can play the exit animation
 *
 * `delayMs` holds back cards for scoring plays so the card lands as the ball drops in,
 * not before it has been thrown. Steals and blocks show straight away.
 *
 * When `active` is false, always returns null.
 */
const CALLOUT_MS = 3200;
const LEAVE_MS = 260;
const KEY_CATEGORIES = new Set(['three', 'dunk', 'steal', 'block', 'score']);
const SHOT_CATEGORIES = new Set(['three', 'dunk', 'score']);

export function useCallout(plays = [], teams = {}, active = false, delayMs = 0) {
  const [callout, setCallout] = useState(null);
  const lastIdRef = useRef(null);
  const initRef = useRef(false);
  const timersRef = useRef([]);

  const clearTimers = () => {
    timersRef.current.forEach(clearTimeout);
    timersRef.current = [];
  };

  useEffect(() => {
    if (!active) {
      setCallout(null);
      clearTimers();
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
      clearTimers();
      const show = () => {
        setCallout({ play: keyPlay, side, leaving: false });
        timersRef.current.push(
          setTimeout(() => setCallout(c => (c ? { ...c, leaving: true } : c)), CALLOUT_MS),
          setTimeout(() => setCallout(null), CALLOUT_MS + LEAVE_MS),
        );
      };
      const wait = SHOT_CATEGORIES.has(keyPlay.category) ? delayMs : 0;
      if (wait > 0) timersRef.current.push(setTimeout(show, wait));
      else show();
    }
  }, [plays, teams, active, delayMs]);

  useEffect(() => clearTimers, []);

  return callout;
}
