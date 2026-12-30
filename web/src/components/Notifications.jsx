import {useCallback,useEffect,useRef,useState} from "react";
import {useLocation,useNavigate} from "react-router-dom";
import {Bell,X} from "lucide-react";
import {api} from "../api";
import {useAuth} from "../auth";
import "./notifications.css";

const labels={
  attendance:"Confirm session attendance",reconfirm:"Reconfirm session attendance",review:"Your session is complete · Rate your tutor",
  requested:"New help request",accepted:"Request accepted",confirmed:"Session confirmed",
  declined:"Request declined",closed:"Request closed",cancelled:"Booking cancelled",
  proposed:"New time proposed",approved:"New time confirmed",rejected:"Time change declined",
  withdrawn:"Time change withdrawn",day:"Session within 24 hours",hour:"Session within an hour"
};
const eastern=new Intl.DateTimeFormat("en-US",{
  month:"short",day:"numeric",hour:"numeric",minute:"2-digit",timeZone:"America/New_York"
});
const when=value=>eastern.format(new Date(value))+" ET";

function age(value){
  const mins=Math.floor((Date.now()-Date.parse(value))/60000);
  if(mins<1)return "Just now";
  if(mins<60)return mins+"m ago";
  if(mins<1440)return Math.floor(mins/60)+"h ago";
  return when(value);
}

export default function Notifications({closeMenu}){
  const {user,switchRole}=useAuth();
  const navigate=useNavigate();
  const location=useLocation();
  const [open,setOpen]=useState(false);
  const [items,setItems]=useState(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const container=useRef(null);
  const bell=useRef(null);
  const pending=useRef(null);
  const saving=useRef(false);
  const last=useRef(0);
  const refresh=useCallback(async(force=false)=>{
    if(document.hidden||saving.current||pending.current||(!force&&Date.now()-last.current<5000))return;
    const task=new AbortController();
    pending.current=task;
    try {
      const {data}=await api.get("/notifications",{signal:task.signal,timeout:30000});
      if(!task.signal.aborted){
        setItems(data);setError("");last.current=Date.now();
      }
    } catch {
      if(!task.signal.aborted)setError("Couldn’t refresh notifications.");
    } finally {
      if(pending.current===task)pending.current=null;
    }
  },[]);
  useEffect(()=>{
    const resume=()=>refresh();
    resume();
    const sync=()=>{
      // An earlier poll may still include a prompt just resolved by the user.
      pending.current?.abort();pending.current=null;
      refresh(true);
    };
    window.addEventListener("inbox-refresh",sync);
    const timer=setInterval(resume,60000);
    document.addEventListener("visibilitychange",resume);
    window.addEventListener("focus",resume);
    return ()=>{
      pending.current?.abort();pending.current=null;
      clearInterval(timer);
      window.removeEventListener("inbox-refresh",sync);
      document.removeEventListener("visibilitychange",resume);
      window.removeEventListener("focus",resume);
    };
  },[refresh]);
  useEffect(()=>{setOpen(false);},[location.key]);
  useEffect(()=>{
    if(!open)return;
    const outside=e=>{if(!container.current?.contains(e.target))setOpen(false);};
    document.addEventListener("pointerdown",outside);
    document.addEventListener("focusin",outside);
    return ()=>{
      document.removeEventListener("pointerdown",outside);
      document.removeEventListener("focusin",outside);
    };
  },[open]);

  function close(){setOpen(false);bell.current?.focus();}
  async function apply(rows,read=false){
    if(saving.current)return;
    const item=rows[0];
    if(read&&!user.roles.includes(item.role)){
      setError("This role is no longer available. Refresh your account.");return;
    }
    saving.current=true;
    pending.current?.abort();pending.current=null;
    setBusy(true);setError("");
    try{
      const {data}=await api.post("/notifications",{
        action:read?"read":"dismiss",ids:rows.map(x=>x.id)
      },{timeout:30000});
      if(!container.current)return;
      setItems(data);
      if(!read){bell.current?.focus();return;}
      if(item.role!==user.activeRole)await switchRole(item.role);
      if(!container.current)return;
      setOpen(false);
      navigate("/"+item.role+"/requests?request="+encodeURIComponent(item.request_id));
    }catch(e){
      setError(e.response?.status===404?"That update is no longer available. Refresh to see recent changes.":
        read?"Couldn’t open this request. Try again or check My requests.":"Couldn’t dismiss. Please try again.");
    }finally{saving.current=false;setBusy(false);}
  }
  const unread=items?.filter(x=>!x.read_at).length;
  return <div className="inbox" ref={container} onKeyDown={e=>{if(e.key==="Escape"&&open)close();}}>
    <button className="icon inbox-bell" ref={bell} aria-expanded={open} aria-controls={open?"updates":undefined}
      aria-label={"Notifications"+(unread!=null?", "+unread+" unread":"")+(error?", refresh needed":"")}
      onClick={()=>{closeMenu();if(!open)refresh(true);setOpen(!open);}}>
      <Bell aria-hidden="true"/>{!!unread&&<span/>}
    </button>
    {open&&<section id="updates" aria-label="Notifications" className="inbox-panel">
      <div className="inbox-heading">
        <h2>Notifications</h2>
        {!!items?.length&&<button className="link" title="Dismiss all displayed notifications across roles"
          disabled={busy} onClick={()=>apply(items)}>Clear all</button>}
        <button className="icon" aria-label="Close notifications" onClick={close}><X/></button>
      </div>
      {error&&<p role="alert">{error} <button className="link" onClick={()=>refresh(true)}>Refresh</button></p>}
      {!error&&(!items||!items.length)&&<p role="status">{items?"You’re all caught up.":"Loading notifications…"}</p>}
      {!!items?.length&&<>
        <small>{unread} unread · {user.roles.length>1?"Both roles":"Recent updates"}{items.length===100?" · Latest 100":""}</small>
        <ul aria-busy={busy}>
          {items.map(item=>{
            const label=labels[item.kind];
            return <li key={item.id} className={item.read_at?"":"unread"}>
              <button className="inbox-entry" disabled={busy} onClick={()=>apply([item],true)}>
                <span><b>{item.role==="student"?"Student":"Tutor"}{!item.read_at?" · Unread":""}</b>
                  <time dateTime={item.visible_at} title={when(item.visible_at)}>{age(item.visible_at)}</time></span>
                <strong>{label}</strong>
                <small>{[item.course,item.session_at&&when(item.session_at)].filter(Boolean).join(" · ")}</small>
              </button>
              <button className="icon" disabled={busy} aria-label={"Dismiss "+label} onClick={()=>apply([item])}><X/></button>
            </li>;
          })}
        </ul>
      </>}
    </section>}
  </div>;
}
