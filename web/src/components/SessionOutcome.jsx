import {useId,useState} from "react";
import {Star} from "lucide-react";
import {api} from "../api";

export default function SessionOutcome({row,role,changed,reload}){
  const group=useId();
  const [answer,setAnswer]=useState(null);
  const [score,setScore]=useState(0);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const result=row.outcome;
  const peer=role==="student"?"tutor":"student";
  if(!result)return <div className="outcome"><p>Attendance is not available yet.</p>
    <button className="link" onClick={reload}>Refresh session</button></div>;
  const {status,previous,stars,can_rate}=result;
  const conflict=status==="disputed";
  const pending=status==="awaiting"||conflict;
  async function save(op,choice){
    setBusy(true);setError("");
    try{
      const {data}=await api.post("/sessions/"+row.id+"/outcome",{op,round:result.round,choice});
      setAnswer(null);setScore(0);
      changed({id:row.id,outcome:data},op);
      window.dispatchEvent(new Event("inbox-refresh"));
    }catch(e){
      setError(e.response?.status===409?"This session changed. Refresh before responding.":
        "Couldn’t confirm your update. Refresh to check before trying again.");
    }finally{setBusy(false);}
  }
  return <div className="outcome">
    <div role="status">
      {conflict&&result.answer===null&&<><strong>One final check</strong>
        <p>Your answers differed. You each have one chance to confirm or correct your own answer.
          If you disagree again, this session will close as unresolved.</p></>}
      {status==="unresolved"&&<p>You gave different answers twice. Attendance is closed.
        This session stays in your private history and won’t count toward completed sessions or ratings.</p>}
      {status==="completed"&&<strong>You both confirmed this session happened.</strong>}
      {status==="missed"&&<p>You both marked this session as missed. No rating is needed.</p>}
      {pending&&result.answer!==null&&<p>You reported that the session {result.answer?"happened":"was missed"}. Waiting for your {peer}. <button className="link" onClick={reload}>Check for updates</button></p>}
      {stars&&<p>Thanks for reviewing {row.course_code}. You gave {stars} out of 5 stars.</p>}
    </div>
    {pending&&result.answer===null&&<fieldset disabled={busy}>
      <legend>Did this session happen?</legend>
      {conflict&&previous!=null&&<small>Your previous answer was “{previous?"It happened":"It was missed"}”.</small>}
      <div className="choices">
        {[true,false].map(value=><label key={String(value)}>
          <input type="radio" name={group} checked={answer===value} onChange={()=>setAnswer(value)}/>
          {value?"It happened":"It was missed"}
        </label>)}
      </div>
      <button className="btn btn-primary" disabled={answer===null} onClick={()=>save("report",Number(answer))}>
        {conflict?"Reconfirm attendance":"Submit attendance"}</button>
    </fieldset>}
    {role==="student"&&status==="completed"&&can_rate&&<fieldset disabled={busy}>
      <legend>Rate {row.tutor_name} for {row.course_code} · Optional</legend>
      <small>Your one-time rating contributes to public course and tutor averages. Your name won’t be shown.</small>
      <div className="star-picker">
        {[1,2,3,4,5].map(n=><label key={n}>
          <input type="radio" name={group} checked={score===n} aria-label={n+(n===1?" star":" stars")} onChange={()=>setScore(n)}/>
          <Star aria-hidden="true" fill={n<=score?"currentColor":"none"}/>
        </label>)}
      </div>
      <button className="btn btn-primary" disabled={!score} onClick={()=>save("rate",score)}>Submit rating{score?" · "+score+"/5":""}</button>
    </fieldset>}
    {error&&<p role="alert">{error} <button className="link" onClick={reload}>Refresh session</button></p>}
    {busy&&<p role="status">Saving…</p>}
  </div>;
}
