import {meetingUrl} from "../meeting";
import {outcomeLabel} from "../sessionStatus";
import SessionOutcome from "./SessionOutcome";
import {useAuth} from "../auth";
import {useState} from "react";
import {api,getContactInfo} from "../api";
import {PeerAvatar} from "./Photo";
import SlotPicker from "./SlotPicker";
import {sessionTime,problem} from "../dates";

export default function SessionCard({row,role,changed,reload}){
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [contact,setContact]=useState(null);
  const [mode,setMode]=useState("");
  const [choice,choose]=useState(null);
  const [retry,refresh]=useState(0);
  const student=role==="student";
  const meeting=meetingUrl(contact?.scheduling_link);
  const peer=student?"tutor":"student";
  const {user}=useAuth();
  const tutorId=student?row.tutor_id:user.id;
  const b=row.booking;
  const pending=row.status==="pending";
  const booked=row.status==="accepted";
  const started=Date.parse(b.start)<=Date.now();
  const ended=!!row.outcome||Date.parse(b.start)+b.minutes*60000<=Date.now();
  const active=(booked&&!ended)||(pending&&!started);
  const proposal=b.proposal;
  const mine=proposal?.by===role;
  const expired=proposal&&Date.parse(proposal.start)<=Date.now();
  // Demo descriptions carry a setup label which becomes stale after a tester acts.
  const description=import.meta.env.VITE_REVIEW_MODE==="true"
    ?row.description?.replace(/^P4 · [^·]+ · /,""):row.description;
  const label=booked?(ended?(outcomeLabel(row.outcome,role)||"Ended"):started?"In session":"Confirmed"):
    pending?(started?"Expired":"Pending"):row.status==="closed"?"Cancelled":"Declined";
  const url="/sessions/"+row.id;
  async function act(op){
    setError("");setBusy(true);
    try{
      if(op==="calendar"){
        const {data}=await api.get(url+"/calendar",{responseType:"blob"});
        const a=document.createElement("a");
        a.download="tutorlink.ics";a.href=URL.createObjectURL(data);a.click();
        setTimeout(()=>URL.revokeObjectURL(a.href),1500);
      }else if(op==="contact"){
        setContact(contact?null:await getContactInfo(row.id,peer));
      }else{
        const {data}=await api.post(url,{op,revision:b.revision,...(op==="propose"?choice:{})});
        changed(data,op);
      }
    }catch(e){
      setError(op==="calendar"?"Couldn’t download this session. Refresh and try again.":problem(e));
      if(op==="propose"){choose(null);refresh(n=>n+1);}
    }finally{setBusy(false);}
  }
  function button(op,text,primary=false){
    return <button className={primary?"btn btn-primary":"btn"} disabled={busy} onClick={()=>act(op)}>{text}</button>;
  }
  const name=row[peer+"_name"];
  return <article className="request form-card timed">
    <div className="intro">
      <PeerAvatar role={role} row={row} active={active}/>
      <div><small>{student?"Tutor":"Student"} · {name}</small><h3>{row.subject}</h3></div>
      <span className={"status "+(row.outcome?.status||row.status)}>{label}</span>
    </div>
    <strong className="session-date">{sessionTime(b)}</strong>
    {description&&<p>{description}</p>}
    {booked&&ended?<SessionOutcome row={row} role={role} changed={changed} reload={reload}/>:!active&&<p>{label==="Expired"?"The requested time passed without confirmation.":b.cancelled_by?"Cancelled by the "+b.cancelled_by+".":label+"."}</p>}
    {active&&!started&&<>
      {proposal?<div className="proposal">
        <strong>{mine?"You proposed":"New time proposed by the "+peer}</strong>
        <p>{sessionTime(proposal)}</p>
        <small>{expired?"This proposal has expired. ":mine?"Waiting for the "+peer+" to approve. ":"Approving confirms this time. "}
          {booked?"Your original booking stands until approval.":"No time is reserved yet."}</small>
        <div className="actions">{mine?button("withdraw","Withdraw proposal"):<>
          {!expired&&button("approve","Approve new time",true)}{button("reject","Decline new time")}
        </>}</div>
      </div>:pending?<p>{student?"Waiting for your tutor. This slot isn’t reserved yet.":"Accept to confirm this session or suggest another time."}</p>:<p>Confirmed. Use the contact details to arrange where to meet.</p>}
      {mode==="propose"?<>
        <SlotPicker key={retry} tutor={tutorId} choice={choice} choose={choose} duration={b.minutes}/>
        <p>{booked?"The confirmed time stays in place until approval.":"The other person must approve to confirm."}</p>
        <div className="actions">
          <button className="btn btn-primary" disabled={!choice||busy} onClick={()=>act("propose")}>Send proposal</button>
          <button className="link" disabled={busy} onClick={()=>{setMode("");choose(null);}}>Never mind</button>
        </div>
      </>:mode==="cancel"?<div className="actions">
        {button("cancel","Yes, cancel") }
        <button className="link" disabled={busy} onClick={()=>setMode("")}>Keep original</button>
      </div>:<div className="actions">
        {!student&&pending&&!proposal&&button("accept","Accept and confirm",true)}
        {!proposal&&<button className="btn" disabled={busy} onClick={()=>setMode("propose")}>Propose new time</button>}
        {!student&&pending?button("decline","Decline request"):
          <button className="link" disabled={busy} onClick={()=>setMode("cancel")}>{pending?"Cancel request":"Cancel session"}</button>}
      </div>}
    </>}
    {booked&&!ended&&<>
      <div className="actions">{button("calendar","Download .ics")}{button("contact",contact?"Hide contact":"View contact")}</div>
      <small>Calendar downloads don’t update automatically.</small>
      {contact&&<p>{contact.phone?<a className="link" href={"tel:"+contact.phone}>{contact.phone}</a>:"No phone number shared."}
        {meeting&&<> · <a className="link" href={meeting} target="_blank" rel="noreferrer">Meeting link</a></>}</p>}
    </>}
    {busy&&<p role="status">Working…</p>}
    {error&&<p role="alert">{error}</p>}
  </article>;
}
