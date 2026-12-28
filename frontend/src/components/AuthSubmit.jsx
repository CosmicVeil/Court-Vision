// The submit button of the account forms. Both labels are always there, stacked, and Auth.css fades
// between them only once a request has taken a moment: a fast answer changes no text at all.
export default function AuthSubmit({ loading, busyLabel, children }) {
  return (
    <button type="submit" className="auth-submit" disabled={loading}>
      <span className="auth-submit-label" aria-hidden={loading}>{children}</span>
      <span className="auth-submit-busy" aria-hidden={!loading}>{busyLabel}</span>
    </button>
  );
}
