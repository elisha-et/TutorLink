import {useEffect, useState} from "react";
import {Link, useLocation, useNavigate} from "react-router-dom";
import {searchTutors} from "../api";
import {CatalogSource, CourseBox, CourseList} from "../components/Courses";

export default function BrowseTutors() {
  const navigate = useNavigate();
  const {search, key} = useLocation();
  const [course,setCourse] = useState("");
  const [availability,setAvailability] = useState("");
  const [verified,setVerified] = useState(false);
  const [results,setResults] = useState([]);
  const [state,setState] = useState("loading");
  const term = new URLSearchParams(search).get("q") || "";

  useEffect(() => {
    let live = true;
    const params = new URLSearchParams(search);
    const when = params.get("when") || "";
    const only = params.get("verified") === "1";
    setCourse(term);
    setAvailability(when);
    setVerified(only);
    setState("loading");
    searchTutors({course:term, availability:when, verifiedOnly:only})
      .then(data => { if (live) {setResults(data); setState("ready");} })
      .catch(() => { if (live) setState("error"); });
    return () => { live = false; };
  },[search,key,term]);

  function submit(code) {
    const params = new URLSearchParams();
    if (code.trim()) params.set("q",code.trim());
    if (availability.trim()) params.set("when",availability.trim());
    if (verified) params.set("verified","1");
    navigate("/browse?" + params);
  }
  return <div className="page-shell">
    <div className="page-header"><h1 className="page-title">Find a Tutor</h1>
      <p className="page-sub">Choose a Howard course for an exact match. Leave it blank to browse all tutors.</p>
    </div>
    <form className="form-card course-controls" onSubmit={e => {e.preventDefault(); submit(course);}}>
      <div className="label">Howard course
        <CourseBox value={course} onChange={setCourse} onPick={submit}/>
        <CatalogSource/>
      </div>
      <label className="label">Availability
        <input className="input" value={availability} onChange={e => setAvailability(e.target.value)}
          placeholder="Monday, weekends or afternoon"/>
      </label>
      <label><input type="checkbox" checked={verified} onChange={e => setVerified(e.target.checked)}/> Only verified course matches</label>
      <button className="btn btn-primary">Search Tutors</button>
    </form>
    <div className="popular-tags">
      {["Calculus","Chemistry","Economics","Orgo"].map(q =>
        <button className="tag-btn" key={q} onClick={() => submit(q)}>{q}</button>)}
    </div>
    <div role="status">
      {state === "loading" && "Finding tutors…"}
      {state === "error" && <>Search unavailable. <button className="btn" onClick={() => navigate("/browse"+search)}>Retry</button></>}
      {state === "ready" && (results.length ?
        <h2>{results.length} {results.length===1 ? "tutor" : "tutors"}{term && " for "+term}</h2> :
        <p>No tutors found{term && " for "+term}. Choose a suggested course, adjust filters or <Link to="/browse">browse all tutors</Link>.</p>)}
    </div>
    {state === "ready" && results.map(tutor =>
      <Link key={tutor.tutor_id} className="form-card course-result"
        to={"/tutors/"+tutor.tutor_id+search}>
        <h3>{tutor.name}</h3>
        <CourseList tutor={tutor}/>
        <p>{tutor.bio?.slice(0,200)}</p>
        <p>{tutor.availability?.join(" · ")}</p>
        <strong>View profile and request help →</strong>
      </Link>)}
  </div>;
}
