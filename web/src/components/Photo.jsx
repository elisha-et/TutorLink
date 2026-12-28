import {useEffect, useRef, useState} from "react";
import {useLocation, useNavigate} from "react-router-dom";
import {Camera, Trash2} from "lucide-react";
import {decodePhoto, encodePhoto, PhotoError} from "../preparePhoto";
import {useAuth} from "../auth";
import CropEditor from "./CropEditor";
import {api} from "../api";

// Multiple requests can refer to one tutor. Share only overlapping directory
// reads, never a resolved image or an authenticated student/owner read.
const pending = new Map();
async function fetchPhoto(url, signal) {
  const options = {responseType:"blob",signal};
  try {
    return await api.get(url,options);
  } catch (error) {
    if (![502,503,504].includes(error.response?.status)) throw error;
    await new Promise(resolve=>setTimeout(resolve,500));
    return api.get(url,options);
  }
}
function loadPhoto(url,signal) {
  if (!url.startsWith("/photos/tutors/")) return fetchPhoto(url,signal);
  if (!pending.has(url)) {
    pending.set(url,fetchPhoto(url).finally(()=>pending.delete(url)));
  }
  return pending.get(url);
}

export function Avatar({name, url, preview, onState, revision=0}) {
  const [src,setSrc]=useState("");
  useEffect(()=>{
    setSrc("");
    if (!url) return;
    let active=true, object;
    const controller=new AbortController();
    loadPhoto(url,controller.signal).then(({data,status})=>{
      if (!active) return;
      if (status===200 && data.type==="image/jpeg") {
        object=URL.createObjectURL(data);
        setSrc(object);
        onState?.("shared");
      } else onState?.("empty");
    }).catch(()=>{if(active) onState?.("error");});
    return ()=>{active=false;controller.abort();if(object) URL.revokeObjectURL(object);};
  },[url,revision,onState]);
  const initials=(name||"TutorLink").trim().split(/\s+/).slice(0,2).map(s=>s[0]).join("").toUpperCase();
  return <span className="avatar" aria-hidden="true">{preview||src ? <img alt="" src={preview||src}/> : initials}</span>;
}

const jpeg=bytes=>bytes?"data:image/jpeg;base64,"+bytes:"";
const nobody={student:false,tutor:false};
function audience({student,tutor}){
  if(tutor)return student?"Public tutor listing and tutors on active requests":"Public tutor listing";
  return student?"Tutors on active requests only":"Only you";
}

export default function Photo({name,role}){
  const {user}=useAuth();
  return <PhotoPanel key={user.id+role} roles={user.roles||[role]} name={name} role={role}/>;
}

function PhotoPanel({name,role,roles}){
  const location=useLocation();
  const navigate=useNavigate();
  const prompt=useRef(null);
  const [state,setState]=useState(null);
  const [refresh,reload]=useState(0);
  const [error,setError]=useState("");
  const [message,setMessage]=useState("");
  const [busy,setBusy]=useState("");
  const [editing,edit]=useState(null);
  const [sharing,chooseAudience]=useState(nobody);
  const [confirm,setConfirm]=useState(false);
  const canvas=useRef(null), input=useRef(null);
  const url="/me/photo/"+role;

  useEffect(()=>{
    const controller=new AbortController();
    api.get(url+"/settings",{signal:controller.signal}).then(({data})=>{
      if(!controller.signal.aborted)setState(data);
    }).catch(()=>{
      if(!controller.signal.aborted)setError("Couldn’t load your photo settings.");
    });
    return ()=>controller.abort();
  },[url,refresh]);

  function reset(){
    edit(null);chooseAudience(nobody);setConfirm(false);setMessage("");setError("");
  }
  function retry(){
    reset();setState(null);reload(n=>n+1);
  }
  async function choose(file){
    if(!file||busy)return;
    reset();setBusy("Preparing photo on this device…");
    try{
      const image=await decodePhoto(file);
      edit({image,source:"upload"});
    }catch(e){
      setError(e instanceof PhotoError?e.message:"Couldn’t read the file. Try another photo.");
    }finally{setBusy("");}
  }
  async function save(source,next){
    if(!state||busy)return;
    setBusy("Updating…");setError("");setMessage("");
    try{
      const headers={"X-Photo-Revision":state.revision};
      if(source==="remove"){
        await api.delete(url,{headers});
      }else{
        headers["X-Photo-Source"]=source;
        headers["X-Photo-Visibility"]=next.tutor?(next.student?"both":"tutor"):(next.student?"student":"private");
        let data=null;
        if(source==="upload"){
          headers["Content-Type"]="image/jpeg";
          data=await encodePhoto(canvas.current);
        }
        await api.put(url,data,{headers});
      }
      retry();
      setMessage(source==="remove"?"Photo removed.":source==="upload"?"Photo saved.":"Sharing updated.");
    }catch(e){
      const detail=e.response?.data?.detail;
      if(e instanceof PhotoError)setError(e.message);
      else if(e.response?.status===401)setError("Your session expired. Sign in and try again.");
      else if(e.response?.status===403)setError("You don’t have permission to change this photo.");
      else if(typeof detail==="string")setError(detail);
      else if(!e.response)setError("Couldn’t reach TutorLink. Check your connection and try again.");
      else setError("Couldn’t update the photo. Please try again later.");
    }finally{setBusy("");}
  }
  const different=state?.student&&state.tutor&&state.student!==state.tutor;
  const source=state?.[role]?role:state?.student?"student":state?.tutor?"tutor":"private";
  const current=state?.[source];
  const active={student:!!state?.student,tutor:!!state?.tutor};
  const added=location.state?.photoFor===role;
  const offer=added&&!!current&&!active[role];
  useEffect(()=>{
    if(!state||!added)return;
    if(offer)prompt.current?.focus({preventScroll:true});
    else navigate(location.pathname,{replace:true,state:null});
  },[state,added,offer,location.pathname,navigate]);

  function skip(){
    setError("");
    setMessage("Sharing unchanged. You can share later from this profile.");
    navigate(location.pathname,{replace:true,state:null});
  }
  const button=sharing.tutor?(sharing.student?"Publish and share":"Publish tutor photo"):
    sharing.student?"Share with my tutors":"Save privately";
  return <section className="photo panel" aria-label="Profile photo">
    <div className="photo-head">
      <Avatar name={name} preview={jpeg(current)}/>
      <div><h2>Profile photo <small>Optional</small></h2>
        <p>One photo for both profiles. Only you see it unless you choose to share.</p>
        {current&&<p><strong>Currently visible to</strong> · {audience(active)}</p>}
      </div>
    </div>
    {offer&&<div className="photo-offer">
      <h3 ref={prompt} tabIndex={-1}>{role==="tutor"
        ?"Publish your saved photo on your tutor listing?"
        :"Share your saved photo with tutors you request help from?"}</h3>
      <p>{role==="tutor"
        ?"Anyone browsing TutorLink could see this photo. Your student sharing choice stays the same."
        :"Only tutors on your pending and accepted requests would see it there. Your tutor listing stays the same."}</p>
      <div className="actions">
        <button className="btn btn-primary" type="button" disabled={!!busy}
          onClick={()=>save(source,{...active,[role]:true})}>
          {role==="tutor"?"Publish publicly":"Share with my tutors"}
        </button>
        <button type="button" disabled={!!busy} className="link" onClick={skip}>Skip for now</button>
      </div>
    </div>}
    {state&&!offer&&<fieldset disabled={!!busy} className="photo-controls">
      <legend>Photo and sharing</legend>
      {different&&<div className="legacy-photos">
        <p>You have two different photos. Choose one to replace both, or cancel to keep them separate. Stopping one share removes that photo and keeps the other.</p>
        {["student","tutor"].map(key=><div key={key}>
          <img alt={key==="student"?"Active request photo":"Public tutor photo"} src={jpeg(state[key])}/>
          {!editing&&<button type="button" className="link" onClick={()=>{reset();edit({source:key});}}>Use {key} photo for both</button>}
        </div>)}
      </div>}
      {editing?<div>
        {editing.image?<CropEditor image={editing.image} canvas={canvas} disabled={!!busy}/>:
          <img className="chosen-photo" alt="Chosen photo" src={jpeg(state[editing.source])}/>}
        <h3>Who can see this photo?</h3>
        {roles.includes("student")&&<label><input type="checkbox" checked={sharing.student}
          onChange={e=>chooseAudience({...sharing,student:e.target.checked})}/>
          Tutors on my pending and accepted requests</label>}
        {roles.includes("tutor")&&<label><input type="checkbox" checked={sharing.tutor}
          onChange={e=>chooseAudience({...sharing,tutor:e.target.checked})}/>
          Anyone viewing my public tutor listing</label>}
        <p><strong>After saving</strong> · {audience(sharing)}. {current&&"This replaces your previous photo and stops sharing with unchecked audiences."}</p>
        <div className="actions">
          <button type="button" className="btn btn-primary" onClick={()=>save(editing.source,sharing)}>{button}</button>
          <button type="button" className="link" onClick={reset}>Cancel</button>
        </div>
      </div>:confirm?<div>
        <p>Remove your photo from both profiles and stop all sharing?</p>
        <div className="actions">
          <button type="button" className="btn btn-primary" onClick={()=>save("remove")}>Remove from both profiles</button>
          <button type="button" className="link" onClick={reset}>Cancel</button>
        </div>
      </div>:<>
        <input ref={input} hidden type="file" aria-label="Profile photo" accept="image/jpeg,image/png"
          onChange={e=>{const f=e.target.files[0];e.target.value="";choose(f);}}/>
        <div className="actions">
          <button type="button" className="btn" onClick={()=>input.current.click()}><Camera/>{current?"Change photo":"Choose photo"}</button>
          {current&&!different&&<button type="button" className="link" onClick={()=>
            choose(new Blob([Uint8Array.from(atob(current),ch=>ch.charCodeAt(0))],{type:"image/jpeg"}))}>Edit crop</button>}
          {current&&<button type="button" className="link" onClick={()=>setConfirm(true)}><Trash2/> Remove photo</button>}
          <small>JPG or PNG · Up to 25 MB</small>
        </div>
        {current&&<div className="sharing">
          {roles.includes("student")&&<div><span>Pending and accepted requests</span>
            <button className="link" type="button" onClick={()=>save(different?"tutor":source,{...active,student:!active.student})}>
              {active.student?"Stop sharing with my tutors":"Share with my tutors"}</button></div>}
          {roles.includes("tutor")&&<div><span>Public tutor listing</span>
            <button className="link" type="button" onClick={()=>save(different?"student":source,{...active,tutor:!active.tutor})}>
              {active.tutor?"Unpublish tutor photo":"Publish tutor photo"}</button></div>}
        </div>}
      </>}
    </fieldset>}
    {error&&<div role="alert">{error} <button type="button" className="link" onClick={retry}>Reload settings</button></div>}
    <div role="status">{busy||(!state&&!error?"Loading photo…":message)}</div>
  </section>;
}
