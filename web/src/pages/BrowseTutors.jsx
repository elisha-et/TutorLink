import {BadgeLegend} from "../components/CourseBadge";
import {Rating,TutorRating} from "../components/Rating";
import {dayName,clock,dateKey,addDay,steps,sessionTime} from "../dates";
import {useEffect, useState} from "react";
import {Link, useLocation, useNavigate} from "react-router-dom";
import {Search, ArrowRight, ArrowUpRight, X} from "lucide-react";
import {searchTutors} from "../api";
import {CatalogSource, CourseBox, CourseList} from "../components/Courses";
import {Avatar} from "../components/Photo";
import {useAuth} from "../auth";
import {useCatalog} from "../useCatalog";

function Discovery() {
  const {user,loading}=useAuth();
  const navigate = useNavigate();
  const {search,key}=useLocation();
  const params=new URLSearchParams(search);
  const term=params.get("q")||"";
  const raw=params.get("day")||"";
  const when=/^\d{4}-\d{2}-\d{2}$/.test(raw)&&raw>=dateKey()&&raw<=addDay(dateKey(),60)&&Number.isFinite(Date.parse(raw))?raw:"";
  const at=steps.map(String).includes(params.get("at"))?params.get("at"):"";
  const minutes=params.get("minutes")==="60"?60:30;
  const [time,setTime]=useState(at);
  const [length,setLength]=useState(minutes);
  const only=params.get("verified")==="1";
  const {courses}=useCatalog();
  const title=courses.find(c=>c.code===term)?.title;
  const [course,setCourse]=useState(term);
  const [availability,setAvailability]=useState(when);
  const [verified,setVerified]=useState(only);
  const [order,setOrder]=useState("default");
  const [results,setResults]=useState([]);
  const [state,setState]=useState("loading");
  const [attempt,retry]=useState(0);
  useEffect(()=>{
    if(loading)return;
    let live=true;
    setCourse(term);setAvailability(when);setTime(at);setLength(minutes);setVerified(only);setState("loading");
    searchTutors({course:term,day:when,at,minutes,verifiedOnly:only})
      .then(data=>{if(live){setResults(data);setState("ready");}})
      .catch(()=>{if(live)setState("error");});
    return ()=>{live=false;};
  },[key,term,when,at,minutes,only,attempt,loading,user?.id]);
  const visible=results.filter(t=>t.tutor_id!==user?.id);
  function relevant(t){
    if(!term)return t.rating;
    const selected=t.courses?.filter(c=>c.matched);
    return selected?.length===1?selected[0].rating:null;
  }
  // A broad alias may span several courses. Never sort those by an unrelated
  // overall score. Leave new tutors in their original positions.
  const sortable=visible.length>1&&visible.every(t=>relevant(t))&&
    (!term||new Set(visible.map(t=>t.courses.find(c=>c.matched)?.code)).size===1);
  if(sortable&&order==="rating"){
    const rated=visible.filter(t=>relevant(t)?.count).sort((a,b)=>
      relevant(b).average-relevant(a).average||relevant(b).count-relevant(a).count);
    let i=0;
    visible.forEach((t,index)=>{if(relevant(t)?.count)visible[index]=rated[i++];});
  }
  function submit(code,reset=false){
    const next=new URLSearchParams();
    if(code.trim())next.set("q",code.trim());
    if(availability&&!reset){
      next.set("day",availability);
      next.set("minutes",length);
      if(time!=="")next.set("at",time);
    }
    if(verified)next.set("verified","1");
    navigate("/browse?"+next);
  }
  if(loading)return <p role="status">Loading…</p>;
  return <section className="directory" aria-label="Tutor directory">
      <form className="filters calendar-search" onSubmit={e=>{e.preventDefault();submit(course);}}>
        <div className="entry"><Search/><CourseBox value={course} onChange={setCourse} onPick={code=>submit(code)}/>
          {course&&<button type="button" aria-label="Clear course" onClick={()=>submit("")}><X/></button>}</div>
        <label><input type="checkbox" checked={verified} onChange={e=>setVerified(e.target.checked)}/> Transcript checked only</label>
        <button className="btn btn-primary">Find tutors</button>
        <details className="availability-filter" open={!!when}>
          <summary>Filter by availability <span>{when?dayName(when,{month:"short",day:"numeric"})+(at!==""?" · "+clock(+at)+" ET":"")+" · "+minutes+" min":"Optional"}</span></summary>
          <p>Choose a date to see tutors with open times. You’ll pick a session on their profile. All times are Eastern.</p>
          <div className="when">
          <label>Date<input className="input" type="date" min={dateKey()} max={addDay(dateKey(),60)}
            value={availability} onChange={e=>{setAvailability(e.target.value);if(!e.target.value){setTime("");setLength(30);}}}/></label>
          <label>Start time<select className="input" disabled={!availability} value={time} onChange={e=>setTime(e.target.value)}>
            <option value="">Any time</option>
            {steps.map(v=><option key={v} value={v}>{clock(v)}</option>)}
          </select></label>
          <label>Length<select className="input" disabled={!availability} value={length} onChange={e=>setLength(+e.target.value)}>
            <option value={30}>30 min</option><option value={60}>60 min</option>
          </select></label>
            <button className="btn" type="submit" disabled={!availability}>Apply filter</button>
            <button className="link" type="button" disabled={!when&&!availability} onClick={()=>submit(course,true)}>Reset filter</button>
          </div>
        </details>
      </form><CatalogSource/>
      <div className="examples"><strong>Suggested courses</strong>{["Calculus","Chemistry","Economics","Orgo"].map(q=>
        <button key={q} onClick={()=>submit(q)}>{q}</button>)}</div>
    <div className="directory-body">
      <h2>{term?"Tutors for "+term+(title?" · "+title:""):"All tutors"}</h2>
      <div role="status">
        {raw&&!when&&<p>That date is outside the booking window. Showing results without a date filter.</p>}
        {state==="loading"&&<p>Looking for tutors…</p>}
        {state==="error"&&<p>Tutors couldn’t load. <button className="link" onClick={()=>retry(n=>n+1)}>Try again</button></p>}
        {state==="ready"&&!visible.length&&<div className="empty">
          <h3>No tutors found{only?" with this verification":""}.</h3>
          <p>{when?"Try another day, time or duration.":only?"Try removing the verified filter.":"Try another course or check Howard’s academic support options."}</p>
          <div className="actions"><Link className="link" to="/browse">Browse all tutors <ArrowRight/></Link>
            <a className="link" href="https://ous.howard.edu/academic-resources/ace-learning-support-services" target="_blank" rel="noreferrer">ACE tutoring <ArrowUpRight/></a></div>
        </div>}
      </div>
      {(only || visible.some(t=>t.courses?.some(c=>c.verified)))&&<BadgeLegend/>}
      {state==="ready"&&sortable&&<label className="rating-sort">Sort by
        <select value={order} onChange={e=>setOrder(e.target.value)}>
          <option value="default">Default order</option>
          <option value="rating">{term?"Course rating":"Overall rating"}</option>
        </select>
        {order==="rating"&&<small>Tutors without reviews keep their place.</small>}
      </label>}
      {state==="ready"&&<div className="cards">{visible.map(t=>
        <Link key={t.tutor_id} className="profile-card" to={"/tutors/"+t.tutor_id+search}>
          <Avatar name={t.name} url={"/photos/tutors/"+t.tutor_id}/>
          <div className="identity"><h3>{t.name}</h3>
            {term&&!t.ratings_unavailable?t.courses?.filter(c=>c.matched).map(c=>
              <Rating key={c.code} label={c.code} stats={c.rating}/>):<TutorRating tutor={t}/>}
            <p>{t.bio}</p>
            {t.first_slot&&<p className="session-date">{sessionTime({start:t.first_slot,minutes})}</p>}<span className="link">View profile <ArrowRight/></span></div>
          <div className="card-courses">
            <CourseList tutor={{...t,courses:[...(t.courses||[])].sort((a,b)=>Number(b.matched||b.code===term)-Number(a.matched||a.code===term)).slice(0,3)}}/>
            {t.courses?.length>3&&<small>+ {t.courses.length-3} more courses</small>}
          </div>
        </Link>)}</div>}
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
