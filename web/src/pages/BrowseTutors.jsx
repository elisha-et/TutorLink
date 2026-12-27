import {useEffect, useState} from "react";
import {Link, useLocation, useNavigate} from "react-router-dom";
import {Search, ArrowRight, ArrowUpRight, UserRound, X} from "lucide-react";
import {searchTutors} from "../api";
import {CatalogSource, CourseBox, CourseList} from "../components/Courses";
import {Avatar} from "../components/Photo";
import {useCatalog} from "../useCatalog";

export function Discovery({compact=false}) {
  const navigate = useNavigate();
  const {search,key}=useLocation();
  const params=new URLSearchParams(search);
  const [sample,setSample]=useState("MATH 156");
  const term=compact ? sample : params.get("q")||"";
  const when=compact ? "" : params.get("when")||"";
  const only=params.get("verified")==="1"&&!compact;
  const {courses}=useCatalog();
  const title=courses.find(c=>c.code===term)?.title;
  const [course,setCourse]=useState(term);
  const [availability,setAvailability]=useState(when);
  const [verified,setVerified]=useState(only);
  const [results,setResults]=useState([]);
  const [state,setState]=useState("loading");
  const [attempt,retry]=useState(0);
  useEffect(()=>{
    let live=true;
    setCourse(term);setAvailability(when);setVerified(only);setState("loading");
    searchTutors({course:term,availability:when,verifiedOnly:only})
      .then(data=>{if(live){setResults(data);setState("ready");}})
      .catch(()=>{if(live)setState("error");});
    return ()=>{live=false;};
  },[key,term,when,only,attempt]);
  function submit(code){
    const next=new URLSearchParams();
    if(code.trim())next.set("q",code.trim());
    if(availability.trim())next.set("when",availability.trim());
    if(verified)next.set("verified","1");
    navigate("/browse?"+next);
  }
  const suffix=compact?"?q="+encodeURIComponent(term):search;
  const shown=compact?results.slice(0,3):results;
  return <section className={compact?"directory preview":"directory"} aria-label="Tutor directory">
    {compact?<><div className="panel-nav"><strong>TutorLink</strong>
      <span>Find a tutor</span><Link to="/browse">Browse all</Link>
      <Link aria-label="Your account" to="/login"><UserRound/></Link></div>
      <div className="sample-controls">
        <Link className="sample-code" to={"/browse"+suffix}><Search/>{term||"All courses"}</Link>
        {["MATH 156","CHEM 141","PHYS 013"].map(code=>
          <button key={code} aria-pressed={term===code} onClick={()=>setSample(code)}>{code}</button>)}
      </div></>:
      <><form className="filters" onSubmit={e=>{e.preventDefault();submit(course);}}>
        <div className="entry"><Search/><CourseBox value={course} onChange={setCourse} onPick={submit}/>
          {course&&<button type="button" aria-label="Clear course" onClick={()=>submit("")}><X/></button>}</div>
        <input className="input" aria-label="Availability" placeholder="Day or time" value={availability} onChange={e=>setAvailability(e.target.value)}/>
        <label><input type="checkbox" checked={verified} onChange={e=>setVerified(e.target.checked)}/> Verified only</label>
        <button className="btn btn-primary">Find tutors</button>
      </form><CatalogSource/>
      <div className="examples">{["Calculus","Chemistry","Economics","Orgo"].map(q=>
        <button key={q} onClick={()=>submit(q)}>{q}</button>)}</div></>}
    <div className="directory-body">
      <h2>{term?"Tutors for "+term+(title?" · "+title:""):"All tutors"}</h2>
      <div role="status">
        {state==="loading"&&<p>Looking for tutors…</p>}
        {state==="error"&&<p>Tutors couldn’t load. <button className="link" onClick={()=>retry(n=>n+1)}>Try again</button></p>}
        {state==="ready"&&!results.length&&<div className="empty">
          <h3>No tutors found{only?" with this verification":""}.</h3>
          <p>{only?"Try removing the verified filter.":"Try another course or check Howard’s academic support options."}</p>
          <div className="actions"><Link className="link" to="/browse">Browse all tutors <ArrowRight/></Link>
            <a className="link" href="https://ous.howard.edu/academic-resources/ace-learning-support-services" target="_blank" rel="noreferrer">ACE tutoring <ArrowUpRight/></a></div>
        </div>}
      </div>
      {state==="ready"&&<div className="cards">{shown.map(t=>
        <Link key={t.tutor_id} className="profile-card" to={"/tutors/"+t.tutor_id+suffix}>
          <Avatar name={t.name} url={"/photos/tutors/"+t.tutor_id}/>
          <div className="identity"><h3>{t.name}</h3><p>{t.bio||t.availability?.join(" · ")}</p>
            <span className="link">View profile <ArrowRight/></span></div>
          <div className="card-courses">
            <CourseList tutor={{...t,courses:[...(t.courses||[])].sort((a,b)=>Number(b.code===term)-Number(a.code===term)).slice(0,3)}}/>
            {t.courses?.length>3&&<small>+ {t.courses.length-3} more courses</small>}
          </div>
        </Link>)}</div>}
      {compact&&results.length>3&&<Link className="link" to={"/browse"+suffix}>See all matches <ArrowRight/></Link>}
    </div>
  </section>;
}

export default function BrowseTutors(){
  return <div className="wide">
    <h1>Find a <em>tutor.</em></h1>
    <p>Choose a course for an exact match. Semester offerings may vary.</p>
    <Discovery/>
  </div>;
}
