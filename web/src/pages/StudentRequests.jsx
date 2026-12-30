import {reviewState} from "../sessionStatus";
import SessionCalendar from "../components/SessionCalendar";
import SessionCard from "../components/SessionCard";
import {useState,useEffect,useRef} from "react";
import {Link,useLocation} from "react-router-dom";
import {ArrowUpRight,RotateCw} from "lucide-react";
import {api,getContactInfo} from "../api";
import {PeerAvatar} from "../components/Photo";

function RequestCard({row,role,update}) {
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [confirm,setConfirm]=useState(false);
  const [contact,setContact]=useState(null);
  const student=role==="student";
  const peer=student?"tutor":"student";
  const name=row[peer+"_name"];
  const active=["pending","accepted"].includes(row.status);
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
    <div className="intro"><PeerAvatar role={role} row={row} active={active}/>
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
  const location=useLocation();
  const selected=compact?null:new URLSearchParams(location.search).get("request");
  return <RequestList key={compact?role:location.key} role={role} compact={compact} selected={selected}/>;
}

function RequestList({role,compact,selected}){
  const target=useRef(null);
  const [focusedId,setFocusedId]=useState(null);
  const valid=selected&&/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(selected);
  const [items,setItems]=useState([]);
  const [status,setStatus]=useState("loading");
  const [filter,setFilter]=useState("All");
  const [notice,setNotice]=useState("");
  const [attempt,reload]=useState(0);
  useEffect(()=>{
    let live=true;
    setStatus("loading");
    const read=()=>api.get("/help-requests?as_role="+role+(valid?"&focus_id="+selected:""));
    read().catch(e=>{if(!live||(e.response&&e.response.status<500))throw e;return read();}).then(({data})=>{
      if(live){setItems(data);setStatus("ready");}
    }).catch(()=>{if(live)setStatus("error");});
    return ()=>{live=false;};
  },[role,attempt,selected,valid]);
  useEffect(()=>{
    if(status==="ready"&&target.current){
      target.current.focus({preventScroll:true});
      target.current.scrollIntoView({block:"center"});
    }
  },[status,focusedId]);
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
    if(op==="rate"||op==="report")setFocusedId(data.id);
    if(op==="rate"){
      if(filter==="Review ready")setFilter("Reviewed");
    }
    setItems(list=>list.map(r=>r.id===data.id?{...r,...data}:r));
    tick(Date.now());
    setNotice(({report:data.outcome?.status==="unresolved"?"Attendance closed as unresolved.":"Attendance saved.",rate:"Rating saved.",propose:"New time proposed.",reject:"New time declined.",withdraw:"Proposal withdrawn.",
      approve:"New time confirmed.",accept:"Session confirmed.",cancel:"Cancelled.",decline:"Request declined."})[op]);
  }
  const rows=items.filter(r=>filter==="All"||r.status===filter.toLowerCase()||r.outcome?.status===filter.toLowerCase()||reviewState(r.outcome,role)===filter);
  const tutor=role==="tutor";
  const groups=[["disputed","Needs resolution"],["confirm","Confirm attendance"],["waiting","Awaiting confirmation"],["review","Review ready"],["reviewed","Reviewed"],["reply","New time to review"],["upcoming","Upcoming sessions"],["awaiting","Requests awaiting approval"],...(tutor?
    [["pending","Needs a response"],["accepted","Accepted"],["declined","Declined"],["closed","Closed"]]:
    [["accepted","Ready to connect"],["pending","Pending"],["declined","Declined"],["closed","Closed"]]),["completed","Completed"],["missed","Missed"],["unresolved","Unresolved"],["history","Past sessions and expired requests"]];
  function category(row){
    if(row.outcome){
      const o=row.outcome;
      if(o.status==="disputed"&&o.answer!==null)return "waiting";
      if(o.status==="awaiting")return o.answer===null?"confirm":"waiting";
      const progress=reviewState(o,role);
      return progress==="Reviewed"?"reviewed":progress==="Review ready"?"review":o.status;
    }
    if(!row.booking||!["accepted","pending"].includes(row.status))return row.status;
    const b=row.booking;
    if(Date.parse(b.start)+(row.status==="accepted"?b.minutes*60000:0)<=now)return "history";
    if(b.proposal&&b.proposal.by!==role&&Date.parse(b.start)>now)return "reply";
    return row.status==="accepted"?"upcoming":"awaiting";
  }
  function renderCard(row){
    const card=row.booking?<SessionCard key={row.id+":"+row.booking.revision} row={row} role={role} changed={changed} reload={()=>reload(n=>n+1)}/>:<RequestCard key={row.id} row={row} role={role} update={update}/>;
    return (focusedId??selected)===row.id?<div key={row.id} ref={target} className="request-target" tabIndex={-1} role="group" aria-label="Selected request">{card}</div>:card;
  }
  return <section className={compact?"recent":"page-shell"}>
    {compact?<div className="row-title"><h2>My sessions</h2>
      {tutor&&<Link className="btn" to="/tutor/availability">Edit availability</Link>}
      <button className="icon" aria-label="Refresh requests" onClick={()=>{reload(n=>n+1);setNotice("");}}><RotateCw/></button></div>:<><h1>My <em>requests.</em></h1>
      <p>{role==="student"?"Track your requests and see contact details after acceptance.":"Respond to students and connect after acceptance."}</p></>}
    {!compact&&<div className="tabs">
      {!compact&&["All","Pending","Accepted","Declined","Closed","Unresolved",...(tutor?[]:["Review ready","Reviewed"])].map(f=>
        <button key={f} aria-pressed={f===filter} onClick={()=>setFilter(f)}>{f}</button>)}
      <button className="icon" aria-label="Refresh requests" onClick={()=>{reload(n=>n+1);setNotice("");}}><RotateCw/></button>
    </div>}
    {items.some(r=>r.outcome_unavailable)&&<p role="alert">Attendance is temporarily unavailable. Refresh to try again.</p>}
    <div role="status">{status==="loading"?"Loading requests…":status==="error"?"Couldn’t load requests. Try refreshing.":notice}</div>
    {status==="ready"&&selected&&!items.some(x=>x.id===selected)&&
      <p role="status">That request is no longer available. Your other requests are shown below.</p>}
    {status==="ready"&&compact&&<SessionCalendar items={items} role={role} now={now} renderCard={renderCard}/>}
    {status==="ready"&&!compact&&!rows.length&&<div className="empty panel">
      <h3>{filter==="All"?"No requests yet":filter==="Review ready"?"No sessions ready to review":
        filter==="Reviewed"?"No reviews yet":filter==="Unresolved"?"No unresolved sessions":"No "+filter.toLowerCase()+" requests"}</h3>
      {filter==="All"&&(tutor?<p>When students request your help, you can respond here.</p>:
        <><p>Choose your course and send a tutor your first request.</p>
          <Link className="link" to="/browse">Find a Tutor</Link></>)}
    </div>}
    {status==="ready"&&!compact&&groups.map(([value,label])=>{
      const group=rows.filter(row=>category(row)===value);
      if(["reply","upcoming","awaiting"].includes(value))group.sort((a,b)=>Date.parse(a.booking.start)-Date.parse(b.booking.start));
      if(!group.length)return null;
      return <section key={value} className="request-group">
        <h3>{label} <small>({group.length})</small></h3>
        {group.map(renderCard)}
      </section>;
    })}
  </section>;
}
