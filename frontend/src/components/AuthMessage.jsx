// The answer to an account form: tone "error" or "notice". It opens smoothly, pushing the button down
// instead of jumping it. Give a new `attempt` with each answer: when the answer is the same as before,
// the message stays open and only its text fades in again (and screen readers hear it again).
export default function AuthMessage({ tone, attempt, children }) {
  return (
    <div className="auth-message">
      <div className="auth-message-clip">
        <div key={attempt} className={`auth-${tone}`} role={tone === "error" ? "alert" : "status"}>
          {children}
        </div>
      </div>
    </div>
  );
}
