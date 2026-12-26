import {database} from "@/db/postgres";
import {isOwnerChatgptVideo} from "../../captions/owner-mode";
import {fetchSupadataTranscript} from "../../supadata";
import {readPublishedTranscript} from "../../transcript-blob";
import {TRANSCRIPT_VERSION} from "../../shared-cache";
import {draftStore} from "./store";
import {step} from "./run";
import {callFoundation} from "./foundation";

export const store=draftStore(async(query,values)=>await database().query(query,values??[]) as Record<string,unknown>[]);
export function limits(){
  const cap=(raw?:string)=>Math.floor(Number(raw)*1e6);
  const job=cap(process.env.GT_DRAFT_JOB_USD),month=cap(process.env.GT_DRAFT_MONTH_USD);
  if(process.env.GREEKTUBE_DRAFTS_ENABLED!=="1"||process.env.VERCEL_ENV==="preview"||
     (process.env.FOUNDATION_SEARCHAI_HMAC_SECRET?.length??0)<32||
     ![job,month].every(n=>Number.isSafeInteger(n)&&n>0&&n<=1e9))throw Error("disabled");
  return {job,month,repair:process.env.GT_DRAFT_SONNET==="1"};
}
export async function allowed(id:string,starting=false){
  const [video]=await database().query(`SELECT v->>'duration' AS duration,v->>'translationMode' AS mode
    FROM app_state CROSS JOIN LATERAL jsonb_array_elements(value::jsonb->'videos') AS v
    WHERE key='greektube-shared-library-v1' AND v->>'id'=$1
      AND NOT EXISTS (SELECT FROM app_state WHERE key='gt-removed:'||$1) LIMIT 1`,[id]) as {duration:string;mode:string}[];
  if(!video||video.mode==="manual-pro"||await isOwnerChatgptVideo(id))throw Error("locked");
  if(starting&&await readPublishedTranscript(id,TRANSCRIPT_VERSION))throw Error("published");
  const duration=Number(video.duration);
  if(!Number.isFinite(duration)||duration<=0)throw Error("coverage");
  return duration;
}
export function advanceDraft(id:string,ticket:string,authorized:number){
  return step({store,allowed,source:fetchSupadataTranscript,limits:()=>{
    const active=limits();
    if(!(authorized>0))throw Error("budget");
    return {...active,job:Math.min(active.job,authorized)};
  },call:callFoundation},id,ticket);
}
