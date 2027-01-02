import React, { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import "./Auth.css";
import { enterDelay } from "../utils/scrollReveal";
import { isAuthenticated, login } from "../utils/auth";

const Login = () => {
  const navigate = useNavigate();
  const request = useRef(null);
  useEffect(() => () => request.current?.abort(), []);
  const location = useLocation();
  // Return the user to the page they were trying to view before being prompted
  // to sign in. Falls back to home.
  const redirectTo = location.state?.from || "/";
  const [formData, setFormData] = useState({
    email: "",
    password: "",
  });

  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const handleChange = (e) => {
    setFormData({
      ...formData,
      [e.target.name]: e.target.value,
    });
    setError("");
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setLoading(true);

    const controller = new AbortController();
    request.current = controller;
    const result = await login(formData.email, formData.password, controller.signal);

    if (controller.signal.aborted) return;
    setLoading(false);

    if (result.success) {
      navigate(redirectTo, { replace: true });
    } else {
      setError(result.message || "Login failed. Please try again.");
    }
  };

  return (
    <main className="auth-page">
      <div className="auth-card">
        <header className="auth-head">
          <span className="cv-section-badge" data-slot="eyebrow" data-enter>ACCESS PORTAL</span>
          <h1 className="auth-title" data-slot="display-heading" data-enter style={enterDelay(1)}>
            Log <span className="text-ember">in</span>
          </h1>
          <p className="auth-lead" data-slot="lead" data-enter style={enterDelay(2)}>
            Sign in to keep your saved players in sync.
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
              value={formData.email}
              onChange={handleChange}
              required
              placeholder="Enter your email"
              disabled={loading}
            />
          </div>
          <div className="auth-field">
            <label htmlFor="password">PASSWORD</label>
            <input
              type="password"
              id="password"
              name="password"
              autoComplete="current-password"
              value={formData.password}
              onChange={handleChange}
              required
              placeholder="Enter your password"
              disabled={loading}
            />
          </div>
          <Link to="/forgot-password" state={{ from: redirectTo }} className="auth-link auth-forgot">
            Forgot password?
          </Link>
          {location.state?.passwordReset && !error && (
            <div className="auth-notice" role="status">
              Password changed. Log in with your new one.
            </div>
          )}
          {error && (
            <div className="auth-error" role="alert">
              {error}
            </div>
          )}
          <button type="submit" className="auth-submit" disabled={loading}>
            {loading ? "LOGGING IN..." : "LOGIN"}
          </button>
        </form>
        <div className="auth-footer" data-enter style={enterDelay(4)}>
          {!isAuthenticated() && <p>
            Don't have an account?{" "}
            <Link to="/create-account" state={{ from: redirectTo }} className="auth-link">
              Create Account
            </Link>
          </p>}
          <Link to="/" className="auth-link">
            Back to Home
          </Link>
        </div>
      </div>
    </main>
  );
};

export default Login;
