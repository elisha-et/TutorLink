import {useState,useEffect} from "react";
import {Link} from "react-router-dom";
import {Plus,X} from "lucide-react";
import {api} from "../api";
import {dateKey,addDay,clock,steps,problem,dayName} from "../dates";

const weekdays=["Monday","Tuesday","Wednesday","Thursday","Friday","Saturday","Sunday"];
function Ranges({name,ranges,onChange}){
  const change=(i,p,v)=>onChange(ranges.map((pair,j)=>i===j?pair.map((m,k)=>k===p?v:m):pair));
  const free=steps.find(t=>!ranges.some(([a,b])=>a<=t&&t<b)&&t>=540)??steps.find(t=>!ranges.some(([a,b])=>a<=t&&t<b));
  return <div className="range-row">
    <strong>{name}</strong>
    <div>
      {!ranges.length&&<span>Unavailable</span>}
      {ranges.map(([a,b],i)=><div className="range-pair" key={i}>
        <select aria-label={name+" start "+(i+1)} value={a} onChange={e=>change(i,0,+e.target.value)}>
          {steps.map(m=><option key={m} value={m}>{clock(m)}</option>)}
        </select> to
        <select aria-label={name+" end "+(i+1)} value={b} onChange={e=>change(i,1,+e.target.value)}>
          {steps.map(m=><option key={m} value={m+30}>{clock(m+30)}</option>)}
        </select>
        <button type="button" className="icon" aria-label={"Remove "+name+" range "+(i+1)} onClick={()=>onChange(ranges.filter((_,j)=>i!==j))}><X/></button>
      </div>)}
    </div>
    <button type="button" disabled={free===undefined} className="link" aria-label={"Add "+name+" hours"}
      onClick={()=>onChange([...ranges,[free,Math.min(free+60,1440,...ranges.map(x=>x[0]).filter(x=>x>free))]])}>
      <Plus/> Add
    </button>
  </div>;
}

export default function Availability(){
  const [hours,setHours]=useState();
  const [day,setDay]=useState("");
  const [error,setError]=useState("");
  const [saved,setSaved]=useState(false);
  const [busy,setBusy]=useState(false);
  const [attempt,retry]=useState(0);
  const today=dateKey();
  useEffect(()=>{
    let live=true;
    api.get("/availability").then(({data})=>{if(live)setHours(data);})
      .catch(()=>{if(live)setError("We couldn’t load your hours.");});
    return ()=>{live=false;};
  },[attempt]);
  function edit(fields){
    setSaved(false);setError("");setHours({...hours,...fields});
  }
  function hidden(d){
    if(d<hours.starts_on||(hours.ends_on&&d>hours.ends_on))return "Outside your schedule dates";
    if(hours.breaks.some(([a,b])=>a<=d&&d<=b))return "Covered by a break";
    return "";
  }
  function changeBreak(i,k,value){
    edit({breaks:hours.breaks.map((pair,j)=>i===j?pair.map((v,n)=>n===k?value:v):pair)});
  }
  async function save(e){
    e.preventDefault();
    setSaved(false);setError("");
    let through="";
    for(const [a,b] of [...hours.breaks].sort()){
      if(a<=through){
        setError("Two breaks overlap. Combine them or adjust their dates.");
        return;
      }
      through=b;
    }
    for(const [key,ranges] of [...hours.week.entries(),...Object.entries(hours.dates)]){
      let previous=0;
      for(const [a,b] of [...ranges].sort((x,y)=>x[0]-y[0])){
        if(a>=b||a<previous){
          setError("Check "+(weekdays[key]||key)+". Times must run forward without overlapping.");
          return;
        }
        previous=b;
      }
    }
    setBusy(true);
    try{
      const {data}=await api.put("/availability",hours);
      setHours(data);setSaved(true);
    }catch(e){setError(problem(e));}
    finally{setBusy(false);}
  }
  return <section className="page-shell schedule">
    <Link className="link" to="/">Back to dashboard</Link>
    <h1>My <em>availability.</em></h1>
    <p>Set your hours in Eastern time (New York). Students can request 30 or 60 minutes up to 60 days ahead. You confirm each session.</p>
    {!hours?(error?<p role="alert">{error} <button className="link" onClick={()=>{setError("");retry(n=>n+1);}}>Retry</button></p>:<p role="status">Loading hours…</p>):
    <form onSubmit={save}><fieldset disabled={busy}>
      <section className="panel">
        <h2>Schedule dates</h2>
        <p>Choose when your hours apply. Both dates are included. Leave the end blank to repeat indefinitely.</p>
        <div className="date-pair">
          <label>Start date<input type="date" required className="input" value={hours.starts_on}
            onChange={e=>edit({starts_on:e.target.value})}/></label>
          <label>End date (optional)<input type="date" className="input" min={hours.starts_on} value={hours.ends_on||""}
            onChange={e=>edit({ends_on:e.target.value||null})}/></label>
          {hours.ends_on&&<button type="button" className="link" onClick={()=>edit({ends_on:null})}>Clear end</button>}
        </div>
        {hours.ends_on&&hours.ends_on<today&&<p role="status">Your schedule has ended. Extend it to offer new times.</p>}
      </section>
      <section className="panel">
        <h2>Weekly hours</h2>
        <p>Add separate ranges for breaks. Hours repeat every week, including after daylight saving changes.</p>
        {hours.week.map((ranges,i)=><Ranges name={weekdays[i]} ranges={ranges} key={i}
          onChange={v=>edit({week:hours.week.map((r,j)=>j===i?v:r)})}/>)}
      </section>
      <section className="panel">
        <h2>Block out dates</h2>
        <p>Taking time off? Block full days from the first through the last date. Breaks override weekly hours and single-day exceptions.</p>
        {hours.breaks.map(([a,b],i)=><div className="date-pair" key={i}>
          <label>First day off<input type="date" required className="input" value={a}
            onChange={e=>changeBreak(i,0,e.target.value)}/></label>
          <label>Last day off<input type="date" required min={a} className="input" value={b}
            onChange={e=>changeBreak(i,1,e.target.value)}/></label>
          <button type="button" className="link" aria-label={"Remove break "+(i+1)}
            onClick={()=>edit({breaks:hours.breaks.filter((_,j)=>j!==i)})}>Remove</button>
        </div>)}
        <button type="button" className="btn" disabled={hours.breaks.length>=60}
          onClick={()=>edit({breaks:[...hours.breaks,["",""]]})}><Plus/> Add break</button>
      </section>
      <section className="panel">
        <h2>Single-day exceptions</h2>
        <p>Replace one day’s usual hours. Leave it empty for a day off. Exceptions apply only within your schedule dates and outside breaks.</p>
        <div className="actions">
          <input className="input" type="date" aria-label="Exception date" min={today} max={addDay(today,365)}
            value={day} onChange={e=>setDay(e.target.value)}/>
          <button type="button" className="btn" disabled={!day||day<today||day>addDay(today,365)||!!hours.dates[day]||Object.keys(hours.dates).length>=90}
            onClick={()=>{edit({dates:{...hours.dates,[day]:[]}});setDay("");}}>Add exception</button>
        </div>
        {Object.keys(hours.dates).sort().map(d=><div key={d}>
          {hidden(d)&&<p className="paused-day">{hidden(d)}. These hours will stay hidden.</p>}
          <Ranges name={dayName(d,{month:"short",day:"numeric",year:"numeric"})} ranges={hours.dates[d]} onChange={v=>edit({dates:{...hours.dates,[d]:v}})}/>
          <button type="button" className="link" onClick={()=>{const dates={...hours.dates};delete dates[d];edit({dates});}}>Remove exception</button>
        </div>)}
      </section>
      <p>Confirmed sessions stay booked. Pending requests must still fit your hours when approved.</p>
      {error&&<p role="alert">{error}</p>}
      {saved&&<p role="status">Availability saved.</p>}
      <button className="btn btn-primary">{busy?"Saving…":"Save availability"}</button>
    </fieldset></form>}
  </section>;
}
