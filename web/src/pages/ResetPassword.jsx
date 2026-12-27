import { useState, useEffect } from "react";
import { useAuth } from "../auth";
import { useNavigate, Link } from "react-router-dom";
import { recoveryUser } from "../lib/supabase";

export default function ResetPassword() {
  const { updatePassword, loading, session } = useAuth();
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [err, setErr] = useState("");
  const [success, setSuccess] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const nav = useNavigate();
  const [recoveryId, setRecoveryId] = useState(undefined);
  useEffect(() => {
    recoveryUser.then(setRecoveryId);
  }, []);
  const hasToken = Boolean(recoveryId && recoveryId === session?.user.id);
  if (loading || recoveryId === undefined) return <p role="status">Checking reset link...</p>;
  if (!hasToken && !success && !isLoading) return (
    <main role="alert">
      Invalid or expired reset link. <Link to="/forgot-password">Request a new link</Link>
    </main>
  );

  async function onSubmit(e) {
    e.preventDefault();
    setErr("");
    setSuccess(false);

    if (!password) {
      setErr("Please enter a new password");
      return;
    }

    if (password.length < 6) {
      setErr("Password must be at least 6 characters");
      return;
    }

    if (password !== confirmPassword) {
      setErr("Passwords do not match");
      return;
    }

    // Ensure we have a session before attempting to update password
    if (!hasToken) {
      setErr("Auth session missing! Please click the reset link from your email again.");
      return;
    }

    setIsLoading(true);
    try {
      await updatePassword(password, recoveryId);
      setSuccess(true);
      // Redirect to login after 2 seconds
      setTimeout(() => {
        nav("/login", { replace: true });
      }, 2000);
    } catch (e) {
      const errorMsg = e?.message || "Failed to reset password";
      if (errorMsg.includes("expired") || errorMsg.includes("invalid") || errorMsg.includes("token") || errorMsg.includes("session")) {
        setErr("This reset link has expired or is invalid. Please request a new password reset link.");
      } else {
        setErr(errorMsg);
      }
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <div className="auth-shell">
      <div className="auth-card">
        <h1 className="auth-title">Reset Password</h1>
        <p className="auth-sub">Enter your new password below.</p>

        {success ? (
          <div style={{ textAlign: "center" }}>
            <div style={{ 
              marginBottom: "20px", 
              padding: "16px", 
              background: "var(--success-bg)", 
              borderRadius: "12px",
              border: "1px solid var(--success)"
            }}>
              <p style={{ margin: 0, color: "var(--success)", fontWeight: 600 }}>
                ✓ Password reset successfully!
              </p>
              <p style={{ margin: "8px 0 0", color: "var(--muted)", fontSize: "14px" }}>
                Redirecting to login page...
              </p>
            </div>
            <Link 
              to="/login" 
              className="btn btn-primary" 
              style={{ 
                textDecoration: "none", 
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                width: "100%",
                marginTop: "8px"
              }}
            >
              Go to Login
            </Link>
          </div>
        ) : (
          <form onSubmit={onSubmit} className="form-grid">
            <label className="label">
              <span>New Password</span>
              <input
                className="input"
                type="password"
                placeholder="Enter new password (min 6 characters)"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                disabled={isLoading}
              />
            </label>

            <label className="label">
              <span>Confirm Password</span>
              <input
                className="input"
                type="password"
                placeholder="Confirm new password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                disabled={isLoading}
              />
            </label>

            {err && <div className="err">{err}</div>}

            <button 
              type="submit" 
              className="btn btn-primary" 
              style={{ marginTop: 4 }}
              disabled={isLoading || !hasToken || !session}
            >
              {isLoading ? "Resetting Password..." : "Reset Password"}
            </button>
          </form>
        )}

        <p className="auth-foot">
          Remember your password? <Link to="/login" className="link">Log in</Link>
        </p>
      </div>
    </div>
  );
}
