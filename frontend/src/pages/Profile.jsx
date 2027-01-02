import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import PageHero from '../components/PageHero';
import { API_ENDPOINTS, buildApiUrl } from '../config/api';
import useSession from '../hooks/useSession';
import { expireSession, getAccountKey, getAuthToken, isCurrentSession, setScoring } from '../utils/auth';
import { SCORING_STATS, scoringFormula } from '../utils/fantasy';
import { forgetHomeAccount } from '../utils/homeModules';
import { enterDelay } from '../utils/scrollReveal';
import './Profile.css';
import AppearancePreferences from '../components/AppearancePreferences';

// Account settings. Today that is fantasy scoring: a platform preset or custom points per stat,
// saved to the account (PUT /api/profile/scoring) and mirrored onto the stored user, which is
// where main.jsx reads it to send with every API request.
function Profile() {
  const { isLoggedIn, user, accountKey } = useSession();
  const [expired, setExpired] = useState(false);

  if (!isLoggedIn) {
    return (
      <main className="profile-page">
        <div className="profile-shell">
          <PageHero eyebrow="PROFILE" title="Your" accent="profile" lead={expired ? 'Your session expired. Log in again to see your scoring.'
            : 'Sign in to choose how fantasy points are scored.'} />
          <AppearancePreferences />
          <section className="profile-card profile-signin" data-enter style={enterDelay(1)}>
            <p>Your fantasy scoring is saved to your account, so it follows you to every device.</p>
            <Link to="/login" state={{ from: '/profile' }} className="profile-button">Log in</Link>
          </section>
        </div>
      </main>
    );
  }

  // Keyed by account: one person's weights or typed password must not carry over to the next.
  return <AccountSettings key={accountKey} user={user} onExpired={() => setExpired(true)} />;
}

function AccountSettings({ user, onExpired }) {
  const [presets, setPresets] = useState([]);
  const [choice, setChoice] = useState('fanduel');
  const [weights, setWeights] = useState({});
  const [status, setStatus] = useState({ kind: 'loading', message: '' });
  // Account deletion: a two-step control (reveal, then confirm with the password) so one stray
  // click can't erase an account. The server re-checks the password too.
  const navigate = useNavigate();
  const isOpen = useRef(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteStatus, setDeleteStatus] = useState({ kind: 'idle', message: '' });

  // A stored token may no longer be accepted by the server (tokens expire after 24 hours). On 401, drop
  // the token that request used, which shows the sign-in prompt, unless there has been a new login
  // since. Also called for a successful answer that no longer belongs to the current session, which
  // must not be applied to it.
  const endSession = (token, report = setStatus) => {
    if (expireSession(token)) onExpired();
    else report({ kind: 'error', message: 'Your sign-in changed. Please try again.' });
  };

  useEffect(() => {
    isOpen.current = true;
    const controller = new AbortController();
    (async () => {
      const token = getAuthToken();
      try {
        const response = await fetch(buildApiUrl('profile/scoring'), { signal: controller.signal });
        if (controller.signal.aborted) return;
        if (response.status === 401) return endSession(token);
        if (!response.ok) throw new Error(`Status ${response.status}`);
        const data = await response.json();
        if (controller.signal.aborted) return;
        if (!isCurrentSession(token)) return endSession(token);
        setPresets(data.presets || []);
        setChoice(data.scoring.preset);
        setWeights(data.scoring.weights);
        setScoring(data.scoring);
        setStatus({ kind: 'idle', message: '' });
      } catch (err) {
        if (err.name !== 'AbortError') setStatus({ kind: 'error', message: 'Could not load your settings.' });
      }
    })();
    return () => { isOpen.current = false; controller.abort(); };
    // Once per account: AccountSettings is keyed by it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const choosePreset = (preset) => {
    setChoice(preset.id);
    setWeights(preset.weights);
    setStatus({ kind: 'idle', message: '' });
  };

  // Custom starts from whatever is selected, so "ESPN but points are worth 2" is one edit.
  const chooseCustom = () => {
    setChoice('custom');
    setStatus({ kind: 'idle', message: '' });
  };

  const setWeight = (key, value) => {
    setChoice('custom');
    setWeights(current => ({ ...current, [key]: value }));
    setStatus({ kind: 'idle', message: '' });
  };

  const invalid = choice === 'custom'
    && SCORING_STATS.some(({ key }) => weights[key] === '' || !Number.isFinite(Number(weights[key])));

  const save = async () => {
    const token = getAuthToken();
    setStatus({ kind: 'saving', message: 'Saving…' });
    const body = choice === 'custom'
      ? { preset: 'custom', weights: Object.fromEntries(SCORING_STATS.map(({ key }) => [key, Number(weights[key])])) }
      : { preset: choice };
    try {
      const response = await fetch(buildApiUrl('profile/scoring'), {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (response.status === 401) return endSession(token);
      // A proxy error page (HTML 502) is not JSON; fall back to the generic message below.
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.success) throw new Error(data.message || 'Could not save your settings.');
      if (!isCurrentSession(token)) return endSession(token);
      const stored = setScoring(data.scoring);
      setWeights(data.scoring.weights);
      setStatus(stored
        ? { kind: 'saved', message: `Saved. Fantasy points now use ${data.scoring.label} scoring.` }
        : { kind: 'error', message: "Saved to your account, but this browser couldn't store it, so pages here may still use your previous scoring." });
    } catch (err) {
      setStatus({ kind: 'error', message: err.message || 'Could not save your settings.' });
    }
  };

  const cancelDelete = () => {
    setConfirmingDelete(false);
    setDeletePassword('');
    setDeleteStatus({ kind: 'idle', message: '' });
  };

  const deleteAccount = async (event) => {
    event.preventDefault();
    const token = getAuthToken();
    const account = getAccountKey();
    setDeleteStatus({ kind: 'saving', message: 'Deleting…' });
    try {
      const response = await fetch(API_ENDPOINTS.deleteAccount, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: deletePassword }),
      });
      if (response.status === 401) return endSession(token, setDeleteStatus);
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.success) throw new Error(data.message || 'Could not delete your account.');
      forgetHomeAccount(account);
      // Someone else signed in (or this person signed out) while deleting: leave them as they are.
      if (getAccountKey() !== account) return;
      // Deleting an account ends all its sign-ins, so a newer token of the same person goes too.
      expireSession(getAuthToken());
      if (isOpen.current) navigate('/', { replace: true });
    } catch (err) {
      setDeleteStatus({ kind: 'error', message: err.message || 'Could not delete your account.' });
    }
  };

  return (
    <main className="profile-page">
      <div className="profile-shell">
        <PageHero
          eyebrow="PROFILE"
          title="Your"
          accent="profile"
          lead={user ? `${user.first_name} ${user.last_name} · ${user.email}` : undefined}
        />

        <AppearancePreferences />
        <section className="profile-card" aria-labelledby="profile-scoring-title" data-enter style={enterDelay(1)}>
          <p className="profile-eyebrow">FANTASY</p>
          <h2 id="profile-scoring-title">Scoring</h2>
          <p className="profile-note">
            Used for every fantasy point on the site: game logs, box scores, the Stats rankings and projected
            fantasy points. Only PTS, REB, AST, STL, BLK and TOV are scored, because those are the stats the
            model predicts. Presets marked <em>approx.</em> also score shooting or bonuses on their platform.
          </p>

          {status.kind === 'loading' ? <p className="profile-status">Loading…</p> : presets.length === 0 ? (
            // The saved setting never loaded, so there is nothing safe to edit: saving now would
            // overwrite the account's preset with this form's FanDuel placeholder.
            <p className="profile-status error" role="status">{status.message}</p>
          ) : (
            <>
              <div className="profile-presets" role="radiogroup" aria-label="Scoring preset">
                {presets.map(preset => (
                  <button
                    key={preset.id}
                    type="button"
                    role="radio"
                    aria-checked={choice === preset.id}
                    className={`profile-preset ${choice === preset.id ? 'active' : ''}`}
                    disabled={status.kind === 'saving'}
                    onClick={() => choosePreset(preset)}
                  >
                    <span className="profile-preset-name">
                      {preset.label}{preset.id === 'fanduel' && ' (default)'}
                      {!preset.exact && <span className="profile-badge">approx.</span>}
                    </span>
                    <span className="profile-preset-formula">{scoringFormula(preset.weights)}</span>
                  </button>
                ))}
                <button
                  type="button"
                  role="radio"
                  aria-checked={choice === 'custom'}
                  className={`profile-preset ${choice === 'custom' ? 'active' : ''}`}
                  disabled={status.kind === 'saving'}
                  onClick={chooseCustom}
                >
                  <span className="profile-preset-name">Custom</span>
                  <span className="profile-preset-formula">Your league's own points per stat</span>
                </button>
              </div>

              <fieldset className="profile-weights" disabled={status.kind === 'saving'}>
                <legend>Points per stat{choice !== 'custom' && ' (edit any to switch to Custom)'}</legend>
                {SCORING_STATS.map(({ key, label }) => (
                  <label key={key} className="profile-weight">
                    <span>{label}</span>
                    <input
                      type="number"
                      step="0.05"
                      min="-100"
                      max="100"
                      value={weights[key] ?? ''}
                      onChange={event => setWeight(key, event.target.value)}
                    />
                  </label>
                ))}
              </fieldset>

              <p className="profile-formula" data-numeric>
                FPTS = {invalid ? '…' : scoringFormula(Object.fromEntries(SCORING_STATS.map(({ key }) => [key, Number(weights[key])])))}
              </p>

              <div className="profile-actions">
                <button type="button" className="profile-button" onClick={save} disabled={invalid || status.kind === 'saving'}>
                  Save scoring
                </button>
                {status.message && (
                  <span className={`profile-status ${status.kind}`} role="status">{status.message}</span>
                )}
              </div>
            </>
          )}
        </section>

        <section className="profile-card profile-danger" aria-labelledby="profile-delete-title" data-enter style={enterDelay(2)}>
          <p className="profile-eyebrow">ACCOUNT</p>
          <h2 id="profile-delete-title">Delete account</h2>
          <p className="profile-note">
            Permanently deletes your account: your name, email and password, the players you've saved, your fantasy
            scoring setting, your home page order and every sign-in. This can't be undone.
          </p>
          {confirmingDelete ? (
            <form className="profile-delete-confirm" onSubmit={deleteAccount}>
              <label className="profile-delete-label" htmlFor="profile-delete-password">
                Enter your password to confirm
              </label>
              <input
                id="profile-delete-password"
                className="profile-delete-input"
                type="password"
                autoComplete="current-password"
                value={deletePassword}
                onChange={event => setDeletePassword(event.target.value)}
                autoFocus
              />
              <div className="profile-actions">
                <button
                  type="submit"
                  className="profile-button-danger"
                  disabled={!deletePassword || deleteStatus.kind === 'saving'}
                >
                  Delete my account permanently
                </button>
                <button type="button" className="profile-button-ghost" onClick={cancelDelete}>
                  Cancel
                </button>
                {deleteStatus.message && (
                  <span className={`profile-status ${deleteStatus.kind}`} role="status">{deleteStatus.message}</span>
                )}
              </div>
            </form>
          ) : (
            <button type="button" className="profile-button-danger" onClick={() => setConfirmingDelete(true)}>
              Delete account
            </button>
          )}
        </section>
      </div>
    </main>
  );
}

export default Profile;
