import { useCallback, useEffect, useState } from 'react';
import { buildApiUrl } from '../config/api';
import { loadHomeGames } from '../utils/homeGames';

// One request for today's games, shared by everything on Home that needs them.
export default function useHomeGames() {
  const [state, setState] = useState({ status: 'loading', today: null, games: [] });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const load = async endpoint => {
      const response = await fetch(buildApiUrl(endpoint), { signal: controller.signal });
      if (!response.ok) throw new Error(`${endpoint} failed with ${response.status}`);
      return response.json();
    };
    loadHomeGames(load).then(next => {
      if (controller.signal.aborted) return;
      if (next.error) console.error('Home games fetch failed', next.error);
      setState(next);
    });
    return () => controller.abort();
  }, [attempt]);

  const retry = useCallback(() => {
    setState({ status: 'loading', today: null, games: [] });
    setAttempt(count => count + 1);
  }, []);

  return { ...state, retry };
}
