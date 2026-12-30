import {TutorRating} from "../components/Rating";
import {useEffect,useState} from "react";
import {useLocation,Link,useParams} from "react-router-dom";
import {ArrowLeft,ArrowRight} from "lucide-react";
import {Avatar} from "../components/Photo";
import {CourseList} from "../components/Courses";
import {useAuth} from "../auth";
import {dateKey} from "../dates";
import SlotPicker from "../components/SlotPicker";
import {getTutor} from "../api";

export default function TutorDetail(){
  const {user,loading}=useAuth();
  const {tutor_id}=useParams();
  const {search}=useLocation();
  const [tutor,setTutor]=useState(null);
  const [choice,choose]=useState(null);
  const [error,setError]=useState(false);
  useEffect(()=>{
    if(loading||user?.id===tutor_id)return;
    setError(false);setTutor(null);
    let live=true;
    getTutor(tutor_id).then(t=>{if(live)setTutor(t);}).catch(()=>{if(live)setError(true);});
    return ()=>{live=false;};
  },[tutor_id,loading,user?.id]);
  useEffect(()=>{choose(null);},[tutor_id,search]);
  if(loading)return <p role="status">Loading…</p>;
  if(user && (user.id===tutor_id||user.id===tutor?.tutor_id))return <div className="page-shell">
    <p>Choose another tutor to request help.</p><Link className="link" to="/browse">Browse tutors</Link></div>;
  const params=new URLSearchParams(search);
  const day=params.get("day")||"";
  const duration=params.get("minutes")==="60"?60:30;
  params.set("tutor_id",tutor_id);
  if(choice){
    params.set("day",dateKey(choice.start));
    params.set("minutes",choice.minutes);
    params.set("slot",Date.parse(choice.start));
    params.delete("at");
  }
  const code=tutor?.courses?.find(c=>c.code.replace(" ","")===params.get("q")?.toUpperCase().replace(/[\s-]/g,""))?.code;
  if(code)params.set("q",code);
  return <div className="page-shell"><Link className="link" to={"/browse"+search}><ArrowLeft/> Back to tutors</Link>
    {error?<p role="alert">This tutor is unavailable.</p>:!tutor?<p>Loading tutor…</p>:
      <section className="panel detail">
        <div className="intro"><Avatar name={tutor.name} url={"/photos/tutors/"+tutor_id}/>
          <div><small>Peer tutor</small><h1>{tutor.name}</h1><TutorRating tutor={tutor}/><p>{tutor.bio}</p></div></div>
        <h2>Courses</h2><CourseList tutor={tutor} showRatings/>
        <h2>Choose a time</h2>
        <p>Select a highlighted date, then a start time. You’ll review your request before sending it. The tutor must approve your session.</p>
        <SlotPicker key={tutor_id+search} tutor={tutor_id} choice={choice} choose={choose}
          duration={duration} initialDay={day} preferred={params.get("at")??""} profile/>
        {choice&&<Link className="btn btn-primary" to={"/student/request?"+params}>Continue to request <ArrowRight/></Link>}
        <p>Contact details are shared after acceptance.</p>
      </section>}
  </div>;
}
