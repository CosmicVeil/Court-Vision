import { useState } from 'react';

// Shown instead of a game list that has never loaded, so an outage can't pass for a day without games.
// It stays up while a retry runs: only the button reacts, so a retry that fails again moves nothing.
export function GamesError({ title, children, busy, onRetry }) {
  const [spinning, setSpinning] = useState(false);
  return (
    <div className="no-games" role="alert">
      <h3>{title}</h3>
      <p>{children}</p>
      <button type="button" className="cta-button primary games-retry" aria-busy={spinning && busy}
        onClick={() => { setSpinning(true); if (!busy) onRetry(); }}>
        {/* Stops at the end of a full turn once the answer is in, so it never snaps back. */}
        <span className="games-retry-icon" aria-hidden="true" data-spinning={spinning ? '' : undefined}
          onAnimationIteration={() => { if (!busy) setSpinning(false); }}>↻</span>
        TRY AGAIN
      </button>
    </div>
  );
}

// Sits above games that did load but could not be refreshed. Always mounted, so it can open and close
// smoothly; the hidden copy is what screen readers hear, only when it appears.
export function StaleGamesNotice({ open }) {
  const text = "Couldn't refresh today's games, so these may be out of date. Trying again every 30 seconds.";
  return (
    <div className="games-stale" data-open={open ? '' : undefined}>
      <div className="games-stale-clip" aria-hidden="true"><p className="games-stale-text">{text}</p></div>
      <span className="visually-hidden" role="status">{open ? text : ''}</span>
    </div>
  );
}
