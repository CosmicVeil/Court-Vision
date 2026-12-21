import { useEffect, useSyncExternalStore } from 'react';
import { getFavoritesView, loadFavorites, subscribeFavorites } from '../utils/favoritesStore';

// The signed-in account's favourites, live: { status, favorites, ids, message, browserCount, importing }.
// Never loads anything itself, so it is safe to use on every page.
export const useFavoritesView = () => useSyncExternalStore(subscribeFavorites, getFavoritesView, getFavoritesView);

// The same, for pages that show favourites: loads the list for each new session, and refreshes it
// whenever such a page opens, so changes made on another device turn up.
export default function useFavorites() {
  const view = useFavoritesView();
  useEffect(() => { loadFavorites(); }, [view.session]);
  return view;
}
