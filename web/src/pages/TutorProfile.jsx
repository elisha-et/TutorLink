import {meetingUrl} from "../meeting";
import CourseEvidence from "../components/CourseEvidence";
import {useNavigate} from "react-router-dom";
import Photo from "../components/Photo";
import { useState, useEffect } from "react";
import { supabase } from "../lib/supabase";
import { useAuth } from "../auth";
import {useCatalog} from "../useCatalog";
import {CatalogSource, CourseBox} from "../components/Courses";

export default function TutorProfile() {
  const navigate = useNavigate();
  const { user, refreshProfile, addRole } = useAuth();

  
  // Profile state
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [bio, setBio] = useState("");
  const {courses} = useCatalog();
  const [codes, setCodes] = useState(null);
  const [legacy, setLegacy] = useState([]);
  const [draft, setDraft] = useState("");
  const [savedCourses,setSavedCourses] = useState([]);
  const [originalLink,setOriginalLink]=useState("");
  const [meetingLink, setMeetingLink] = useState("");
  const [saved,resetEvidence] = useState(0);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [addingRole, setAddingRole] = useState(false);

  const [loadFailed, setLoadFailed] = useState(false);

  // Check if user already has student role
  const hasStudentRole = user?.roles?.includes("student") || user?.role === "student";

  // Load profile data on mount
  useEffect(() => {
    async function loadProfile() {
      if (!user || !user.id) {
        setLoading(false);
        return;
      }

      try {
        // Fetch fresh base profile data from Supabase
        const { data: profile, error: profileError } = await supabase
          .from("profiles")
          .select("name, phone")
          .eq("id", user.id)
          .maybeSingle();

        if (profileError || !profile) throw new Error();

        // Set base profile fields from fetched data or fall back to user state
        setName(profile?.name || user.name || "");
        setPhone(profile?.phone || user.phone || "");

        // Load tutor-specific profile
        const { data: tutorProfile, error: tutorError } = await supabase
          .from("tutor_profiles")
          .select("id,bio,subjects,course_codes,availability,scheduling_link")
          .eq("id", user.id)
          .maybeSingle();

        if (tutorError || !tutorProfile) throw new Error();

        if (tutorProfile) {
          setBio(tutorProfile.bio || "");
          setCodes(tutorProfile.course_codes);
          setSavedCourses(tutorProfile.course_codes||[]);
          setLegacy(tutorProfile.subjects || []);
          setOriginalLink(tutorProfile.scheduling_link || "");
          setMeetingLink(tutorProfile.scheduling_link || "");
        }

      } catch {
        setLoadFailed(true);
      } finally {
        setLoading(false);
      }
    }

    loadProfile();
  }, [user]);

  const link=meetingLink.trim();
  const missing=!meetingUrl(link);
  const changedLink=link!==originalLink;
  const addingCourse=(codes||[]).some(code=>!savedCourses.includes(code));
  const blocked=missing && (changedLink || addingCourse);
  async function onSubmit(e) {
    e.preventDefault();
    setMsg("");
    setErr("");

    if (draft.trim()) {
      setErr("Select a suggested course or clear the course search before saving.");
      return;
    }
    if (!name.trim()) {
      setErr("Name is required");
      return;
    }

    if(blocked){
      document.getElementById("meeting-link")?.focus();
      return;
    }
    setSaving(true);
    try {
      // Update base profile
      const { error: profileError } = await supabase
        .from("profiles")
        .update({
          name: name.trim(),
          phone: phone.trim() || null,
        })
        .eq("id", user.id);

      if (profileError) throw profileError;



      // Upsert tutor profile (insert if not exists, update if exists)
      const { error: tutorError } = await supabase
        .from("tutor_profiles")
        .upsert({
          id: user.id,
          bio: bio.trim(),
          course_codes: codes,
          ...(changedLink ? {scheduling_link: link} : {}),
        });

      if (tutorError) throw tutorError;

      setSavedCourses(codes||[]);
      setOriginalLink(link);
      resetEvidence(n=>n+1);
      setMsg(missing ? "Changes saved. Add a meeting link to complete setup." : "Profile saved successfully!");
      await refreshProfile();
    } catch (e) {
      setErr(e?.message || "Failed to save profile");
    } finally {
      setSaving(false);
    }
  }

  async function handleAddStudentRole() {
    setAddingRole(true);
    setErr("");
    setMsg("");
    
    try {
      await addRole("student");
      navigate("/student/profile", { state: { photoFor: "student" } });
    } catch (e) {
      setErr(e?.message || "Failed to add student role");
    } finally {
      setAddingRole(false);
    }
  }

  // Handle file selection
  if (loading) {
    return (
      <div className="page-shell">
        <div style={{ textAlign: "center", padding: "40px" }}>
          Loading profile...
        </div>
      </div>
    );
  }

  if (loadFailed) return (
    <main role="alert">Could not load your profile. Editing is paused to protect your saved details.
      <button onClick={() => window.location.reload()}>Reload</button>
    </main>
  );

  // If no user, show message (ProtectedRoute should handle redirect, but just in case)
  if (!user || !user.id) {
    return (
      <div className="page-shell">
        <div style={{ textAlign: "center", padding: "40px" }}>
          <p>Please log in to view your profile.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="page-shell">
      <div className="page-header">
        <div style={{ display: "flex", alignItems: "center", gap: "12px", flexWrap: "wrap" }}>
          <h1 className="page-title" style={{ margin: 0 }}>Tutor Profile</h1>

        </div>
        <p className="page-sub">
          Set up your profile to attract students. Highlight your expertise!
        </p>
      </div>

      <Photo name={name} role="tutor"/>
      <div className="form-card">
        <form onSubmit={onSubmit} className="form-grid">
          {/* Basic Info Section */}
          <div style={{ marginBottom: "8px" }}>
            <h3 style={{ margin: "0 0 4px", fontSize: "16px", fontWeight: 700 }}>
              Basic Information
            </h3>
            <p style={{ margin: 0, fontSize: "13px", color: "var(--muted)" }}>
              Your contact info is shared after accepting a help request
            </p>
          </div>

          <label className="label">
            <span>Full Name</span>
            {user.name && name.trim()!==user.name && (user.roles?.includes("tutor") || user.role==="tutor") &&
              <small role="status">Saving a name change clears course badges. Check your transcript again to republish them.</small>}
            <input
              className="input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Your full name"
              disabled={saving}
            />
          </label>

          <label className="label">
            <span>Phone Number</span>
            <input
              className="input"
              placeholder="(202) 555-0123"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              disabled={saving}
            />
          </label>

          <label className="label">
            <span>Meeting link (required)</span>
            <input
              className="input"
              placeholder="https://meet.google.com/abc-defg-hij"
              id="meeting-link" inputMode="url" autoComplete="off" aria-label="Meeting link"
              aria-required="true" aria-invalid={missing} aria-describedby="meeting-help"
              value={meetingLink}
              onChange={(e) => setMeetingLink(e.target.value)}
              disabled={saving}
            />
            <span id="meeting-help" className="meeting-note" aria-live="polite">
              {missing&&<strong>{link?"Enter a valid HTTPS Google Meet or Zoom meeting link.":"Add a meeting link to appear in search and take new bookings."} </strong>}
              {missing && !changedLink && !addingCourse && "You can save other edits while your listing is hidden. "}
              {addingCourse && missing && "A link is required to add courses. "}
              Use a recurring Google Meet or Zoom link. Students see it only after acceptance. Admit guests individually.
            </span>
          </label>

          {/* Tutoring Info Section */}
          <div style={{ marginTop: "16px", marginBottom: "8px" }}>
            <h3 style={{ margin: "0 0 4px", fontSize: "16px", fontWeight: 700 }}>
              Tutoring Details
            </h3>
          </div>

          <label className="label">
            <span>Short Bio</span>
            <textarea
              className="textarea"
              rows={4}
              placeholder="Tell students about your tutoring style, experience, and what makes you a great tutor..."
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              disabled={saving}
            />
          </label>

          <div className="label">
            <span>Courses you tutor</span>
            {codes === null && legacy.length > 0 && <p>Earlier listing: {legacy.join(", ")}.
              Saving a catalog selection replaces this listing on your public profile.</p>}
            <CourseBox label="Add a course" adding value={draft} onChange={setDraft}
              selected={codes || []} disabled={saving || codes?.length >= 24}
              onPick={code => {setCodes(prev => [...(prev || []),code]); setDraft("");}}/>
            <CatalogSource/>
            <small>Select up to 24 courses. Listing a course does not verify it.</small>
            <ul className="course-list">{codes?.map(code => <li key={code}>
              <strong>{code}</strong> {courses.find(c => c.code===code)?.title}
              <button type="button" aria-label={"Remove "+code} disabled={saving}
                onClick={() => setCodes(codes.filter(c => c!==code))}>Remove</button>
            </li>)}</ul>
          </div>

          <a className="link" href="/tutor/availability">Edit weekly hours and exceptions</a>

          {msg && <div className="notice success">{msg}</div>}
          {err && <div className="notice error">{err}</div>}

          <button
            type="submit"
            className="btn btn-primary btn-lg"
            disabled={saving}
          >
            {saving ? "Saving..." : "Save Profile"}
          </button>
        </form>
      </div>

      <CourseEvidence key={user.id+":"+saved} courses={courses}/>

      {/* Role Management Section */}
      {!hasStudentRole && (
        <div className="form-card" style={{ marginTop: "24px" }}>
          <div style={{ marginBottom: "16px" }}>
            <h3 style={{ margin: "0 0 8px", fontSize: "18px", fontWeight: 700 }}>
              Need help yourself?
            </h3>
            <p style={{ margin: 0, fontSize: "14px", color: "var(--muted)", lineHeight: 1.5 }}>
              Add a student role to browse tutors and request help with your own studies. You can switch between roles anytime.
            </p>
          </div>
          
          <button
            type="button"
            className="btn btn-secondary"
            onClick={handleAddStudentRole}
            disabled={addingRole}
            style={{
              display: "flex",
              alignItems: "center",
              gap: "8px",
            }}
          >
            {addingRole ? (
              "Adding student role..."
            ) : (
              <>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M22 10v6M2 10l10-5 10 5-10 5z" />
                  <path d="M6 12v5c3 3 9 3 12 0v-5" />
                </svg>
                Add Student Role
              </>
            )}
          </button>
        </div>
      )}

      {hasStudentRole && (
        <div 
          className="form-card" 
          style={{ 
            marginTop: "24px",
            background: "var(--accent-bg, rgba(37, 99, 235, 0.08))",
            border: "1px solid var(--accent)",
          }}
        >
          <div style={{ 
            display: "flex", 
            alignItems: "center", 
            gap: "12px",
          }}>
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="var(--accent)" strokeWidth="2">
              <path d="M20 6L9 17l-5-5" />
            </svg>
            <div>
              <p style={{ margin: 0, fontWeight: 600, color: "var(--accent)" }}>
                You're also registered as a student!
              </p>
              <p style={{ margin: "4px 0 0", fontSize: "14px", color: "var(--muted)" }}>
                Use the role switcher in the navigation bar to switch between tutor and student views.
              </p>
            </div>
          </div>
        </div>
      )}

      <footer className="page-foot">© 2026 TutorLink. All rights reserved.</footer>

      {/* CSS for spinner animation */}
      <style>{`
        @keyframes spin {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
      `}</style>
    </div>
  );
}
