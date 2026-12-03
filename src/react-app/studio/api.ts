import { readOperationalFlags } from "../wellness/operational/flags";
const idPattern=/^[a-f0-9]{64}$/;
export type Clip={title:string;suggestedCaption:string;durationMs:number;editorialScore?:number|null;scoreKind?:string;review:string;mediaPath:string};
export type StudioResult={status:string;project?:{id:string;videoId:string;canonicalUrl:string};title?:string;durationMs?:number;clips?:Clip[]};
export const activeStatus=(status:string)=>["ANALYSIS_QUEUED","ANALYZING","RENDERING"].includes(status);
export function validProjectId(id:unknown):id is string {return typeof id==="string"&&idPattern.test(id);}
export function apiOrigin(){
  const raw=readOperationalFlags().apiBaseUrl;
  try{const u=new URL(raw);return u.protocol==="https:"&&u.origin===raw&&!u.username&&!u.password?u.origin:"";}catch{return "";}
}
export function validYoutubeUrl(raw:string){
  if(raw.length>2048||/[\u0000-\u001f\u007f\\]/.test(raw))return false;
  try{const u=new URL(raw.trim());if(u.protocol!=="https:"||u.port||u.username||u.password||!["youtube.com","www.youtube.com","m.youtube.com","youtu.be"].includes(u.hostname))return false;
    const id=u.hostname==="youtu.be"?/^\/([A-Za-z0-9_-]{11})\/?$/.exec(u.pathname)?.[1]:u.pathname==="/watch"&&u.searchParams.getAll("v").length===1?u.searchParams.get("v"):/^\/(?:shorts|live)\/([A-Za-z0-9_-]{11})\/?$/.exec(u.pathname)?.[1];
    return typeof id==="string"&&/^[A-Za-z0-9_-]{11}$/.test(id);
  }catch{return false;}
}
export async function studioRequest(token:string,path:string,body?:object,signal?:AbortSignal):Promise<StudioResult>{
  const base=apiOrigin();
  if(!base||!/^\/api\/v1\/studio\/(?:me|projects(?:\/[a-f0-9]{64}(?:\/start)?)?)$/.test(path))return {status:"ENGINE_OFFLINE"};
  const headers=new Headers({Authorization:"Bearer "+token,Accept:"application/json"});
  if(body)headers.set("Content-Type","application/json");
  const r=await fetch(base+path,{method:body?"POST":"GET",headers,body:body?JSON.stringify(body):undefined,redirect:"error",signal,cache:"no-store"});
  const j=await r.json().catch(()=>null) as StudioResult|null;
  if(j&&typeof j.status==="string")return j;
  return {status:r.status===401?"AUTH_REQUIRED":r.status===403?"FORBIDDEN":r.status===429?"RATE_LIMITED":"ENGINE_OR_SOURCE_UNAVAILABLE"};
}
export async function fetchStudioMedia(token:string,id:string,signal:AbortSignal){
  const base=apiOrigin();
  if(!base||!validProjectId(id))throw Error("Unavailable");
  const r=await fetch(base+"/api/v1/studio/projects/"+id+"/media",{headers:{Authorization:"Bearer "+token},redirect:"error",cache:"no-store",signal});
  if(!r.ok||r.headers.get("content-type")!=="video/mp4")throw Error("Media unavailable");
  const length=Number(r.headers.get("content-length"));
  if(length>100*1024*1024)throw Error("Media too large for pilot preview");
  const blob=await r.blob();
  if(!blob.size||blob.size>100*1024*1024)throw Error("Media unavailable");
  return blob;
}
