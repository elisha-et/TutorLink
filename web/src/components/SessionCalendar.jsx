import {useRef,useState} from "react";
import {CalendarDays,ChevronLeft,ChevronRight} from "lucide-react";
import {Link} from "react-router-dom";
import {addDay,dateKey,dayName,timeName} from "../dates";

const stamp=row=>Date.parse(row.booking.start);
const keyFor=row=>dateKey(row.booking.start);
const labelFor=d=>dayName(d,{weekday:"long",month:"long",day:"numeric",year:"numeric"});
const startOfMonth=d=>d.slice(0,7)+"-01";
function move(d,months){
  const first=startOfMonth(d);
  const target=months<0?startOfMonth(addDay(first,-1)):startOfMonth(addDay(first,31));
  const last=addDay(startOfMonth(addDay(target,31)),-1);
  return target.slice(0,8)+(d.slice(8)>last.slice(8)?last.slice(8):d.slice(8));
}

export default function SessionCalendar({items,role,now,renderCard}){
  const today=dateKey(now);
  const sessions=items.filter(row=>row.status==="accepted"&&row.booking&&Number.isFinite(stamp(row)))
    .sort((a,b)=>stamp(a)-stamp(b));
  const next=sessions.find(row=>stamp(row)+row.booking.minutes*60000>now);
  const [selected,select]=useState(()=>next?keyFor(next):today);
  const first=startOfMonth(selected);
  const days=Array.from({length:31},(_,i)=>addDay(first,i)).filter(day=>startOfMonth(day)===first);
  const dates=useRef(null);
  const byDate=new Map();
  for(const row of sessions){
    const key=keyFor(row);
    if(!byDate.has(key))byDate.set(key,[]);
    byDate.get(key).push(row);
  }
  const onDay=byDate.get(selected)||[];
  const peer=role==="student"?"tutor_name":"student_name";
  const needs=items.filter(row=>{
    if(!["accepted","pending"].includes(row.status))return false;
    const b=row.booking;
    if(b&&stamp(row)<=now)return false;
    if(b?.proposal)return b.proposal.by!==role;
    return row.status==="pending"&&role==="tutor";
  });
  const after=sessions.filter(({outcome:o})=>o&&(
    (["disputed","awaiting"].includes(o.status)&&o.answer===null)||o.follow_up||o.can_rate
  )).reverse();
  function keyboard(e){
    const delta={ArrowRight:1,ArrowLeft:-1,ArrowDown:7,ArrowUp:-7}[e.key];
    const d=delta?addDay(selected,delta):e.key==="PageUp"?move(selected,-1):e.key==="PageDown"?move(selected,1):
      e.key==="Home"?first:e.key==="End"?days.at(-1):null;
    if(!d)return;
    e.preventDefault();
    select(d);
    requestAnimationFrame(()=>dates.current?.querySelector('[aria-pressed="true"]')?.focus());
  }
  return <>
    <div className="agenda">
      <section className="planner" aria-label="Session calendar">
        <div className="month">
          <button className="icon" aria-label="Previous month" onClick={()=>select(move(selected,-1))}><ChevronLeft/></button>
          <strong aria-live="polite">{dayName(first,{month:"long",year:"numeric"})}</strong>
          <button className="icon" aria-label="Next month" onClick={()=>select(move(selected,1))}><ChevronRight/></button>
        </div>
        <div className="dates" ref={dates} role="group" aria-label="Session dates" onKeyDown={keyboard}>
          {["Su","Mo","Tu","We","Th","Fr","Sa"].map(d=><small aria-hidden="true" key={d}>{d}</small>)}
          {days.map((day,i)=>{
            const count=byDate.get(day)?.length||0;
            return <button key={day} className={count?"marked":""} aria-current={day===today?"date":undefined}
              aria-pressed={selected===day} tabIndex={selected===day?0:-1}
              style={i?undefined:{gridColumnStart:new Date(first+"T12:00Z").getUTCDay()+1}}
              aria-label={labelFor(day)+", "+count+" confirmed session"+(count===1?"":"s")}
              onClick={()=>select(day)}>{i+1}</button>;
          })}
        </div>
        <div className="calendar-key"><small>Confirmed sessions · Eastern time</small>
          <button className="link" onClick={()=>select(today)}>Today</button></div>
      </section>
      <section className="day-plan" aria-label="Selected day">
        <h3 aria-live="polite">{dayName(selected)} <small>({onDay.length})</small></h3>
        {!onDay.length&&<div className="quiet-day"><CalendarDays aria-hidden="true"/>
          <p>No confirmed sessions for this day.</p>
          {next?<button className="link" onClick={()=>select(keyFor(next))}>Go to next session · {dayName(keyFor(next))}</button>:
            !items.length&&role==="student"?<Link className="btn" to="/browse">Find a Tutor</Link>:
              <small>Times appear here once approved.</small>}
        </div>}
        {onDay.map(row=><details id={"session-"+row.id} className="plan-entry" key={row.id+":"+row.booking.revision}>
          <summary><time dateTime={row.booking.start}>{timeName(row.booking.start)} · {row.booking.minutes} min</time>
            <strong>{row.course_code||row.subject}</strong>
            <span>{role==="student"?"Tutor":"Student"} · {row[peer]}</span>
            {row.outcome&&<small>{{completed:"Completed",missed:"Missed",awaiting:"Awaiting confirmation",disputed:"Needs resolution"}[row.outcome.status]}</small>}
            {row.booking.proposal&&stamp(row)>now&&<small>New time proposed · Original time confirmed</small>}
          </summary>
          {renderCard(row)}
        </details>)}
      </section>
    </div>
    <section className="attention">
      <div className="row-title"><h2>Requests needing attention</h2>
        <Link className="link" to={"/"+role+"/requests"}>My requests</Link></div>
      {!needs.length&&<p>You're all caught up. Check My requests for updates and history.</p>}
      {needs.slice(0,3).map(row=><details className="plan-entry" key={row.id+":"+row.booking?.revision}>
        <summary><strong>{row.subject}</strong> <span>{row[peer]} · {row.booking?.proposal?"Review proposed time":"Respond to request"}</span></summary>
        {row.status==="accepted"?<button className="link" onClick={()=>{
          select(keyFor(row));
          requestAnimationFrame(()=>{const entry=document.getElementById("session-"+row.id);
            if(entry){entry.open=true;entry.querySelector("summary").focus();}});
        }}>Review in calendar</button>:renderCard(row)}
      </details>)}
      {needs.length>3&&<Link className="link" to={"/"+role+"/requests"}>View all {needs.length} requests needing attention</Link>}
    </section>
    {!!after.length&&<section className="attention">
      <div className="row-title"><h2>After your sessions</h2>
        <Link className="link" to={"/"+role+"/requests"}>View all</Link></div>
      {after.slice(0,4).map(row=><Link className="after-session" key={row.id}
        to={"/"+role+"/requests?request="+row.id}>
        <span><strong>{row.course_code||row.subject}</strong> · {row[peer]} · {dayName(keyFor(row))}</span>
        <span className="link">{row.outcome.answer===null?
          row.outcome.status==="disputed"?"Reconfirm attendance":"Confirm attendance":
          row.outcome.can_rate?"Rate your tutor · Optional":"Follow up"} →</span>
      </Link>)}
    </section>}
  </>;
}
