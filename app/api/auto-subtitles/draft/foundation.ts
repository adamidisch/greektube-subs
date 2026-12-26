import {createHmac} from "node:crypto";
import type {Packet,Stage,Usage} from "./engine.ts";

const routes:Record<Stage,[string,string,number,number,number]>={
  analyze:["deepseek/deepseek-v4-pro","alibaba",6000,.66,1.98],
  translate:["deepseek/deepseek-v4-pro","alibaba",6000,.66,1.98],
  review:["google/gemini-3.8-flash","vertex",4000,.75,3.75],
  repair:["anthropic/claude-sonnet-5.6","anthropic",1600,2,10],
};
export function reservation(p:Packet){
  const [,,limit,input,output]=routes[p.task];
  // Micro-USD. Use bytes as a conservative input token ceiling plus framing,
  // full completion budget and cache creation margin. Recheck rates before enablement.
  return Math.ceil(((Buffer.byteLength(JSON.stringify(p))+512)*input*1.25+limit*output)*1.1);
}

export async function callFoundation(p:Packet,fetcher:typeof fetch=fetch){
  const secret=process.env.FOUNDATION_SEARCHAI_HMAC_SECRET;
  if(!secret || secret.length<32)throw Error("disabled");
  const now=Math.floor(Date.now()/1000);
  const body=Buffer.from(JSON.stringify({v:1,issued_at:now,expires_at:now+90,app:{id:"greektube"},
    request:{mode:"greektube_draft_v1",user_id:"greektube-admin",...p}})).toString("base64");
  const signature=createHmac("sha256",secret).update(body).digest("hex");
  const response=await fetcher(process.env.FOUNDATION_SEARCHAI_URL||"https://platform-foundation-delta.vercel.app/api/ai-search",{
    method:"POST",redirect:"error",cache:"no-store",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({body,signature}),signal:AbortSignal.timeout(60000)});
  if(!response.ok)throw Error(response.status===429?"quota":"provider");
  const data=await response.json() as {ok:boolean;task:string;model:string;provider:string;result:unknown;usage:Usage};
  const [model,provider]=routes[p.task];
  if(!data.ok||data.task!==p.task||data.model!==model||data.provider!==provider||
    !Number.isSafeInteger(data.usage?.input)||!Number.isSafeInteger(data.usage?.output)||
    (data.usage.usd!==null&&(!Number.isFinite(data.usage.usd)||data.usage.usd<=0)))throw Error("provider");
  return data;
}
