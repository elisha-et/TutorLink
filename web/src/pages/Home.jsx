import {createElement,useEffect,useRef,useState} from "react";
import {Link,useNavigate,useLocation,useNavigationType} from "react-router-dom";
import {ArrowRight,BookOpen,ContactRound,FileText,Search,UserRound} from "lucide-react";
import {CourseBox,CatalogSource} from "../components/Courses";
import {useAuth} from "../auth";
import Requests from "./StudentRequests";
import TutorSetup from "../components/TutorSetup";

const steps=[
  ["Find your course","Search by course name, code or a familiar nickname like “orgo.”"],
  ["Choose a tutor","Compare profiles and availability to find someone who fits your needs."],
  ["Request help","Describe what you’re working on. Once your tutor accepts, you can contact them directly."]
];
const features=[
  [BookOpen,"Howard courses","Look up the exact class on your syllabus, from MATH 156 to CHEM 141."],
  [UserRound,"Tutor profiles","Read a tutor’s introduction, see the courses they offer and check when they’re available."],
  [FileText,"Help requests","Select a time when you ask for help and follow each request from your dashboard."],
  [ContactRound,"Contact after acceptance","Phone numbers and scheduling links stay private until a tutor accepts a request."]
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
      <div className={tutor?"desk":"student-desk"}>
        <Requests role={role} compact key={role+user.id}/>
        {tutor&&<div><Link className="btn" to="/tutor/availability">Edit availability</Link><TutorSetup key={user.id} user={user}/></div>}
      </div>
    </div>;
  }
  return <div className="landing">
    <section className="hero">
      <h1>Get help from someone who’s<br className="desktop"/> taken <em>your course.</em></h1>
      <p>Peer tutoring for Howard students.</p>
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
