import {useEffect,useState} from "react";
import {Link} from "react-router-dom";
import {Circle, CircleCheck, Pencil} from "lucide-react";
import {supabase} from "../lib/supabase";
import {useCatalog} from "../useCatalog";
import {Avatar} from "./Photo";
import {CourseList} from "./Courses";

export default function TutorSetup({user}){
  const {courses}=useCatalog();
  const [profile,setProfile]=useState(null);
  const [photo,setPhoto]=useState("loading");
  useEffect(()=>{
    let active=true;
    supabase.from("tutor_profiles").select("bio,course_codes,subjects")
      .eq("id",user.id).maybeSingle().then(({data,error})=>{
        if(active)setProfile(error||!data?false:data);
      });
    return ()=>{active=false;};
  },[user.id]);
  const listed=(profile?.course_codes||[]).map(code=>({code,title:courses.find(c=>c.code===code)?.title||""}));
  const checks=[[!!profile?.bio?.trim(),"Profile introduction","Write a short bio"],
    [!!listed.length,"Courses selected","Choose your courses"]];
  return <aside>
    <div className="row-title"><h2>My courses</h2>
      <Link className="link" to="/tutor/profile">Edit profile <Pencil/></Link></div>
    {profile===null?<p>Loading profile…</p>:profile===false?<p role="alert">Couldn’t load your profile. Try again from My profile.</p>:<>
      <CourseList tutor={{courses:listed,legacy:profile.course_codes===null?profile.subjects:[]}}/>
      <h2>Profile setup</h2>
      <ul className="checklist">{checks.map(([done,yes,no])=><li key={yes}>
        {done?<><CircleCheck aria-label="Complete"/>{yes}</>:<><Circle aria-hidden="true"/><Link className="link" to="/tutor/profile">{no}</Link></>}
      </li>)}</ul>
      <div className="photo-tip"><Avatar name={user.name} url="/me/photo/tutor" onState={setPhoto}/>
        {photo==="shared"?<Link to="/tutor/profile">Manage photo</Link>:
          <Link to="/tutor/profile">{photo==="empty"?"Add a photo":"Profile photo"} <small>(optional)</small></Link>}</div>
    </>}
  </aside>;
}
