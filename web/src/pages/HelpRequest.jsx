import { useState, useEffect } from "react";
import { useSearchParams, useNavigate, Link } from "react-router-dom";
import { api, getTutor } from "../api";

function parseCSV(s) {
  return (s || "")
    .split(",")
    .map((v) => v.trim())
    .filter(Boolean);
}

export default function HelpRequest() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const tutorIdFromUrl = searchParams.get("tutor_id");

  // Form state
  const tutorId = tutorIdFromUrl;
  const [course, setCourse] = useState("");
  const [description, setDescription] = useState("");
  const [timesText, setTimesText] = useState("");
  const [createdId, setCreatedId] = useState(null);
  const [err, setErr] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // Tutor selection state
  const [selectedTutor, setSelectedTutor] = useState(null);
  const [loadingTutor, setLoadingTutor] = useState(false);
  const query = searchParams.get("q") || "";
  const options = selectedTutor?.courses || [];
  const legacy = selectedTutor?.legacy || [];
  useEffect(() => {
    let live = true;
    if (!tutorIdFromUrl) return;
    setLoadingTutor(true);
    setSelectedTutor(null);
    setCourse("");
    setErr("");
    getTutor(tutorIdFromUrl).then(tutor => {
      if (!live) return;
      setSelectedTutor(tutor);
      const codes = tutor.courses.map(c => c.code);
      const choices = codes.length ? codes : tutor.legacy;
      if (choices.includes(query)) setCourse(query);
      else if (choices.length === 1) setCourse(choices[0]);
    }).catch(() => { if (live) setErr("Could not load this tutor. Please try again."); })
      .finally(() => { if (live) setLoadingTutor(false); });
    return () => { live = false; };
  },[tutorIdFromUrl,query]);

  async function onSubmit(e) {
    e.preventDefault();
    setErr("");
    setCreatedId(null);

    if (!tutorId) {
      setErr("Please select a tutor");
      return;
    }

    if (!course.trim()) {
      setErr("Choose a course");
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        tutor_id: tutorId,
        ...(options.length ? {course_code: course} : {subject: course}),
        description: description.trim(),
        preferred_times: parseCSV(timesText),
      };
      const { data } = await api.post("/help-requests", payload);
      setCreatedId(data.id);
      // Clear form after success
      setTimeout(() => {
        navigate("/student/requests");
      }, 2000);
    } catch (e) {
      setErr(typeof e.response?.data?.detail === "string" ? e.response.data.detail : "Failed to create help request");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="page-shell">
      <div className="page-header">
        <h1 className="page-title">Request Help</h1>
        <p className="page-sub">
          Send a help request to a tutor. They'll respond to schedule a session.
        </p>
      </div>

      {/* Success Message */}
      {createdId && (
        <div className="form-card" style={{ marginBottom: "24px", background: "rgba(16, 185, 129, 0.1)", border: "1px solid rgba(16, 185, 129, 0.3)" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#10b981" strokeWidth="2">
              <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
              <polyline points="22 4 12 14.01 9 11.01" />
            </svg>
            <div>
              <p style={{ margin: 0, fontWeight: 600, color: "#10b981" }}>
                Help request created successfully!
              </p>
              <p style={{ margin: "4px 0 0", fontSize: "14px", color: "var(--muted)" }}>
                Request ID: {createdId}. Redirecting to your requests...
              </p>
            </div>
          </div>
        </div>
      )}

      <form onSubmit={onSubmit} className="form-card">
        <div className="course-controls">
          {loadingTutor ? <p role="status">Loading tutor…</p> : <h3>{selectedTutor?.name || "Choose a tutor first"}</h3>}
          <Link to={query ? "/browse?q="+encodeURIComponent(query) : "/browse"}>
            {selectedTutor ? "Change tutor" : "Find a tutor by course"}
          </Link>
          {selectedTutor && <label className="label">
            <span>{options.length ? "Course" : "Earlier listing (unverified)"}</span>
            <select className="input" required disabled={submitting}
              value={course} onChange={e => setCourse(e.target.value)}>
              <option value="">Choose a course</option>
              {options.map(c => <option key={c.code} value={c.code}>{c.code} · {c.title}</option>)}
              {legacy.map((name,i) => <option key={i} value={name}>{name}</option>)}
            </select>
          </label>}
        </div>
        <div style={{marginTop:"20px"}}>
          <label className="label">
            <span>Description</span>
            <textarea
              className="textarea"
              placeholder="Tell the tutor what you need help with. Be specific about topics, concepts, or problems you're struggling with..."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={5}
              disabled={submitting}
            />
            <span style={{ fontSize: "12px", color: "var(--muted)" }}>
              Optional: Provide more details about what you need help with
            </span>
          </label>

          <label className="label">
            <span>Preferred Times</span>
            <input
              className="input"
              placeholder="e.g., Mon 3-5pm, Wed 6-8pm, Weekends"
              value={timesText}
              onChange={(e) => setTimesText(e.target.value)}
              disabled={submitting}
            />
            <span style={{ fontSize: "12px", color: "var(--muted)" }}>
              Optional: When are you available? Separate multiple times with commas
            </span>
          </label>
        </div>

        {err && <div className="notice error">{err}</div>}

        <div style={{ display: "flex", gap: "12px", marginTop: "24px" }}>
          <button
            type="submit"
            className="btn btn-primary btn-lg"
            disabled={submitting || !selectedTutor || !course}
            style={{ flex: 1 }}
          >
            {submitting ? "Sending Request..." : "Send Help Request"}
          </button>
          <Link
            to="/browse"
            className="btn btn-secondary"
            style={{ display: "flex", alignItems: "center", gap: "6px" }}
          >
            Cancel
          </Link>
        </div>
      </form>

      <footer className="page-foot">© 2026 TutorLink. All rights reserved.</footer>
    </div>
  );
}
