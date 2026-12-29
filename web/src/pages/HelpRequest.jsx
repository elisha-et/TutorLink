import { useState, useEffect } from "react";
import { useSearchParams, useNavigate, Link } from "react-router-dom";
import { api, getTutor } from "../api";

import SlotPicker from "../components/SlotPicker";

export default function HelpRequest() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const tutorIdFromUrl = searchParams.get("tutor_id");

  // Form state
  const tutorId = tutorIdFromUrl;
  const [course, setCourse] = useState("");
  const [description, setDescription] = useState("");
  const [choice, choose] = useState(null);
  const [attempt,retry]=useState(0);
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
    setCourse("");choose(null);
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

    if(!choice)return;
    if(Date.parse(choice.start)<=Date.now()){
      setErr("That time has passed. Please choose another.");
      choose(null);retry(n=>n+1);
      return;
    }
    setSubmitting(true);
    try {
      const payload = {
        tutor_id: tutorId,
        ...(options.length ? {course_code: course} : {subject: course}),
        description: description.trim(),
        ...choice,
      };
      const { data } = await api.post("/help-requests", payload);
      setCreatedId(data.id);
      // Clear form after success
      setTimeout(() => {
        navigate("/student/requests");
      }, 2000);
    } catch (e) {
      if(e.response?.status===409){choose(null);retry(n=>n+1);}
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
          Review the course and time. Your session is confirmed only when the tutor approves.
        </p>
      </div>

      {createdId && <div className="notice success" role="status">Request sent. Waiting for tutor approval.</div>}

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

          {selectedTutor&&!createdId&&<SlotPicker key={tutorId+":"+attempt} tutor={tutorId} choice={choice} choose={choose}
            initialSlot={attempt===0?searchParams.get("slot"):null}
            initialDay={searchParams.get("day")||""} preferred={searchParams.get("at")??""} duration={+searchParams.get("minutes")}/>}
        </div>

        {err && <div role="alert" className="notice error">{err}</div>}

        <div style={{ display: "flex", gap: "12px", marginTop: "24px" }}>
          <button
            type="submit"
            className="btn btn-primary btn-lg"
            disabled={!!createdId || submitting || !selectedTutor || !course || !choice}
            style={{ flex: 1 }}
          >
            {submitting ? "Sending Request..." : "Request this time"}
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
