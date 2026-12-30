import {createElement,useEffect,useRef,useState} from "react";
import {Link,useNavigate,useLocation,useNavigationType} from "react-router-dom";
import {ArrowRight,BookOpen,CalendarDays,Clock,Bell,Star,Search,UserRound} from "lucide-react";
import {CourseBox,CatalogSource} from "../components/Courses";
import {useAuth} from "../auth";
import Requests from "./StudentRequests";
import TutorSetup from "../components/TutorSetup";

const steps=[
  ["Find your course","Search by course code, name or a nickname like “orgo.” Narrow your results by date, time and session length."],
  ["Choose a tutor","Compare profiles, reviews for your course and open times. Pick a 30 or 60 minute session."],
  ["Request a time","Your tutor can accept or suggest another time. Once confirmed, connect directly and agree on where to meet."]
];
const features=[
  [BookOpen,"Start with your syllabus","Find peers who offer the exact Howard course you’re taking."],
  [Clock,"See when tutors are free","Choose an open time in Eastern time. Either person can propose a change, and both agree before it moves."],
  [CalendarDays,"Keep track of sessions","See confirmed sessions on your dashboard and download them to your calendar."],
  [Bell,"Catch up in one place","Open the bell for requests, time changes and reminders. Student and tutor updates share one inbox."],
  [Star,"Reviews tied to a course","After both people confirm a session happened, the student can leave a star rating for that course."]
];

export default function Home(){
  const {user,loading}=useAuth();
  const nav=useNavigate();
  const {hash,key}=useLocation();
  const navigation=useNavigationType();
  const landingReady=useRef(false);
  const [query,setQuery]=useState("");
  function go(code){nav(code.trim()?"/browse?q="+encodeURIComponent(code.trim()):"/browse");}
  useEffect(()=>{
    if(loading)return;
    // Only animate links within an already visible landing page.
    const onPage=landingReady.current&&navigation!=="POP";
    landingReady.current=!user;
    if(hash==="#how"&&!user){
      const section=document.getElementById("how");
      section?.focus({preventScroll:true});
      const smooth=onPage&&!window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      section?.scrollIntoView({behavior:smooth?"smooth":"instant",block:"start"});
    }else window.scrollTo(0,0);
  },[hash,key,loading,user,navigation]);
  if(loading)return <p role="status">Loading…</p>;
  if(user){
    const role=user.activeRole||user.role;
    if(!role)return <p role="status">Loading profile…</p>;
    const tutor=role==="tutor";
    const firstName=user.name?.trim().split(/\s+/)[0];
    return <div className="wide dashboard">
      <h1>{tutor?"Tutor":"Student"} Dashboard</h1>
      <p className="greeting">Welcome back{firstName&&<>, <em>{firstName}</em></>}.</p>
      <div className="dashboard-content">
        <Requests role={role} compact key={user.id+role}/>
        {tutor&&<div className="profile-summary"><TutorSetup key={user.id} user={user}/></div>}
      </div>
    </div>;
  }
  return <div className="landing">
    <section className="hero">
      <h1>Find a peer tutor for<br className="desktop"/> <em>your course.</em></h1>
      <p>Search Howard courses, compare tutors and request a time that works for you.</p>
      <form className="subject-search-form" onSubmit={e=>{e.preventDefault();go(query);}}>
        <div className="entry"><Search/><CourseBox home value={query} onChange={setQuery} onPick={go}/></div>
        <button className="btn btn-primary">Find tutors</button>
      </form>
      <CatalogSource/>
      <div className="examples">Try a course
        <button onClick={()=>go("MATH 156")}>MATH 156 · Calculus I</button>
        <button onClick={()=>go("CHEM 141")}>CHEM 141 · Organic Chemistry I</button>
      </div>
    </section>
    <section className="guide" id="how" tabIndex={-1} aria-labelledby="guide-title">
      <h2 id="guide-title">How it <em>works.</em></h2>
      <ol>{steps.map(([title,text],i)=><li key={title}><span aria-hidden="true">0{i+1}</span>
        <h3>{title}</h3><p>{text}</p></li>)}</ol>
    </section>
    <section className="benefits">
      <h2>Everything you need <em>to succeed.</em></h2>
      <div>{features.map(([Icon,title,text])=><div key={title}>
        {createElement(Icon,{"aria-hidden":true})}<div><h3>{title}</h3><p>{text}</p></div></div>)}</div>
    </section>
    <section className="closing"><h2>Ready to get <em>started?</em></h2>
      <Link className="btn btn-primary" to="/register">Create an account <ArrowRight/></Link>
    </section>
    <div className="product-links"><Link className="brand" to="/">TutorLink</Link>
      <Link to="/browse">Find a Tutor</Link><Link to="/#how">How it Works</Link>
      <Link to="/login">Log in</Link><Link to="/register">Get started</Link></div>
  </div>;
}
