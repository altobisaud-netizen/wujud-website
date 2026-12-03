import { SignIn, useAuth } from "@clerk/clerk-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { readOperationalFlags } from "../wellness/operational/flags";
import { isWellnessClerkConfigured } from "../wellness/operational/wellnessClerkConfig";
import { useWellnessSessionToken } from "../wellness/operational/useWellnessSessionToken";
import { activeStatus,apiOrigin,fetchStudioMedia,studioRequest,validProjectId,validYoutubeUrl,type StudioResult } from "./api";
import "./studio.css";
const messages:Record<string,string>={
  SOURCE_VERIFIED:"Source verified. Ready to generate your private clip.",
  READY_TO_START:"Ready to generate.",
  SOURCE_REQUIRED:"This link needs an authorized original registered with ClipOps. Link-only acquisition is not yet available.",
  ANALYSIS_QUEUED:"Analysis queued.",ANALYZING:"Analyzing the source and selecting the strongest moments.",RENDERING:"Editing and rendering the selected clip.",
  PRIVATE_DRAFT:"Private draft ready for review. Not approved for publication.",PRIVATE_REVIEWED:"Reviewed private clip ready.",
  ENGINE_OFFLINE:"The creative engine is not connected yet.",ENGINE_OR_SOURCE_UNAVAILABLE:"The source or engine is unavailable. Please try again.",
  AUTH_REQUIRED:"Sign in again to continue.",FORBIDDEN:"Studio is currently limited to approved pilot accounts.",RATE_LIMITED:"Request limit reached. Try again later.",
  QA_BLOCKED:"No clip passed the quality checks.",NO_SUITABLE_CLIP:"No suitable clip was found.",FAILED:"Processing failed.",RECORD_UNAVAILABLE:"Render evidence unavailable.",
  INVALID_YOUTUBE_URL:"Enter a valid YouTube video link.",CONFIRMATION_REQUIRED:"Confirm your rights to use the video.",NOT_FOUND:"Project unavailable.",MEDIA_UNAVAILABLE:"The video file is not available.",
};
function StudioSession(){
  const {isLoaded,isSignedIn,userId}=useAuth();
  if(!isLoaded)return <p role="status">Loading your WUJUD account…</p>;
  if(!isSignedIn||!userId)return <div className="ws-auth"><p>Use your existing WUJUD account to continue.</p><SignIn routing="hash" forceRedirectUrl="/studio" /></div>;
  return <StudioWorkspace key={userId}/>;
}
function StudioWorkspace(){
  const getToken=useWellnessSessionToken();
  const [url,setUrl]=useState("");
  const [rights,setRights]=useState(false);
  const [result,setResult]=useState<StudioResult|null>(null);
  const [busy,setBusy]=useState(false);
  const [media,setMedia]=useState("");
  const [mediaError,setMediaError]=useState("");
  const operation=useRef<AbortController|null>(null);
  const mediaRef=useRef("");
  const projectId=result?.project?.id;
  const status=result?.status??"";
  useEffect(()=>()=>{operation.current?.abort();if(mediaRef.current)URL.revokeObjectURL(mediaRef.current);},[]);
  useEffect(()=>{
    if(!validProjectId(projectId)||!activeStatus(status))return;
    const controller=new AbortController();
    let timer:ReturnType<typeof setTimeout>;
    async function poll(){
      try{
        const token=await getToken();
        if(!token){if(!controller.signal.aborted)setResult({status:"AUTH_REQUIRED"});return;}
        const next=await studioRequest(token,"/api/v1/studio/projects/"+projectId,undefined,controller.signal);
        if(controller.signal.aborted)return;
        setResult(next);
        if(activeStatus(next.status))timer=setTimeout(()=>void poll(),6000);
      }catch{if(!controller.signal.aborted)setResult({status:"ENGINE_OR_SOURCE_UNAVAILABLE"});}
    }
    timer=setTimeout(()=>void poll(),6000);
    return ()=>{controller.abort();clearTimeout(timer);};
  },[projectId,status,getToken]);
  function clearMedia(){if(mediaRef.current)URL.revokeObjectURL(mediaRef.current);mediaRef.current="";setMedia("");setMediaError("");}
  async function run(kind:"create"|"start"){
    if(busy)return;
    operation.current?.abort();const controller=new AbortController();operation.current=controller;
    setBusy(true);clearMedia();
    try{
      const token=await getToken();
      if(!token){setResult({status:"AUTH_REQUIRED"});return;}
      const next=kind==="create"?await studioRequest(token,"/api/v1/studio/projects",{url,rightsConfirmed:rights},controller.signal):
        validProjectId(projectId)?await studioRequest(token,"/api/v1/studio/projects/"+projectId+"/start",{rightsConfirmed:true,acknowledgeCompute:true},controller.signal):{status:"NOT_FOUND"};
      if(!controller.signal.aborted)setResult(next);
    }catch{if(!controller.signal.aborted)setResult({status:"ENGINE_OR_SOURCE_UNAVAILABLE"});}
    finally{if(!controller.signal.aborted)setBusy(false);}
  }
  function submit(e:FormEvent){e.preventDefault();if(!validYoutubeUrl(url)){setResult({status:"INVALID_YOUTUBE_URL"});return;}if(!rights){setResult({status:"CONFIRMATION_REQUIRED"});return;}void run("create");}
  async function preview(){
    if(!validProjectId(projectId)||busy)return;
    operation.current?.abort();const controller=new AbortController();operation.current=controller;setBusy(true);clearMedia();
    try{const token=await getToken();if(!token)throw Error("Sign in required");const blob=await fetchStudioMedia(token,projectId,controller.signal);if(controller.signal.aborted)return;
      const local=URL.createObjectURL(blob);mediaRef.current=local;setMedia(local);
    }catch{if(!controller.signal.aborted)setMediaError("Unable to load the verified MP4.");}
    finally{if(!controller.signal.aborted)setBusy(false);}
  }
  const clip=(status==="PRIVATE_DRAFT"||status==="PRIVATE_REVIEWED")?result?.clips?.[0]:undefined;
  return <>
    <form className="ws-form" onSubmit={submit}>
      <label htmlFor="ws-url">YouTube video link</label>
      <input id="ws-url" type="url" value={url} onChange={e=>setUrl(e.target.value)} placeholder="https://www.youtube.com/watch?v=…" required disabled={busy||activeStatus(status)}/>
      <label className="ws-rights"><input type="checkbox" checked={rights} onChange={e=>setRights(e.target.checked)} disabled={busy||activeStatus(status)}/> I own this video or have permission to repurpose it.</label>
      <button type="submit" disabled={busy||activeStatus(status)}>{busy?"Connecting…":"Check source"}</button>
    </form>
    {result&&<section className="ws-result" aria-live="polite"><strong>{messages[status]??"Processing status unavailable."}</strong>
      {result.title&&<p>{result.title}</p>}
      {validProjectId(projectId)&&["SOURCE_VERIFIED","READY_TO_START"].includes(status)&&<><p>Generating uses creative processing resources. This pilot returns at most one private clip.</p><button type="button" disabled={busy||!rights} onClick={()=>void run("start")}>Generate clip</button></>}
      {clip&&validProjectId(projectId)&&<div className="ws-clip"><h2>{clip.title}</h2><p>{clip.suggestedCaption}</p><p>{Math.round(clip.durationMs/1000)}s · Editorial score {clip.editorialScore}/100 (not a guarantee of views)</p>
        <button type="button" onClick={()=>void preview()} disabled={busy}>Load verified MP4</button>
        {media&&<><video controls playsInline src={media}/><a className="ws-download" href={media} download="wujud-clip.mp4">Download MP4</a></>}
        {mediaError&&<p role="alert">{mediaError}</p>}
      </div>}
    </section>}
  </>;
}
export default function StudioPage(){
  const configured=readOperationalFlags().authEnabled&&isWellnessClerkConfigured()&&Boolean(apiOrigin());
  useEffect(()=>{const prev=document.title;document.title="WUJUD Studio — Private pilot";return()=>{document.title=prev;};},[]);
  return <main className="ws-root" lang="en" dir="ltr"><header><a href="/">WUJUD.ai</a><span>Studio · Private pilot</span></header><section className="ws-main"><p className="ws-kicker">POWERED BY CLIPOPS</p><h1>One video.<br/><em>Endless possibilities.</em></h1><p>Paste a YouTube link, discover the strongest moments and create share-worthy short clips.</p>
    {configured?<StudioSession/>:<p role="status">Studio is not connected yet. Existing WUJUD services remain available.</p>}
    <p className="ws-note">Private pilot · No public posting or billing · Only permission-cleared sources</p></section></main>;
}
