import { useState } from "react";
import { Link, useLocation } from "react-router-dom";
import "./Auth.css";
import { enterDelay } from "../utils/scrollReveal";
import { requestPasswordReset } from "../utils/auth";

const ForgotPassword = () => {
  const location = useLocation();
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [sentTo, setSentTo] = useState("");

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setSentTo("");
    setLoading(true);
    const result = await requestPasswordReset(email);
    setLoading(false);
    if (result.success) setSentTo(email.trim());
    else setError(result.message || "Couldn't send the link. Please try again.");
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
              onChange={(e) => { setEmail(e.target.value); setError(""); }}
              required
              placeholder="Enter your email"
              disabled={loading}
            />
          </div>
          {/* Never says whether the account exists: that would let anyone check who has one. */}
          {sentTo && (
            <div className="auth-notice" role="status">
              If {sentTo} has an account, a reset link is on its way. It works for 30 minutes. If nothing
              arrives, check your spam folder and that the email is typed exactly as you signed up with it.
            </div>
          )}
          {error && (
            <div className="auth-error" role="alert">
              {error}
            </div>
          )}
          <button type="submit" className="auth-submit" disabled={loading}>
            {loading ? "SENDING..." : "SEND RESET LINK"}
          </button>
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
