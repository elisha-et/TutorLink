import {useEffect, useRef, useState} from "react";
import {api} from "../api";
import {FileCheck2, Download} from "lucide-react";

const path="/me/course-evidence";
const labels={periods:"Academic periods",mixed:"Mixed grades",replacement:"Updated grades",mismatch:"Different owner",unreadable:"Unreadable",uncertain:"Unmatched courses"};
const preview=import.meta.env.VITE_REVIEW_MODE==="true";
const sampleFile=async kind=>(await api.get(path+"/sample/"+kind,{responseType:"blob"})).data;
const digest=async blob=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",await blob.arrayBuffer()))).join(",");

export default function CourseEvidence({courses}){
  const [state,setState]=useState(null);
  const [selection,select]=useState([]);
  const [busy,setBusy]=useState(false);
  const [error,fail]=useState("");
  const [note,say]=useState("");
  const [consent,allow]=useState(false);
  const [ai,assist]=useState(false);
  const [attempt,retry]=useState(0);
  const file=useRef(null);
  const [testMessage,setTestMessage]=useState(false);
  useEffect(()=>{
    let live=true;
    api.get(path,{timeout:45000}).then(({data})=>{
      if(live){setState(data); select(data.published||[]);}
    }).catch(()=>{if(live)fail("Couldn’t load your course checks.");});
    return ()=>{live=false;};
  },[attempt]);

  async function testLuna(){
    setTestMessage(true);
    setBusy(true);fail("");say("");
    try{
      const {data}=await api.post(path+"/luna-test",null,
        {headers:{"X-Synthetic-Test":"luna-v1"},timeout:35000});
      if(!data.validated)throw Error();
      say(data.model+" passed the B and B− check. "+data.input_tokens+" input + "+
        data.output_tokens+" output = "+data.total_tokens+" tokens. No badges changed.");
    }catch(e){fail(e.response?.data?.detail || "No confirmed result. Check staging before retrying.");}
    finally{setBusy(false);}
  }

  async function download(kind){
    setTestMessage(true);
    fail(""); setBusy(true);
    try{
      const url=URL.createObjectURL(await sampleFile(kind));
      const a=document.createElement("a");
      a.href=url; a.download="synthetic-"+kind+".pdf"; a.click();
      setTimeout(()=>URL.revokeObjectURL(url),30000);
    }catch{fail("Couldn’t get that sample. Please try again.");}
    finally{setBusy(false);}
  }

  async function submit(event){
    setTestMessage(false);
    event.preventDefault();
    const pdf=file.current.files[0];
    fail("");say("");
    if(!pdf || pdf.type!=="application/pdf" || !pdf.size || pdf.size>3145728){
      fail("Choose a PDF up to 3 MB.");return;
    }
    setBusy(true);
    try{
      if(preview){
        const kind=state.samples.find(k=>pdf.name.startsWith("synthetic-"+k));
        if(!kind || await digest(pdf)!==await digest(await sampleFile(kind))){
          fail("Only the original sample files below can be checked here. No file was sent.");return;
        }
      }
      const {data}=await api.post(path,pdf,{headers:{"Content-Type":"application/pdf",
        "X-Transcript-Consent":ai?"luna":"local"},timeout:45000});
      setState({...state,...data});select(data.published);
      say("Checked. Eligible in this file: "+(data.passed.join(", ")||"none")+". "+
        (data.ineligible.length?"Below B: "+data.ineligible.join(", ")+". ":"")+
        (data.skipped?data.skipped+" incomplete, repeated or unclear course(s) skipped. ":"")+
        "Your PDF was discarded.");
    }catch(e){fail(e.response?.data?.detail || "Check interrupted. Refresh to confirm your current badges.");}
    finally{setBusy(false);allow(false);assist(false);if(file.current)file.current.value="";}
  }

  async function publish(){
    setTestMessage(false);
    setBusy(true);fail("");say("");
    try{
      const {data}=await api.put(path,{revision:state.revision,courses:selection});
      setState({...state,...data});select(data.published);say("Public badges updated.");
    }catch{fail("Couldn’t update badges. Refresh and check your saved courses.");}
    finally{setBusy(false);}
  }
  const feedback=<>
    {busy&&<p role="status">Working…</p>}
    {error&&<p role="alert">{error}</p>}
    {note&&<p role="status">{note}</p>}
  </>;
  if(!state)return <p role="status">{error?<>{error} <button onClick={()=>{fail("");retry(attempt+1);}}>Retry</button></>:"Loading course checks…"}</p>;
  if(!state.enabled || (preview&&!state.samples?.length))return <p>Course checks are paused. You can still offer courses.</p>;
  const dirty=selection.length!==state.published.length || selection.some(c=>!state.published.includes(c));
  return <section className="form-card evidence" aria-labelledby="evidence-title">
    <h2 id="evidence-title"><FileCheck2 aria-hidden="true"/> Course verification</h2>
    <p>Optional. A B or higher in an exact 2025–26 Howard course qualifies. B− doesn’t. You can teach without a badge.</p>
    {preview && <div className="samples">
      <strong>Try a fictional transcript</strong>
      <p>Download a sample, then choose the file below. Never use real records here.</p>
      {state.samples.map(k=><button type="button" disabled={busy} key={k} onClick={()=>download(k)}>
        <Download size={15} aria-hidden="true"/> {labels[k]}</button>)}
      <details>
        <summary>GPT-6 Luna test · Avery only</summary>
        <p>This sends two fixed fictional course rows to OpenAI for one metered check. Your account, file and results stay here. No badge will change. Three attempts total for this preview.</p>
        <button type="button" disabled={busy} onClick={testLuna}>Send fictional rows to GPT-6 Luna</button>
      </details>
    </div>}
    {testMessage&&feedback}
    <form onSubmit={submit}>
      <label>Text PDF · up to 3 MB, 12 pages
        <input type="file" ref={file} accept="application/pdf" required disabled={busy}
          onChange={()=>{allow(false);assist(false);fail("");say("");}}/>
      </label>
      <details><summary>Which records work?</summary>
        <p>Try Academic periods for a two-page example. We check course codes, titles, final grades and quality points. In-progress and repeated rows don’t qualify. Scans, images and protected files aren’t supported. Outside this demo we need independent proof of ownership. A name and student ID alone aren’t enough.</p>
      </details>
      <p>TutorLink discards the PDF after checking it. We keep eligible course codes, check dates and method privately. A new clear grade below B removes the badge for that course. Missing or unclear courses keep their previous status.</p>
      <label className="check"><input required type="checkbox" disabled={busy} checked={consent} onChange={e=>allow(e.target.checked)}/>
        I agree to have TutorLink check this file and save my eligibility.</label>
      {state.ai&&<label className="check"><input type="checkbox" disabled={busy} checked={ai} onChange={e=>assist(e.target.checked)}/>
        Optional. For rows with credits before grades, send course codes, credits and grades to OpenAI GPT-6 Luna for a second check. No name, email or file is sent. OpenAI may retain abuse logs for up to 30 days, or longer for legal or safety reasons.</label>}
      <button className="btn btn-primary" disabled={!consent||busy||dirty}>Check transcript</button>
    </form>
    {!testMessage&&feedback}
    <h3>Public course badges</h3>
    <p>{state.eligible.length?"Choose which saved courses show a badge. Only the badge is public.":"No eligible courses yet. Your grades stay private."}</p>
    {state.eligible.map(code=>{
      const offered=state.offered.includes(code);
      return <label key={code} className="check"><input type="checkbox" checked={selection.includes(code)}
        disabled={busy||!offered} onChange={e=>select(e.target.checked?[...selection,code]:selection.filter(c=>c!==code))}/>
        <span><strong>{code}</strong> {courses.find(c=>c.code===code)?.title}
        <small>{!offered?"Save this course in your profile first":state.published.includes(code)?"Public":"Private"}</small></span>
      </label>;
    })}
    {dirty&&<p>Save your badge choices before checking another file.</p>}
    {!!state.eligible.length&&<button className="btn btn-primary" disabled={busy||!dirty} onClick={publish}>Save badge choices</button>}
  </section>;
}
