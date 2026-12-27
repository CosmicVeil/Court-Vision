import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import "./Auth.css";
import { enterDelay } from "../utils/scrollReveal";
import { resetPassword } from "../utils/auth";
import { clearResetToken, takeResetToken } from "../utils/resetToken";

const FIELDS = [
  { name: "password", label: "NEW PASSWORD", placeholder: "Enter a new password" },
  { name: "confirmPassword", label: "CONFIRM PASSWORD", placeholder: "Confirm your new password" },
];

const ResetPassword = () => {
  const navigate = useNavigate();
  const { hash } = useLocation();
  const [token, setToken] = useState(takeResetToken);
  const [formData, setFormData] = useState({ password: "", confirmPassword: "" });
  const [errors, setErrors] = useState({});
  const [submitError, setSubmitError] = useState("");
  const [loading, setLoading] = useState(false);

  // Opening a second link in this tab only changes the part after #, which doesn't reload the page.
  useEffect(() => { setToken(takeResetToken()); }, [hash]);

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
    setSubmitError("");
    const firstInvalid = FIELDS.find(({ name }) => newErrors[name]);
    if (firstInvalid) {
      document.getElementById(firstInvalid.name)?.focus();
      return;
    }

    setLoading(true);
    const result = await resetPassword(token, formData.password);
    setLoading(false);
    if (result.success) {
      clearResetToken();
      navigate("/login", { replace: true, state: { passwordReset: true } });
    } else {
      setSubmitError(result.message || "Couldn't change your password. Please try again.");
    }
  };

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
        {token && (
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
                  disabled={loading}
                />
                {errors[name] && <span className="auth-field-error" id={`${name}-error`}>{errors[name]}</span>}
              </div>
            ))}
            {submitError && (
              <div className="auth-error" role="alert">
                {submitError}
              </div>
            )}
            <button type="submit" className="auth-submit" disabled={loading}>
              {loading ? "SAVING..." : "CHANGE PASSWORD"}
            </button>
          </form>
        )}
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
