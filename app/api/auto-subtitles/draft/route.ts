import {start} from "workflow/api";
import {verifyAdminSession} from "@/lib/admin-auth";
import {subtitleTrackSrt} from "../../../subtitle-track";
import {audit,edit,digest} from "./engine";
import {store,limits,allowed} from "./server";
import {draftWorkflow} from "./workflow";

export const dynamic="force-dynamic";
const headers={"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"};
const json=(value:unknown,status=200)=>Response.json(value,{status,headers});
const fail=(error:unknown)=>{
  const code=error instanceof Error?error.message:"";
  return json({error:["locked","published","coverage","disabled","conflict","unresolved","state","format","edit"].includes(code)?code:"unavailable"},409);
};
async function handle(request:Request,write:boolean){
  if(!await verifyAdminSession(request))return json({error:"admin"},401);
  const url=new URL(request.url),id=url.searchParams.get("videoId")??"";
  if(!/^[a-zA-Z0-9_-]{11}$/.test(id))return json({error:"id"},400);
  if(write&&(request.headers.get("origin")!==url.origin||!request.headers.get("content-type")?.startsWith("application/json")))return json({error:"origin"},403);
  const {job}=limits();
  const duration=await allowed(id);
  const row=await store.get(id),d=row?.state;
  if(!write){
    const file=url.searchParams.get("file");
    if(file!==null){
      if(!d||d.stage!=="approved"||!["en","el"].includes(file)||d.approvedHash!==digest([d.sourceHash,d.lines,d.chapters]))return json({error:"state"},409);
      const srt=subtitleTrackSrt(d.lines.map(l=>({...l,text:file==="en"?l.en:l.text})));
      return new Response(srt,{headers:{...headers,"Content-Type":"application/x-subrip; charset=utf-8","Content-Disposition":`attachment; filename="${id}-${file}.srt"`}});
    }
    const show=d&&(d.stage==="ready"||d.stage==="approved");
    return json({duration,job,version:row?.version??0,stage:d?.stage??(row?"source":"idle"),
      running:Boolean(row?.running&&!row.expired),trouble:row?.trouble??(row?.running&&row.expired?"interrupted":null),
      cost:row?.cost??0,total:d?.lines.length??0,cursor:d?.cursor??0,sourceHash:d?.sourceHash,
      ...(show?{lines:d.lines,issues:audit(d.lines),chapters:d.chapters,approvedAt:d.approvedAt}:{})});
  }
  const raw=await request.text();
  if(raw.length>500000)return json({error:"size"},413);
  let body;
  try{body=JSON.parse(raw);}catch{return json({error:"format"},400);}
  if(!body||body.version!==(row?.version??0))throw Error("conflict");
  if(body.action==="start"){
    if(body.job!==job||body.confirm!==true)throw Error("conflict");
    await allowed(id,true);
    const ticket=await store.begin(id,body.version);
    try{await start(draftWorkflow,[id,ticket,job]);}
    catch{await store.stop(id,ticket,"interrupted");throw Error("interrupted");}
    return json({ok:true},202);
  }
  if(!row||!d||row.running||body.sourceHash!==d.sourceHash)throw Error("conflict");
  if(body.action==="save")await store.checkpoint(row,edit(d,body.patches,false));
  else if(body.action==="approve"&&body.confirm===true)await store.checkpoint(row,edit(d,[],true));
  else throw Error("state");
  return json({ok:true});
}
export const GET=(request:Request)=>handle(request,false).catch(fail);
export const POST=(request:Request)=>handle(request,true).catch(fail);
