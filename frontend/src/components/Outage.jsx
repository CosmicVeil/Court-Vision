import { useState } from 'react';
import './Outage.css';

function RetryButton({ busy, onRetry, className }) {
  const [spinning, setSpinning] = useState(false);
  return (
    <button type="button" className={`outage-retry ${className}`} aria-busy={spinning && busy}
      onClick={() => { setSpinning(true); if (!busy) onRetry(); }}>
      {/* Stops at the end of a full turn once the answer is in, so it never snaps back. */}
      <span className="outage-retry-icon" aria-hidden="true" data-spinning={spinning ? '' : undefined}
        onAnimationIteration={() => { if (!busy) setSpinning(false); }}>↻</span>
      TRY AGAIN
    </button>
  );
}

// Shown instead of content that has never loaded, so an outage can't pass for "there is nothing".
// It stays up while a retry runs: only the button reacts, so a retry that fails again moves nothing.
export function OutageError({ title, children, busy, onRetry, as = 'h2' }) {
  const Heading = as;
  return (
    <div className="outage" role="alert">
      <Heading className="outage-title">{title}</Heading>
      <p>{children}</p>
      <RetryButton busy={busy} onRetry={onRetry} className="cta-button primary" />
    </div>
  );
}

// Sits above content that is older than it should be. Always mounted, so it can open and close
// smoothly. Screen readers get a copy that exists only while it is open. onRetry adds a button.
export function StaleNotice({ open, busy, onRetry, children }) {
  return (
    <div className="stale-notice" data-open={open ? '' : undefined} inert={!open}>
      <div className="stale-notice-clip">
        <div className="stale-notice-box">
          <p aria-hidden="true">{children}</p>
          {onRetry && <RetryButton busy={busy} onRetry={onRetry} className="stale-notice-retry" />}
        </div>
      </div>
      <span className="visually-hidden" role="status">{open ? children : ''}</span>
    </div>
  );
}
