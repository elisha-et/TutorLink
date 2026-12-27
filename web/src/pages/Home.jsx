import {useEffect,useState} from "react";
import {Link,useNavigate,useLocation} from "react-router-dom";
import {ArrowRight,Search} from "lucide-react";
import {CourseBox,CatalogSource} from "../components/Courses";
import {Discovery} from "./BrowseTutors";
import {useAuth} from "../auth";
import Requests from "./StudentRequests";

export default function Home(){
  const {user,loading}=useAuth();
  const nav=useNavigate();
  const {hash}=useLocation();
  const [query,setQuery]=useState("");
  function go(code){nav(code.trim()?"/browse?q="+encodeURIComponent(code.trim()):"/browse");}
  useEffect(()=>{if(hash==="#how"&&!loading)document.getElementById("how")?.scrollIntoView();},[hash,loading]);
  if(loading)return <p role="status">Loading…</p>;
  if(user){
    const role=user.activeRole||user.role;
    if(!role)return <p role="status">Loading profile…</p>;
    return <div className="wide dashboard">
      <small>{role==="tutor"?"Tutor":"Student"} dashboard</small>
      <h1>Welcome, <em>{user.name?.split(" ")[0]||"there"}.</em></h1>
      <div className="actions"><Link className="btn btn-primary" to={role==="tutor"?"/tutor/profile":"/browse"}>{role==="tutor"?"Edit tutor listing":"Find a tutor"} <ArrowRight/></Link>
        <Link className="btn" to={"/"+role+"/requests"}>All requests</Link></div>
      <Requests role={role} compact key={role}/>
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
      <div className="examples">Try a course:
        <button onClick={()=>go("MATH 156")}>MATH 156 · Calculus I</button>
        <button onClick={()=>go("CHEM 141")}>CHEM 141 · Organic Chemistry I</button>
      </div>
    </section>
    <Discovery compact/>
    <section className="steps" id="how">
      <Link to="/browse"><strong>Find a tutor</strong>Search by course and compare availability. <ArrowRight/></Link>
      <Link to="/register?role=tutor"><strong>Become a tutor</strong>Share what you know with your peers. <ArrowRight/></Link>
      <div><strong>How it works</strong>Send a request. Once accepted, connect directly.</div>
    </section>
  </div>;
}
