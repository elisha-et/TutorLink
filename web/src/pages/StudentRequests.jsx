import SessionCard from "../components/SessionCard";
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
    {row.status==="accepted"&&<p>Get in touch to agree on a time.</p>}
    {student&&row.status==="pending"&&<p>Waiting for your tutor to respond.</p>}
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
  const [now,tick]=useState(Date.now);
  useEffect(()=>{
    const timer=setInterval(()=>tick(Date.now()),30000);
    return ()=>clearInterval(timer);
  },[]);
  function changed(data,op){
    setItems(list=>list.map(r=>r.id===data.id?{...r,...data}:r));
    tick(Date.now());
    setNotice(({propose:"New time proposed.",reject:"New time declined.",withdraw:"Proposal withdrawn.",
      approve:"New time confirmed.",accept:"Session confirmed.",cancel:"Cancelled.",decline:"Request declined."})[op]);
  }
  const rows=items.filter(r=>filter==="All"||r.status===filter.toLowerCase());
  const tutor=role==="tutor";
  const groups=[["reply","New time to review"],["upcoming","Upcoming sessions"],["awaiting","Requests awaiting approval"],...(tutor?
    [["pending","Needs a response"],["accepted","Accepted"],["declined","Declined"],["closed","Closed"]]:
    [["accepted","Ready to connect"],["pending","Pending"],["declined","Declined"],["closed","Closed"]]),["history","Past sessions and expired requests"]];
  function category(row){
    if(!row.booking||!["accepted","pending"].includes(row.status))return row.status;
    const b=row.booking;
    if(Date.parse(b.start)+(row.status==="accepted"?b.minutes*60000:0)<=now)return "history";
    if(b.proposal&&b.proposal.by!==role&&Date.parse(b.start)>now)return "reply";
    return row.status==="accepted"?"upcoming":"awaiting";
  }
  function renderCard(row){
    if(row.booking)return <SessionCard key={row.id+":"+row.booking.revision} row={row} role={role} changed={changed}/>;
    return <RequestCard key={row.id} row={row} role={role} update={update}/>;
  }
  return <section className={compact?"recent":"page-shell"}>
    {compact?<div className="row-title"><h2>{tutor?"Student requests":"My requests"}</h2>
      <Link className="link" to={"/"+role+"/requests"}>All requests</Link>
      <button className="icon" aria-label="Refresh requests" onClick={()=>{reload(n=>n+1);setNotice("");}}><RotateCw/></button></div>:<><h1>My <em>requests.</em></h1>
      <p>{role==="student"?"Track your requests and see contact details after acceptance.":"Respond to students and connect after acceptance."}</p></>}
    {!compact&&<div className="tabs">
      {!compact&&["All","Pending","Accepted","Declined","Closed"].map(f=>
        <button key={f} aria-pressed={f===filter} onClick={()=>setFilter(f)}>{f}</button>)}
      <button className="icon" aria-label="Refresh requests" onClick={()=>{reload(n=>n+1);setNotice("");}}><RotateCw/></button>
    </div>}
    <div role="status">{status==="loading"?"Loading requests…":status==="error"?"Couldn’t load requests. Try refreshing.":notice}</div>
    {status==="ready"&&!rows.length&&<div className="empty panel">
      <h3>{filter==="All"?"No requests yet":"No "+filter.toLowerCase()+" requests"}</h3>
      {filter==="All"&&(tutor?<p>When students request your help, you can respond here.</p>:
        <><p>Choose your course and send a tutor your first request.</p>
          <Link className="link" to="/browse">Find a Tutor</Link></>)}
    </div>}
    {status==="ready"&&groups.map(([value,label])=>{
      const group=rows.filter(row=>category(row)===value);
      if(["reply","upcoming","awaiting"].includes(value))group.sort((a,b)=>Date.parse(a.booking.start)-Date.parse(b.booking.start));
      if(!group.length)return null;
      const limit=compact?(["closed","declined","history"].includes(value)?1:3):Infinity;
      return <section key={value} className="request-group">
        <h3>{label} <small>({group.length})</small></h3>
        {group.slice(0,limit).map(renderCard)}
        {group.length>limit&&<Link className="link" to={"/"+role+"/requests"}>View all requests</Link>}
      </section>;
    })}
  </section>;
}
