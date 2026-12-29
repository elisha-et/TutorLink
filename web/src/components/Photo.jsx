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
  const [image,setImage]=useState(null);
  const src=image?.url===url&&image?.revision===revision?image?.src:null;
  useEffect(()=>{
    setImage(null);
    if (!url) return;
    let active=true, object;
    const controller=new AbortController();
    loadPhoto(url,controller.signal).then(({data,status})=>{
      if (!active) return;
      if (status===200 && data.type==="image/jpeg") {
        object=URL.createObjectURL(data);
        setImage({url,revision,src:object});
        onState?.("shared");
      } else onState?.("empty");
    }).catch(()=>{if(active) onState?.("error");});
    return ()=>{active=false;controller.abort();if(object) URL.revokeObjectURL(object);};
  },[url,revision,onState]);
  const initials=(name||"TutorLink").trim().split(/\s+/).slice(0,2).map(s=>s[0]).join("").toUpperCase();
  return <span className="avatar" aria-hidden="true">{preview||src ? <img alt="" src={preview||src}/> : initials}</span>;
}

const jpeg=bytes=>bytes?"data:image/jpeg;base64,"+bytes:"";
const modes=[
  ["public","Public","Anyone can see this photo on your tutor listing."],
  ["requests","Requests only","Only students with pending or accepted requests can see it in their requests and sessions."],
  ["private","Only me","Hide your tutor photo from everyone else."]
];

export function PeerAvatar({row,role,active}){
  const student=role==="student";
  const name=row[student?"tutor_name":"student_name"];
  const url=active?"/help-requests/"+row.id+(student?"/tutor-photo":"/photo"):
    student?"/photos/tutors/"+row.tutor_id:null;
  return <Avatar name={name} url={url}/>;
}

export default function Photo({name,role}){
  const {user}=useAuth();
  return <PhotoPanel key={user.id+role} name={name} role={role}/>;
}

function PhotoPanel({name,role}){
  const location=useLocation();
  const navigate=useNavigate();
  const prompt=useRef(null);
  const [state,setState]=useState(null);
  const [refresh,reload]=useState(0);
  const [error,setError]=useState("");
  const [message,setMessage]=useState("");
  const [busy,setBusy]=useState("");
  const [editing,edit]=useState(null);
  const [mode,setMode]=useState("private");
  const [confirm,setConfirm]=useState(false);
  const canvas=useRef(null), input=useRef(null);
  const url="/me/photo/"+role;

  useEffect(()=>{
    const controller=new AbortController();
    api.get(url+"/settings",{signal:controller.signal}).then(({data})=>{
      if(!controller.signal.aborted){setState(data);setMode(data.mode);}
    }).catch(()=>{
      if(!controller.signal.aborted)setError("Couldn’t load your photo settings.");
    });
    return ()=>controller.abort();
  },[url,refresh]);

  function reset(){
    edit(null);setMode(state?.mode||"private");setConfirm(false);setMessage("");setError("");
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
  async function save(source){
    if(!state||busy)return;
    setBusy("Updating…");setError("");setMessage("");
    try{
      const headers={"X-Photo-Revision":state.revision};
      if(source==="remove"){
        await api.delete(url,{headers});
      }else{
        headers["X-Photo-Source"]=source;
        headers["X-Photo-Visibility"]=mode;
        let data=null;
        if(source==="upload"){
          headers["Content-Type"]="image/jpeg";
          headers["X-Photo-Replace"]="both-profiles";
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
  const student=role==="student";
  const current=state?.picture;
  const added=location.state?.photoFor===role;
  const offer=added&&!!current&&state.mode==="private";
  useEffect(()=>{
    if(!state||!added)return;
    if(offer)prompt.current?.focus({preventScroll:true});
    else navigate(location.pathname,{replace:true,state:null});
  },[state,added,offer,location.pathname,navigate]);

  function skip(){
    reset();
    setMessage("Sharing unchanged. You can share later from this profile.");
    navigate(location.pathname,{replace:true,state:null});
  }
  const changes=mode!==state?.mode;
  const publicElsewhere=editing&&student&&state?.replacement_audience==="public";
  const publishes=mode==="public"||publicElsewhere;
  const button=publishes?"Publish publicly":mode==="private"?"Save privately":
    student?"Share with my tutors":"Save for requests";
  return <section className="photo panel" aria-label="Profile photo">
    <div className="photo-head">
      <Avatar name={name} preview={jpeg(current)}/>
      <div><h2>Profile photo <small>Optional</small></h2>
        <p>One saved photo. Each profile has its own visibility.</p>
      </div>
    </div>
    {state&&<fieldset disabled={!!busy} className="photo-controls">
      <legend>Photo and sharing</legend>
      {offer&&<div className="photo-offer">
        <h3 ref={prompt} tabIndex={-1}>Use your saved photo on your {role} profile?</h3>
        <p>Choose who can see it here or keep it private.</p>
        <button type="button" className="link" onClick={skip}>Skip for now</button>
      </div>}
      {state.different&&<p>You still have two different photos. Changing visibility keeps both. Saving a new image or crop replaces both.</p>}
      {confirm?<div>
        <p>Remove your saved photo from both profiles and stop all sharing?</p>
        <div className="actions">
          <button type="button" className="btn btn-primary" onClick={()=>save("remove")}>Remove from both profiles</button>
          <button type="button" className="link" onClick={reset}>Cancel</button>
        </div>
      </div>:<>
        {editing?<CropEditor image={editing.image} canvas={canvas} disabled={!!busy}/>:<>
          <input ref={input} hidden type="file" aria-label="Profile photo" accept="image/jpeg,image/png"
            onChange={e=>{const f=e.target.files[0];e.target.value="";choose(f);}}/>
          {!offer&&<div className="actions">
            <button type="button" className="btn" onClick={()=>input.current.click()}><Camera/>{current?"Change photo":"Choose photo"}</button>
            {current&&<button type="button" className="link" onClick={()=>
              choose(new Blob([Uint8Array.from(atob(current),ch=>ch.charCodeAt(0))],{type:"image/jpeg"}))}>Edit crop</button>}
            {current&&<button type="button" className="link" onClick={()=>setConfirm(true)}><Trash2/> Remove photo</button>}
            <small>JPG or PNG · Up to 25 MB</small>
          </div>}
        </>}
        {(current||editing)&&<div className="role-privacy">
          {student?<><label><input type="checkbox" checked={mode==="requests"}
            onChange={e=>setMode(e.target.checked?"requests":"private")}/>
            Share my photo with tutors I request help from</label>
            <small>Visible only during pending and accepted requests. Switch off to hide your student photo.</small></>:
            <div role="radiogroup" aria-label="Tutor photo visibility">
              <h3>Tutor photo visibility</h3>
              {modes.map(([value,title,help])=><label key={value}>
                <input type="radio" name="tutor-photo" value={value} checked={mode===value}
                  onChange={()=>setMode(value)}/><span>{title}<small>{help}</small></span>
              </label>)}
            </div>}
          {editing&&current&&<p>This replaces the saved image on both profiles.
            {publicElsewhere?" The new photo will also be public on your tutor listing.":
              state.replacement_audience==="requests"?" Your other profile will also show it on active requests.":" Your other profile stays private."}</p>}
          {(changes||editing)&&<div className="actions">
            <button type="button" className="btn btn-primary" onClick={()=>save(editing?"upload":"saved")}>{button}</button>
            <button type="button" className="link" onClick={reset}>Cancel</button>
          </div>}
        </div>}
      </>}
    </fieldset>}
    {error&&<div role="alert">{error} <button type="button" className="link" onClick={retry}>Reload settings</button></div>}
    <div role="status">{busy||(!state&&!error?"Loading photo…":message)}</div>
  </section>;
}
