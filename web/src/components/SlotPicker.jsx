import {useEffect,useMemo,useRef,useState} from "react";
import {ChevronLeft,ChevronRight} from "lucide-react";
import {api} from "../api";
import {dateKey,dayName,timeName,addDay,sessionTime,clock} from "../dates";

export default function SlotPicker({tutor,choice,choose,initialDay="",duration=30,preferred="",profile=false,initialSlot=null}){
  const today=dateKey();
  const last=addDay(today,60);
  const [minutes,setMinutes]=useState(duration===60?60:30);
  const [day,setDay]=useState(/^\d{4}-\d{2}-\d{2}$/.test(initialDay)&&Number.isFinite(Date.parse(initialDay))&&initialDay>=today&&initialDay<=last?initialDay:"");
  const [month,setMonth]=useState("");
  const [stale,setStale]=useState(false);
  const restore=useRef(initialSlot);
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
        if(controller.signal.aborted)return;
        const upcoming=data.filter(t=>Date.parse(t)>Date.now());
        setTimes(upcoming);
        if(restore.current){
          const match=upcoming.find(t=>Date.parse(t)===Number(restore.current));
          restore.current=null;
          if(match){
            choose({start:match,minutes});
            setDay(dateKey(match));
          }else setStale(true);
        }
      }catch(e){
        if(controller.signal.aborted)return;
        if(again&&(!e.response||e.response.status>=500)){
          timer=setTimeout(()=>load(false),700);
        }else setFailed(true);
      }
    }
    load(true);
    return ()=>{controller.abort();clearTimeout(timer);};
  },[tutor,minutes,retry,choose]);
  useEffect(()=>{
    if(!choice)return;
    const check=()=>{
      if(Date.parse(choice.start)<=Date.now()){
        choose(null);setStale(true);refresh(n=>n+1);
      }
    };
    const timer=setInterval(check,15000);
    return ()=>clearInterval(timer);
  },[choice,choose]);
  const byDay=useMemo(()=>{
    const grouped=new Map();
    for(const time of times||[]){
      const key=dateKey(time);
      if(!grouped.has(key))grouped.set(key,[]);
      grouped.get(key).push(time);
    }
    return grouped;
  },[times]);
  function selectDay(value){
    setDay(value);setMonth("");setStale(false);choose(null);
  }
  function changeMonth(key){
    const next=key.slice(0,7);
    selectDay(profile?"":[...byDay.keys()].find(d=>d.startsWith(next))||next+"-01");
    setMonth(next);
  }
  const earliest=byDay.keys().next().value;
  const selectedDay=day||(profile?"":earliest||today);
  const first=(month||(selectedDay||earliest||today).slice(0,7))+"-01";
  const offset=new Date(first+"T12:00Z").getUTCDay();
  const dates=Array.from({length:31},(_,i)=>addDay(first,i)).filter(d=>d.slice(0,7)===first.slice(0,7));
  const list=byDay.get(selectedDay)||[];
  const hasDays=dates.some(d=>byDay.has(d));
  const canJump=earliest&&(!hasDays||(selectedDay&&!list.length));
  return <section className={profile?"picker profile-picker":"picker"} aria-label="Choose a time">
    <div className="row-title"><strong>Session length</strong>
      <div className="durations">{[30,60].map(m=><button type="button" aria-pressed={m===minutes} key={m}
        onClick={()=>{if(m!==minutes){restore.current=null;choose(null);setStale(false);setMinutes(m);}}}>{m} min</button>)}</div></div>
    <p>Eastern time · New York</p>
    {stale&&<p role="alert">Your previous time is no longer open. Choose another time.</p>}
    {failed?<p role="alert">Couldn’t load times. <button type="button" className="link" onClick={()=>refresh(n=>n+1)}>Retry</button></p>:
    !times?<p role="status">Finding open times…</p>:
    !times.length?<p role="status">No {minutes}-minute openings in the next 60 days. Try another length or tutor.</p>:
    <>
      <div className="calendar-grid">
      <div className="calendar-days">
      <div className="month">
        <button className="icon" type="button" aria-label="Previous month" disabled={first<=today} onClick={()=>changeMonth(addDay(first,-1))}><ChevronLeft/></button>
        <strong aria-live="polite">{dayName(first,{month:"long",year:"numeric"})}</strong>
        <button className="icon" type="button" aria-label="Next month" disabled={addDay(first,dates.length)>last} onClick={()=>changeMonth(addDay(first,dates.length))}><ChevronRight/></button>
      </div>
      <div className="dates">
        {["Su","Mo","Tu","We","Th","Fr","Sa"].map(d=><small key={d}>{d}</small>)}
        {dates.map((d,i)=><button type="button" key={d} style={i?undefined:{gridColumnStart:offset+1}}
          aria-label={dayName(d)} disabled={!byDay.has(d)} aria-pressed={selectedDay===d&&byDay.has(d)}
          onClick={()=>selectDay(d)}>{i+1}</button>)}
      </div>
      {!!canJump&&<button type="button" className="link" onClick={()=>selectDay(earliest)}>First available date</button>}
      </div>
      <div className="calendar-times">
      <strong aria-live="polite">{selectedDay?dayName(selectedDay):"Start times"}</strong>
      {!list.length&&<p>{!hasDays?"No open days this month.":selectedDay?"No times available on this date.":"Select a highlighted date to see times."}</p>}
      <div className="slot-times">
        {list.map(start=><button type="button" key={start} aria-pressed={choice?.start===start}
          className={preferred!==""&&clock(+preferred)===timeName(start)?"suggested":""}
          onClick={()=>{setStale(false);choose({start,minutes});}}>{timeName(start)}</button>)}
      </div>
      </div></div>
      {choice&&<strong className="chosen" role="status">{sessionTime(choice)}</strong>}
    </>}
  </section>;
}
