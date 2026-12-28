import { useState } from "react";
import { Link, useLocation } from "react-router-dom";
import "./Auth.css";
import AuthMessage from "../components/AuthMessage";
import AuthSubmit from "../components/AuthSubmit";
import { enterDelay } from "../utils/scrollReveal";
import { requestPasswordReset } from "../utils/auth";

const ForgotPassword = () => {
  const location = useLocation();
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [loading, setLoading] = useState(false);
  const [sentTo, setSentTo] = useState("");

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    const result = await requestPasswordReset(email);
    setLoading(false);
    // The last answer stays up until this one, so asking again doesn't blink.
    setAttempt(attempt + 1);
    setSentTo(result.success ? email.trim() : "");
    setError(result.success ? "" : result.message || "Couldn't send the link. Please try again.");
  };

  return (
    <main className="auth-page">
      <div className="auth-card">
        <header className="auth-head">
          <span className="cv-section-badge" data-slot="eyebrow" data-enter>ACCOUNT RECOVERY</span>
          <h1 className="auth-title" data-slot="display-heading" data-enter style={enterDelay(1)}>
            Forgot <span className="text-ember">password</span>
          </h1>
          <p className="auth-lead" data-slot="lead" data-enter style={enterDelay(2)}>
            Enter your email and we'll send you a link to choose a new one.
          </p>
        </header>
        <form className="auth-form" data-enter style={enterDelay(3)} onSubmit={handleSubmit}>
          <div className="auth-field">
            <label htmlFor="email">EMAIL</label>
            <input
              type="email"
              id="email"
              name="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              placeholder="Enter your email"
              readOnly={loading}
            />
          </div>
          {/* Never says whether the account exists: that would let anyone check who has one. */}
          {sentTo && (
            <AuthMessage tone="notice" attempt={attempt}>
              If {sentTo} has an account, a reset link is on its way. It works for 30 minutes. If nothing
              arrives, check your spam folder and that the email is typed exactly as you signed up with it.
            </AuthMessage>
          )}
          {error && <AuthMessage tone="error" attempt={attempt}>{error}</AuthMessage>}
          <AuthSubmit loading={loading} busyLabel="SENDING...">SEND RESET LINK</AuthSubmit>
        </form>
        <div className="auth-footer" data-enter style={enterDelay(4)}>
          <Link to="/login" state={{ from: location.state?.from || "/" }} className="auth-link">
            Back to Login
          </Link>
        </div>
      </div>
    </main>
  );
};

export default ForgotPassword;
