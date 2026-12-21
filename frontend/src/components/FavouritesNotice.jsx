import { useFavoritesView } from '../hooks/useFavorites';
import { declineImport, dismissFavoritesMessage, importBrowserFavorites } from '../utils/favoritesStore';
import './FavouritesNotice.css';

// Floats over any page: a favourite that couldn't be changed, and the one-time question about players
// saved in this browser before favourites moved to accounts. It gives only how many there are, never
// who, because they may belong to someone else who uses this browser.
export default function FavouritesNotice() {
  const { message, browserCount, importing } = useFavoritesView();
  const players = browserCount === 1 ? '1 saved player' : `${browserCount} saved players`;
  return (
    <div className="fav-notices">
      <div role="status">
        {message && (
          <div className="fav-notice">
            <p>{message}</p>
            <button type="button" onClick={dismissFavoritesMessage}>Dismiss</button>
          </div>
        )}
      </div>
      {browserCount > 0 && (
        <section className="fav-notice" aria-label="Saved players in this browser">
          <p>
            This browser has {players} from before favourites moved to accounts. Add them to yours?
            Choose No if someone else uses this browser and they aren&apos;t yours.
          </p>
          <div className="fav-notice-actions">
            <button type="button" className="is-primary" onClick={importBrowserFavorites} disabled={importing}>
              {importing ? 'Adding…' : 'Add to my account'}
            </button>
            <button type="button" onClick={declineImport} disabled={importing}>No</button>
          </div>
        </section>
      )}
    </div>
  );
}
