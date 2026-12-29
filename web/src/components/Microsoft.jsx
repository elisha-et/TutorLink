import {useEffect,useRef,useState} from "react";
import {Link,useNavigate} from "react-router-dom";
import {api} from "../api";
import {pilot,supabase} from "../lib/supabase";
import {destination} from "../destination";

const callback="/auth/microsoft/return";
const pending="tutorlink.microsoft.pending";
const project=import.meta.env.VITE_SUPABASE_URL;

function base64url(bytes){
  return btoa(String.fromCharCode(...bytes)).replaceAll("+","-").replaceAll("/","_").replace(/=+$/,"");
}

export function MicrosoftButton({next}){
  const [enabled,show]=useState(false);
  const [busy,setBusy]=useState(false);
  const [failed,fail]=useState(false);
  useEffect(()=>{
    if(!pilot||!crypto.subtle)return;
    const controller=new AbortController();
    api.get("/auth/microsoft/status",{signal:controller.signal,timeout:9000})
      .then(({data})=>show(data?.enabled===true)).catch(()=>{});
    return ()=>controller.abort();
  },[]);
  if(!enabled)return null;
  async function start(){
    setBusy(true);
    try{
      const verifier=base64url(crypto.getRandomValues(new Uint8Array(32)));
      const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(verifier));
      const url=new URL("/auth/v1/authorize",project);
      url.search=new URLSearchParams({provider:"azure",scopes:"email profile",
        redirect_to:window.location.origin+callback,code_challenge:base64url(new Uint8Array(digest)),
        code_challenge_method:"s256"});
      sessionStorage.setItem(pending,JSON.stringify({verifier,next,created:Date.now()}));
      window.location.assign(url.href);
    }catch{
      fail(true);
      setBusy(false);
    }
  }
  return <div className="form-grid">
    <button type="button" className="btn" onClick={start} disabled={busy}>
      {busy?"Opening Microsoft…":"Continue with Howard Microsoft"}
    </button>
    <p className="auth-sub">For invited pilot accounts only. You can still use your email and password.</p>
    {failed&&<p role="alert">Couldn’t start Microsoft sign-in. Try email instead.</p>}
  </div>;
}

function safeNext(next){
  return destination({search:"?"+new URLSearchParams({next:next||"/"})});
}

export function MicrosoftReturn(){
  const navigate=useNavigate();
  const started=useRef(false);
  const [fallback,setFallback]=useState(null);
  useEffect(()=>{
    if(started.current)return;
    started.current=true;
    const params=new URLSearchParams(window.location.search);
    const fragment=window.location.hash;
    window.history.replaceState(null,"",callback);
    async function finish(){
      let next="/";
      try{
        const attempt=JSON.parse(sessionStorage.getItem(pending));
        sessionStorage.removeItem(pending);
        next=safeNext(attempt?.next);
        const age=Date.now()-attempt?.created;
        if(!pilot||!attempt?.verifier||!Number.isFinite(age)||age<0||age>600000||
          fragment||params.has("error")||params.getAll("code").length!==1||!params.get("code")||
          (await supabase.auth.getSession()).data.session)throw new Error();
        const {data}=await api.post("/auth/microsoft/exchange",{
          code:params.get("code"),verifier:attempt.verifier
        },{timeout:25000});
        if(!data?.access_token||!data?.refresh_token||(await supabase.auth.getSession()).data.session||
          window.location.pathname!==callback)throw new Error();
        const {error}=await supabase.auth.setSession({
          access_token:data.access_token,refresh_token:data.refresh_token
        });
        if(error)throw error;
        navigate(next,{replace:true});
      }catch{
        setFallback("/login?next="+encodeURIComponent(next));
      }
    }
    finish();
  },[navigate]);
  return <div className="auth-shell"><section className="auth-card">
    <h1 className="auth-title">Microsoft sign-in</h1>
    {fallback?<><p role="alert">Sign-in didn’t finish. Use your invited Howard account or sign in with email.</p>
      <Link className="link" to={fallback} replace>Back to log in</Link></>:
      <p role="status">Checking your Howard account…</p>}
  </section></div>;
}
