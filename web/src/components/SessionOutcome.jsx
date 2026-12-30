import {useId,useState} from "react";
import {Star} from "lucide-react";
import {api} from "../api";

export default function SessionOutcome({row,role,changed,reload}){
  const group=useId();
  const [answer,setAnswer]=useState(null);
  const [pendingFlag,setFlag]=useState(null);
  const [score,setScore]=useState(0);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const result=row.outcome;
  const peer=role==="student"?"tutor":"student";
  if(!result)return <div className="outcome"><p>Attendance is not available yet.</p>
    <button className="link" onClick={reload}>Refresh session</button></div>;
  const {status,previous,follow_up,stars,can_rate}=result;
  const conflict=status==="disputed";
  const pending=status==="awaiting"||conflict;
  async function save(op,choice){
    setBusy(true);setError("");
    if(op==="follow_up")setFlag(Boolean(choice));
    try{
      const {data}=await api.post("/sessions/"+row.id+"/outcome",{op,round:result.round,choice});
      setAnswer(null);setScore(0);
      changed({id:row.id,outcome:data},op);
      window.dispatchEvent(new Event("inbox-refresh"));
    }catch(e){
      setError(e.response?.status===409?"This session changed. Refresh before responding.":
        "Couldn’t confirm your update. Refresh to check before trying again.");
    }finally{setBusy(false);setFlag(null);}
  }
  return <div className="outcome">
    <div role="status">
      {conflict&&<><strong>Needs resolution</strong>
        <p>Your answers differed. Both of you can confirm or correct your answers privately.
          This session won’t count toward ratings or completed sessions unless you both confirm it happened.</p></>}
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
    {role==="student"&&can_rate&&<fieldset disabled={busy}>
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
    <label className="follow-up"><input type="checkbox" checked={pendingFlag??follow_up} disabled={busy}
      onChange={e=>save("follow_up",Number(e.target.checked))}/>I need a follow-up</label>
    <small>Private reminder for you. This doesn’t book another session.</small>
    {busy&&<p role="status">Saving…</p>}
  </div>;
}
