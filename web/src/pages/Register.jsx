import { destination } from "../destination";
import { useState, useEffect } from "react";
import { useAuth } from "../auth";
import { useNavigate, Link, useLocation } from "react-router-dom";

export default function Register() {
  const { registerUser, user, loading } = useAuth();
  const nav = useNavigate();
  const loc = useLocation();
  const from = destination(loc);
  const initialRole = new URLSearchParams(loc.search).get("role");

  // ALL HOOKS MUST BE CALLED BEFORE ANY CONDITIONAL RETURNS
  const [name, setName] = useState("");
  // Multi-select roles: array of selected roles
  const [selectedRoles, setSelectedRoles] = useState(
    ["tutor","student"].includes(initialRole) ? [initialRole] : ["student"]
  );
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [err, setErr] = useState("");
  const [isLoading, setIsLoading] = useState(false);

  // Redirect if already logged in (wait for role to be loaded)
  useEffect(() => {
    if (!loading && user) {
      // Wait for role to be loaded before redirecting
      const userRole = user.activeRole || user.role;
      if (userRole) {
        // Role is loaded, safe to redirect
        nav(from, { replace: true });
        return;
      }
      
      // If role is not loaded yet, set up a timeout fallback
      // This ensures users aren't stuck if profile fails to load
      const timeoutId = setTimeout(() => {
        // Redirect anyway after 3 seconds - Home.jsx will handle loading state
        nav(from, { replace: true });
      }, 3000);
      
      // Cleanup timeout if component unmounts or user updates
      return () => clearTimeout(timeoutId);
    }
  }, [user, loading, nav, from]);

  // Show loading while checking auth
  if (loading) {
    return (
      <div className="auth-shell">
        <div className="auth-card">
          <p style={{ textAlign: "center", color: "var(--muted)" }}>Loading...</p>
        </div>
      </div>
    );
  }

  // Don't render form if user is logged in (will redirect)
  if (user) {
    return null;
  }

  function toggleRole(role) {
    setSelectedRoles(prev => {
      if (prev.includes(role)) {
        // Remove role (but keep at least one)
        const newRoles = prev.filter(r => r !== role);
        return newRoles.length > 0 ? newRoles : prev;
      } else {
        // Add role
        return [...prev, role];
      }
    });
  }

  async function onSubmit(e) {
    e.preventDefault();
    setErr("");

    // Client-side validation
    if (!name.trim()) {
      setErr("Please enter your full name");
      return;
    }
    if (!email.trim()) {
      setErr("Please enter your email");
      return;
    }
    // if (!email.toLowerCase().endsWith("@bison.howard.edu")) {
    //   setErr("Only @bison.howard.edu emails are allowed");
    //   return;
    // }
    if (password.length < 6) {
      setErr("Password must be at least 6 characters");
      return;
    }
    if (selectedRoles.length === 0) {
      setErr("Please select at least one role");
      return;
    }

    setIsLoading(true);
    try {
      await registerUser({ name, email, password, roles: selectedRoles, next: from });
      // Redirect to email verification page
      nav("/verify-email?next=" + encodeURIComponent(from), { state: { email } });
    } catch (e) {
      console.error("Registration error:", e);
      // Show more specific error messages
      const errorMessage = e?.message || e?.error?.message || "Registration failed";
      setErr(errorMessage);
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <div className="auth-shell">
      <div className="auth-card">
        <h1 className="auth-title">Create your account</h1>
        <p className="auth-sub">Join TutorLink and start giving or getting help.</p>

        <fieldset className="roles">
          <legend>How will you use TutorLink? Select one or both.</legend>
          {["student","tutor"].map(role=><label key={role}>
            <input type="checkbox" checked={selectedRoles.includes(role)} onChange={()=>toggleRole(role)} disabled={isLoading}/>
            {role==="student"?"Get help":"Tutor others"}
          </label>)}
        </fieldset>

        <form onSubmit={onSubmit} className="form-grid" style={{ marginTop: 10 }}>
          <label className="label">
            <span>Full name</span>
            <input
              className="input"
              placeholder="John Doe"
              value={name}
              onChange={(e) => setName(e.target.value)}
              disabled={isLoading}
            />
          </label>

          <label className="label">
            <span>Email</span>
            <input
              className="input"
              type="email"
              placeholder="you@bison.howard.edu"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              disabled={isLoading}
            />
            <span style={{ fontSize: "12px", color: "var(--muted)" }}>
              Only @bison.howard.edu emails allowed
            </span>
          </label>

          <label className="label">
            <span>Password</span>
            <input
              className="input"
              type="password"
              placeholder="Create a password (min 6 characters)"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              disabled={isLoading}
            />
          </label>

          {err && <div className="err">{err}</div>}

          <button 
            type="submit" 
            className="btn btn-primary" 
            style={{ marginTop: 4 }}
            disabled={isLoading}
          >
            {isLoading ? "Creating account..." : "Create account"}
          </button>
        </form>

        <p className="auth-foot">
          Already have an account? <Link to={"/login?next=" + encodeURIComponent(from)} className="link">Log in</Link>
        </p>
      </div>
    </div>
  );
}
