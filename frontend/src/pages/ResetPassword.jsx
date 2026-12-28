import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import "./Auth.css";
import AuthMessage from "../components/AuthMessage";
import AuthSubmit from "../components/AuthSubmit";
import { enterDelay } from "../utils/scrollReveal";
import { checkAuth, resetPassword } from "../utils/auth";
import { clearResetToken, takeResetToken } from "../utils/resetToken";

const FIELDS = [
  { name: "password", label: "NEW PASSWORD", placeholder: "Enter a new password" },
  { name: "confirmPassword", label: "CONFIRM PASSWORD", placeholder: "Confirm your new password" },
];

const ResetForm = ({ token }) => {
  const navigate = useNavigate();
  const [formData, setFormData] = useState({ password: "", confirmPassword: "" });
  const [errors, setErrors] = useState({});
  const [submitError, setSubmitError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [loading, setLoading] = useState(false);

  // False once this form is gone (another link was opened, or the page was left): a late answer must
  // not move the user off what they are doing now.
  const isOpen = useRef(false);
  useEffect(() => {
    isOpen.current = true;
    return () => { isOpen.current = false; };
  }, []);

  const handleChange = (e) => {
    setFormData({ ...formData, [e.target.name]: e.target.value });
    setErrors({ ...errors, [e.target.name]: "" });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const newErrors = {};
    // The server ignores spaces around a password, so they don't count towards its length.
    if (formData.password.trim().length < 6) newErrors.password = "Password must be at least 6 characters";
    if (formData.password !== formData.confirmPassword) newErrors.confirmPassword = "Passwords do not match";
    setErrors(newErrors);
    const firstInvalid = FIELDS.find(({ name }) => newErrors[name]);
    if (firstInvalid) {
      document.getElementById(firstInvalid.name)?.focus();
      return;
    }

    setLoading(true);
    const result = await resetPassword(token, formData.password);
    if (result.success) {
      clearResetToken(token);
      // The reset ended every session of that account. If this browser holds one, drop it; a session of
      // another account stays. Finished before Login opens: ending a session cancels a login in progress.
      await checkAuth();
      if (isOpen.current) navigate("/login", { replace: true, state: { passwordReset: true } });
    } else {
      setLoading(false);
      setAttempt(attempt + 1);
      setSubmitError(result.message || "Couldn't change your password. Please try again.");
    }
  };

  return (
    <form className="auth-form" data-enter style={enterDelay(3)} onSubmit={handleSubmit} noValidate>
      {FIELDS.map(({ name, label, placeholder }) => (
        <div className="auth-field" key={name}>
          <label htmlFor={name}>{label}</label>
          <input
            type="password"
            id={name}
            name={name}
            autoComplete="new-password"
            value={formData[name]}
            onChange={handleChange}
            required
            placeholder={placeholder}
            aria-invalid={Boolean(errors[name])}
            aria-describedby={errors[name] ? `${name}-error` : undefined}
            readOnly={loading}
          />
          {errors[name] && <span className="auth-field-error" id={`${name}-error`}>{errors[name]}</span>}
        </div>
      ))}
      {submitError && <AuthMessage tone="error" attempt={attempt}>{submitError}</AuthMessage>}
      <AuthSubmit loading={loading} busyLabel="SAVING...">CHANGE PASSWORD</AuthSubmit>
    </form>
  );
};

const ResetPassword = () => {
  const [token, setToken] = useState(takeResetToken);

  // Opening a second link in this tab, or going Back to the first, doesn't reload the page. Listened to
  // directly: with their tokens taken out, both have the same address, so useLocation sees no change.
  useEffect(() => {
    const update = () => setToken(takeResetToken());
    window.addEventListener("popstate", update);
    return () => window.removeEventListener("popstate", update);
  }, []);

  return (
    <main className="auth-page">
      <div className="auth-card">
        <header className="auth-head">
          <span className="cv-section-badge" data-slot="eyebrow" data-enter>ACCOUNT RECOVERY</span>
          <h1 className="auth-title" data-slot="display-heading" data-enter style={enterDelay(1)}>
            Reset <span className="text-ember">password</span>
          </h1>
          <p className="auth-lead" data-slot="lead" data-enter style={enterDelay(2)}>
            {token
              ? "Choose a new password. You'll be logged out on every device."
              : "Open the link in your reset email again, or ask for a new one."}
          </p>
        </header>
        {/* Keyed by token: another link may be for another account, so it starts with an empty form. */}
        {token && <ResetForm key={token} token={token} />}
        <div className="auth-footer" data-enter style={enterDelay(4)}>
          <Link to="/forgot-password" className="auth-link">
            Get a new link
          </Link>
          <Link to="/login" className="auth-link">
            Back to Login
          </Link>
        </div>
      </div>
    </main>
  );
};

export default ResetPassword;
