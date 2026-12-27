import {useState,useEffect} from "react";
import {Link} from "react-router-dom";
import {ArrowUpRight,RotateCw} from "lucide-react";
import {api,getContactInfo} from "../api";
import {Avatar} from "../components/Photo";

function RequestCard({row,role,update}) {
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [confirm,setConfirm]=useState(false);
  const [contact,setContact]=useState(null);
  const student=role==="student";
  const peer=student?"tutor":"student";
  const name=row[peer+"_name"];
  const active=["pending","accepted"].includes(row.status);
  const photo=student?"/photos/tutors/"+row.tutor_id:active?"/help-requests/"+row.id+"/photo":null;
  async function act(status){
    setError("");setBusy(true);
    try {
      if(status==="contact"){
        if(contact)setContact(null);
        else setContact((await getContactInfo(row.id))[peer]);
      }else{
        await api.patch("/help-requests/"+row.id,{status});
        setContact(null);setConfirm(false);update(row.id,status);
      }
    } catch {setError("Could not complete this action. Refresh requests and try again.");}
    finally {setBusy(false);}
  }
  return <article className="request form-card">
    <div className="intro"><Avatar name={name} url={photo}/>
      <div><small>{student?"Tutor":"Student"} · {name}</small>
        <h3>{row.subject}</h3></div><span className={"status "+row.status}>{row.status[0].toUpperCase()+row.status.slice(1)}</span>
    </div>
    <p>{row.description}</p>
    <small>{row.created_at&&new Date(row.created_at).toLocaleDateString("en-US",{month:"short",day:"numeric",year:"numeric"})}
      {!!row.preferred_times?.length&&" · Preferred times: "+row.preferred_times.join(", ")}</small>
    {active&&<div className="actions">
      {!student&&row.status==="pending"&&<>
        <button className="btn btn-primary" disabled={busy} onClick={()=>act("accepted")}>Accept</button>
        <button className="btn" disabled={busy} onClick={()=>act("declined")}>Decline</button></>}
      {row.status==="accepted"&&<button className="btn btn-primary" disabled={busy} onClick={()=>act("contact")}>{contact?"Hide Contact Info":"View Contact Info"}</button>}
      {student&&(confirm?<><button className="btn" disabled={busy} onClick={()=>act("closed")}>Yes, Close</button>
        <button className="link" onClick={()=>setConfirm(false)}>Cancel</button></>:
        <button className="btn" onClick={()=>setConfirm(true)}>Close Request</button>)}
    </div>}
    {contact&&row.status==="accepted"&&<div className="actions">
      {contact.phone&&<a className="link" href={"tel:"+contact.phone}>{contact.phone}</a>}
      {/^https:\/\//i.test(contact.scheduling_link)&&<a className="link" target="_blank" rel="noreferrer" href={contact.scheduling_link}>Tutor’s scheduling link <ArrowUpRight/></a>}
      {!contact.phone&&!/^https:\/\//i.test(contact.scheduling_link)&&"No contact details shared yet."}
    </div>}
    {error&&<p role="alert">{error}</p>}
  </article>;
}

export default function Requests({role="student",compact=false}){
  const [items,setItems]=useState([]);
  const [status,setStatus]=useState("loading");
  const [filter,setFilter]=useState("All");
  const [notice,setNotice]=useState("");
  const [attempt,reload]=useState(0);
  useEffect(()=>{
    let live=true;
    setStatus("loading");
    api.get("/help-requests?as_role="+role).then(({data})=>{
      if(live){setItems(data);setStatus("ready");}
    }).catch(()=>{if(live)setStatus("error");});
    return ()=>{live=false;};
  },[role,attempt]);
  function update(id,status){
    setItems(rows=>rows.map(r=>r.id===id?{...r,status}:r));
    setNotice("Request "+status+" successfully!");
  }
  const rows=items.filter(r=>filter==="All"||r.status===filter.toLowerCase());
  const list=compact?rows.slice(0,3):rows;
  return <section className={compact?"recent":"page-shell"}>
    {compact?<h2>Recent requests</h2>:<><h1>My <em>requests.</em></h1>
      <p>{role==="student"?"Track your requests and see contact details after acceptance.":"Respond to students and connect after acceptance."}</p></>}
    <div className="tabs">
      {!compact&&["All","Pending","Accepted","Declined","Closed"].map(f=>
        <button key={f} aria-pressed={f===filter} onClick={()=>setFilter(f)}>{f}</button>)}
      <button className="icon" aria-label="Refresh requests" onClick={()=>{reload(n=>n+1);setNotice("");}}><RotateCw/></button>
    </div>
    <div role="status">{status==="loading"?"Loading requests…":status==="error"?"Couldn’t load requests. Try refreshing.":notice}</div>
    {status==="ready"&&(list.length?list.map(row=><RequestCard key={row.id} row={row} role={role} update={update}/>):
      <div className="empty panel"><h3>No {filter==="All"?"":filter.toLowerCase()} requests yet.</h3>
        {role==="student"?<Link className="link" to="/browse">Find a tutor</Link>:<Link className="link" to="/tutor/profile">Review your course listing</Link>}</div>)}
  </section>;
}
