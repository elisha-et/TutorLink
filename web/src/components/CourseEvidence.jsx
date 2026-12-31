import {useEffect, useRef, useState} from "react";
import {api} from "../api";
import {FileCheck2, Download} from "lucide-react";

const path="/me/course-evidence";
const labels={luna:"Luna · B and B−",periods:"Academic periods",decorated:"Formatted academic periods",mixed:"Mixed grades",replacement:"Updated grades",mismatch:"Different owner",unreadable:"Unreadable",uncertain:"Unmatched courses"};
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
  const [lunaSample,setLunaSample]=useState(false);
  useEffect(()=>{
    let live=true;
    api.get(path,{timeout:45000}).then(({data})=>{
      if(live){setState(data); select(data.published||[]);}
    }).catch(()=>{if(live)fail("Couldn’t load your course checks.");});
    return ()=>{live=false;};
  },[attempt]);

  async function download(kind){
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
          fail("Only the original sample files can be checked here. No file was sent.");return;
        }
      }
      const {data}=await api.post(path,pdf,{headers:{"Content-Type":"application/pdf",
        "X-Transcript-Consent":ai?"luna":"local"},timeout:45000});
      setState({...state,diagnostic:null,...data});select(data.published);
      say((data.diagnostic?"GPT-6 Luna agreed. ":"")+"Checked. Eligible in this file: "+(data.passed.join(", ")||"none")+". "+
        (data.ineligible.length?"Below B: "+data.ineligible.join(", ")+". ":"")+
        (data.skipped?data.skipped+" incomplete, repeated or unclear course(s) skipped. ":"")+
        "Your PDF was discarded.");
    }catch(e){fail(e.response?.data?.detail || "Check interrupted. Refresh to confirm your current badges.");}
    finally{setBusy(false);allow(false);assist(false);setLunaSample(false);if(file.current)file.current.value="";}
  }

  async function publish(){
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
    <p>Upload your Howard transcript to earn course badges for grades of B or higher.</p>
    {preview && <details className="samples">
      <summary>Preview only · Fictional transcripts</summary>
      <p>Use Avery for Luna. Download a sample and choose it below. All other samples run locally. Never use a real record here.</p>
      {state.samples.map(k=><button type="button" disabled={busy} key={k} onClick={()=>download(k)}>
        <Download size={15} aria-hidden="true"/> {labels[k]}</button>)}
      <p>Three Luna uploads total, one per minute.</p>
      {state.diagnostic&&<small>{state.diagnostic.model} · {state.diagnostic.input_tokens} input + {state.diagnostic.output_tokens} output = {state.diagnostic.total_tokens} tokens</small>}
    </details>}
    <form onSubmit={submit}>
      <label>Text PDF · up to 3 MB, 12 pages
        <input type="file" ref={file} accept="application/pdf" required disabled={busy}
          onChange={e=>{allow(false);assist(false);fail("");say("");
            setLunaSample(preview&&!!e.target.files[0]?.name.startsWith("synthetic-luna"));}}/>
      </label>
      <small>TutorLink checks your PDF in memory on Render and discards it. Hosting logs may be retained. This is a self-upload check, not official Howard verification.</small>
      <small>Use only your own record. Don’t upload government IDs, Social Security numbers, financial or medical information.</small>
      <label className="check"><input required type="checkbox" disabled={busy} checked={consent} onChange={e=>allow(e.target.checked)}/>
        I agree to a full-name match and course check. TutorLink saves my eligibility privately, without exact grades.</label>
      {state.ai&&(!preview||lunaSample)&&<>
        <label className="check"><input type="checkbox" disabled={busy} checked={ai} onChange={e=>assist(e.target.checked)}/>
          {preview?"For this sample, send only fictional course codes and grades to OpenAI GPT-6 Luna.":"Allow a second check by OpenAI GPT-6 Luna when needed. Only course codes and grades are sent."}</label>
        <small>OpenAI may keep abuse monitoring logs for up to 30 days, or longer for legal or safety reasons.</small>
      </>}
      {lunaSample&&!state.ai&&<p>Luna is unavailable. Try a local sample.</p>}
      <button className="btn btn-primary" disabled={!consent||busy||dirty||(lunaSample&&!ai)}>Check transcript</button>
    </form>
    {feedback}
    {!!state.eligible.length&&<>
      <h3>Public course badges</h3>
      <p>Each badge you publish tells others you earned at least a B based on your own upload. Howard has not authenticated the record. A lower grade on a recheck removes that course’s badge.</p>
    </>}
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
