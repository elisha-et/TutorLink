import {meetingUrl} from "../meeting";
import {useEffect,useState} from "react";
import {Link} from "react-router-dom";
import {Circle, CircleCheck, Pencil} from "lucide-react";
import {api} from "../api";
import {dateKey,dayName} from "../dates";
import {supabase} from "../lib/supabase";
import {useCatalog} from "../useCatalog";
import {Avatar} from "./Photo";
import {CourseList} from "./Courses";

function AvailabilityCheck(){
  const [hours,setHours]=useState(null);
  const [attempt,retry]=useState(0);
  useEffect(()=>{
    const controller=new AbortController();
    const read=()=>api.get("/availability",{signal:controller.signal,timeout:15000});
    read()
      .catch(error=>{
        // Retry one interrupted read. Never retry an authorization failure.
        if(controller.signal.aborted||(error.response&&error.response.status<500))throw error;
        return read();
      })
      .then(({data})=>{
        const valid=Array.isArray(data?.week)&&data.week.length===7&&data.week.every(Array.isArray);
        if(!controller.signal.aborted)setHours(valid?data:false);
      })
      .catch(()=>{if(!controller.signal.aborted)setHours(false);});
    return ()=>controller.abort();
  },[attempt]);

  if(hours===null)return <li role="status">Checking availability…</li>;
  if(!hours)return <li><span role="alert">Couldn’t check availability.</span>
    <button className="link" onClick={()=>{setHours(null);retry(n=>n+1);}}>Retry</button></li>;

  // The API validates and normalizes weekly ranges. A break affects slots, not setup.
  const today=dateKey();
  const weekly=hours.revision>0&&hours.week.some(day=>day.some(range=>{
    if(!Array.isArray(range))return false;
    const [start,end]=range;
    return Number.isInteger(start)&&Number.isInteger(end)&&start>=0&&end<=1440&&
      start<end&&start%30===0&&end%30===0;
  }));
  if(!weekly||(hours.ends_on&&hours.ends_on<today)){
    return <li><Circle aria-hidden="true"/><Link className="link" to="/tutor/availability">Set your availability</Link></li>;
  }
  const pause=hours.breaks?.find(([start,end])=>start<=today&&today<=end);
  return <li><CircleCheck aria-label="Complete"/><span>Weekly hours set
    {hours.starts_on>today?` · Starts ${dayName(hours.starts_on)}`:
      pause?` · On break through ${dayName(pause[1])}`:null}</span></li>;
}

export default function TutorSetup({user}){
  const {courses}=useCatalog();
  const [profile,setProfile]=useState(null);
  const [photo,setPhoto]=useState("loading");
  useEffect(()=>{
    let active=true;
    supabase.from("tutor_profiles").select("bio,course_codes,subjects,scheduling_link")
      .eq("id",user.id).maybeSingle().then(({data,error})=>{
        if(active)setProfile(error||!data?false:data);
      });
    return ()=>{active=false;};
  },[user.id]);
  const listed=(profile?.course_codes||[]).map(code=>({code,title:courses.find(c=>c.code===code)?.title||""}));
  const checks=[[!!profile?.bio?.trim(),"Profile introduction","Write a short bio"],
    [!!listed.length,"Courses selected","Choose your courses"],
    [!!meetingUrl(profile?.scheduling_link),"Meeting link set","Add a meeting link"]];
  return <aside>
    <div className="row-title"><h2>My courses</h2>
      <Link className="link" to="/tutor/profile">Edit profile <Pencil/></Link></div>
    {profile===null?<p>Loading profile…</p>:profile===false?<p role="alert">Couldn’t load your profile. Try again from My profile.</p>:<>
      <CourseList tutor={{courses:listed,legacy:profile.course_codes===null?profile.subjects:[]}}/>
      <h2>Profile setup</h2>
      <ul className="checklist">{checks.map(([done,yes,no])=><li key={yes}>
        {done?<><CircleCheck aria-label="Complete"/>{yes}</>:<><Circle aria-hidden="true"/><Link className="link" to="/tutor/profile">{no}</Link></>}
      </li>)}
        <AvailabilityCheck/>
      </ul>
      {!meetingUrl(profile.scheduling_link)&&<p className="meeting-note">Add a Google Meet or Zoom link to appear in search and receive new requests. Existing sessions are unchanged.</p>}
      <div className="photo-tip"><Avatar name={user.name} url="/me/photo/tutor" onState={setPhoto}/>
        {photo==="shared"?<Link to="/tutor/profile">Manage photo</Link>:
          <Link to="/tutor/profile">{photo==="empty"?"Add a photo":"Profile photo"} <small>(optional)</small></Link>}</div>
    </>}
  </aside>;
}
