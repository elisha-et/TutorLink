import {useEffect,useState} from "react";
import {useLocation,Link,useParams} from "react-router-dom";
import {ArrowLeft,ArrowRight} from "lucide-react";
import {Avatar} from "../components/Photo";
import {CourseList} from "../components/Courses";
import {useAuth} from "../auth";
import {clock,timeName,sessionTime} from "../dates";
import {api,getTutor} from "../api";

export default function TutorDetail(){
  const {user,loading}=useAuth();
  const {tutor_id}=useParams();
  const {search}=useLocation();
  const [tutor,setTutor]=useState(null);
  const [open,setOpen]=useState(null);
  const [error,setError]=useState(false);
  useEffect(()=>{
    if(loading||user?.id===tutor_id)return;
    setError(false);setTutor(null);
    let live=true;
    getTutor(tutor_id).then(t=>{if(live)setTutor(t);}).catch(()=>{if(live)setError(true);});
    return ()=>{live=false;};
  },[tutor_id,loading,user?.id]);
  const day=new URLSearchParams(search).get("day")||undefined;
  const startFilter=new URLSearchParams(search).get("at");
  const duration=new URLSearchParams(search).get("minutes")==="60"?60:30;
  useEffect(()=>{
    if(!tutor)return;
    let active=true;
    setOpen(null);
    api.get("/slots/"+tutor_id,{params:{day,minutes:duration,days:day?1:61}})
      .then(({data})=>{if(active)setOpen(startFilter===null?data:data.filter(item=>timeName(item)===clock(+startFilter)));}).catch(()=>{if(active)setOpen(false);});
    return ()=>{active=false;};
  },[tutor,tutor_id,day,duration,startFilter]);
  if(loading)return <p role="status">Loading…</p>;
  if(user && (user.id===tutor_id||user.id===tutor?.tutor_id))return <div className="page-shell">
    <p>Choose another tutor to request help.</p><Link className="link" to="/browse">Browse tutors</Link></div>;
  const params=new URLSearchParams(search);
  params.set("tutor_id",tutor_id);
  const code=tutor?.courses?.find(c=>c.code.replace(" ","")===params.get("q")?.toUpperCase().replace(/[\s-]/g,""))?.code;
  if(code)params.set("q",code);
  return <div className="page-shell"><Link className="link" to={"/browse"+search}><ArrowLeft/> Back to tutors</Link>
    {error?<p role="alert">This tutor is unavailable.</p>:!tutor?<p>Loading tutor…</p>:
      <section className="panel detail">
        <div className="intro"><Avatar name={tutor.name} url={"/photos/tutors/"+tutor_id}/>
          <div><small>Peer tutor</small><h1>{tutor.name}</h1><p>{tutor.bio}</p></div></div>
        <h2>Courses</h2><CourseList tutor={tutor}/>
        <h2>Availability</h2><p>{open===null?"Checking availability…":open===false?"Open the calendar to check availability.":open.length?"First opening · "+sessionTime({start:open[0],minutes:duration}):"No "+duration+"-minute openings "+(day?"that day.":"within 60 days.")}</p>
        {(tutor.courses?.length>0||tutor.legacy?.length>0)&&<Link className="btn btn-primary" to={"/student/request?"+params}>Request Help from {tutor.name} <ArrowRight/></Link>}
        <p>Contact details are shared after acceptance.</p>
      </section>}
  </div>;
}
