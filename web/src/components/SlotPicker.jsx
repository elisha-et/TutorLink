import {useEffect,useState} from "react";
import {ChevronLeft,ChevronRight} from "lucide-react";
import {api} from "../api";
import {dateKey,dayName,timeName,addDay,sessionTime,clock} from "../dates";

export default function SlotPicker({tutor,choice,choose,initialDay="",duration=30,preferred=""}){
  const today=dateKey();
  const last=addDay(today,60);
  const [minutes,setMinutes]=useState(duration===60?60:30);
  const [day,setDay]=useState(initialDay>=today&&initialDay<=last?initialDay:"");
  const [month,setMonth]=useState("");
  const [times,setTimes]=useState(null);
  const [retry,refresh]=useState(0);
  const [failed,setFailed]=useState(false);
  useEffect(()=>{
    const controller=new AbortController();
    let timer;
    setTimes(null);setFailed(false);
    async function load(again){
      try{
        const {data}=await api.get("/slots/"+tutor,{params:{minutes,days:61},signal:controller.signal});
        if(!controller.signal.aborted)setTimes(data);
      }catch(e){
        if(controller.signal.aborted)return;
        if(again&&(!e.response||e.response.status>=500)){
          timer=setTimeout(()=>load(false),700);
        }else setFailed(true);
      }
    }
    load(true);
    return ()=>{controller.abort();clearTimeout(timer);};
  },[tutor,minutes,retry]);
  const byDay=new Map();
  for(const time of times||[]){
    const key=dateKey(time);
    if(!byDay.has(key))byDay.set(key,[]);
    byDay.get(key).push(time);
  }
  const selectedDay=day||byDay.keys().next().value||today;
  const first=(month||selectedDay).slice(0,7)+"-01";
  const offset=new Date(first+"T12:00Z").getUTCDay();
  const dates=Array.from({length:31},(_,i)=>addDay(first,i)).filter(d=>d.slice(0,7)===first.slice(0,7));
  const list=byDay.get(selectedDay)||[];
  const canJump=byDay.size&&(!list.length||first.slice(0,7)!==selectedDay.slice(0,7));
  return <section className="picker" aria-label="Choose a time">
    <div className="row-title"><strong>Session length</strong>
      <div className="durations">{[30,60].map(m=><button type="button" aria-pressed={m===minutes} key={m}
        onClick={()=>{choose(null);setMinutes(m);}}>{m} min</button>)}</div></div>
    <p>Eastern time · New York</p>
    {failed?<p role="alert">Couldn’t load times. <button type="button" className="link" onClick={()=>refresh(n=>n+1)}>Retry</button></p>:
    !times?<p role="status">Finding open times…</p>:
    !times.length?<p role="status">No {minutes}-minute openings in the next 60 days. Try another length or tutor.</p>:
    <>
      <div className="month">
        <button className="icon" type="button" aria-label="Previous month" disabled={first<=today} onClick={()=>setMonth(addDay(first,-1))}><ChevronLeft/></button>
        <strong aria-live="polite">{dayName(first,{month:"long",year:"numeric"})}</strong>
        <button className="icon" type="button" aria-label="Next month" disabled={addDay(first,dates.length)>last} onClick={()=>setMonth(addDay(first,dates.length))}><ChevronRight/></button>
      </div>
      <div className="dates">
        {["Su","Mo","Tu","We","Th","Fr","Sa"].map(d=><small key={d}>{d}</small>)}
        {dates.map((d,i)=><button type="button" key={d} style={i?undefined:{gridColumnStart:offset+1}}
          aria-label={dayName(d)} disabled={!byDay.has(d)} aria-pressed={selectedDay===d&&byDay.has(d)}
          onClick={()=>{setDay(d);choose(null);}}>{i+1}</button>)}
      </div>
      {!!canJump&&<button type="button" className="link" onClick={()=>{setDay("");setMonth("");choose(null);}}>First available date</button>}
      <strong aria-live="polite">{dayName(selectedDay)}</strong>
      {!list.length&&<p>No times available on this date.</p>}
      <div className="slot-times">
        {list.map(start=><button type="button" key={start} aria-pressed={choice?.start===start}
          className={preferred!==""&&clock(+preferred)===timeName(start)?"suggested":""}
          onClick={()=>choose({start,minutes})}>{timeName(start)}</button>)}
      </div>
      {choice&&<strong className="chosen" role="status">{sessionTime(choice)}</strong>}
    </>}
  </section>;
}
