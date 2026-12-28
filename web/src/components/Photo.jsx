import {useEffect, useRef, useState} from "react";
import {Camera, Trash2} from "lucide-react";
import {preparePhoto, PhotoError} from "../preparePhoto";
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

export default function Photo({name,role}) {
  const [state,setState]=useState("loading");
  const [revision,bump]=useState(0);
  const [file,setFile]=useState(null);
  const [preview,setPreview]=useState("");
  const [saving,setSaving]=useState(false);
  const [preparing,setPreparing]=useState(false);
  const busy=saving||preparing;
  const [message,setMessage]=useState("");
  const input=useRef(null);
  const url="/me/photo/"+role;
  useEffect(()=>{
    if(!file) return;
    const object=URL.createObjectURL(file);
    setPreview(object);
    return ()=>URL.revokeObjectURL(object);
  },[file]);
  function clear(){setFile(null);setPreview("");setMessage("");}
  async function choose(e){
    const next=e.target.files[0];
    if(!next||busy) return;
    e.target.value="";
    clear();
    setPreparing(true);
    try {
      setFile(await preparePhoto(next));
    } catch(error) {
      setMessage(error instanceof PhotoError ? error.message : "Couldn’t read that file. Try another photo.");
    } finally {
      setPreparing(false);
    }
  }
  async function save(remove=false){
    if(busy||(!remove&&!file)) return;
    setSaving(true);
    try {
      if(remove) await api.delete(url);
      else await api.put(url,file,{headers:{"Content-Type":file.type,"X-Share-Photo":role}});
      clear();bump(v=>v+1);setState("loading");
      setMessage(remove?"Photo removed.":"Photo saved.");
    } catch(e){
      const status=e.response?.status;
      const detail=e.response?.data?.detail;
      if(status===401) setMessage("Your session has expired. Sign in and try again.");
      else if(status===403) setMessage("You don’t have permission to change this profile photo.");
      else if(typeof detail==="string") setMessage(detail);
      else if(!e.response) setMessage("Couldn’t reach TutorLink. Check your connection and try again.");
      else setMessage("TutorLink couldn’t update the photo. Please try again later.");
    } finally {setSaving(false);}
  }
  return <section className="photo panel">
    <Avatar name={name} url={url} revision={revision} preview={preview} onState={setState}/>
    <div><h2>Profile photo <small>Optional</small></h2>
      <p>{role==="tutor"?"Help students recognize you. Your tutor photo will be public on your listing.":"Help tutors recognize you. Only tutors receiving your pending or accepted requests can see your student photo."}</p>
      <input ref={input} hidden disabled={busy} type="file" aria-label="Profile photo" accept="image/jpeg,image/png" onChange={choose}/>
      <div className="actions">
        <button className="btn" disabled={busy} onClick={()=>input.current.click()}><Camera/>{file?"Choose another":state==="shared"?"Change photo":"Choose photo"}</button>
        {file?<><button className="btn btn-primary" disabled={busy} onClick={()=>save()}>{role==="tutor"?"Publish tutor photo":"Share with my tutors"}</button>
          <button className="link" disabled={busy} onClick={clear}>Cancel</button></>:
          state==="shared"||state==="error"?<button className="link" disabled={busy} onClick={()=>save(true)}><Trash2/> Remove photo</button>:<small>JPG or PNG · Up to 25 MB</small>}
      </div>
      <div role="status">{preparing?"Preparing photo on this device…":saving?"Updating…":
        message||(file?"Preview only. Share when you’re ready.":state==="error"?"Could not load your photo.":"")}</div>
    </div>
  </section>;
}
