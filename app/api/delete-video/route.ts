import { verifyAdminSession } from "@/lib/admin-auth";
import { database } from "@/db/postgres";
import { marker, filterState, purge } from "./storage";
import { clearLegacy,clearMirror } from "./copies";

export const maxDuration=60;
const reply=(status:number,result:object={ok:false})=>Response.json(result,{status,headers:{"Cache-Control":"private, no-store"}});

export async function DELETE(request:Request){
  if(process.env.VERCEL_ENV==="preview"||request.headers.get("origin")!==new URL(request.url).origin||
     request.headers.get("x-greektube-confirm")!=="delete-permanently")return reply(403);
  if(!await verifyAdminSession(request))return reply(401);
  const data=await request.json().catch(()=>null);
  const id=data?.videoId, stamp=data?.addedAt;
  if(typeof id!=="string"||!/^[A-Za-z0-9_-]{11}$/.test(id)||typeof stamp!=="string"||!stamp||stamp.length>64)return reply(400);
  const db=database();
  try{
    const rows=await db.query("SELECT value FROM app_state WHERE key=$1",[marker+id]) as {value:string}[];
    if(!rows.length){
      if(data.retry===true)return reply(409);
      await db.transaction([
        db.query("SET LOCAL lock_timeout='3s'"),
        db.query("SELECT set_config('gt.video',$1,true),set_config('gt.stamp',$2,true)",[id,stamp]),
        db.query(filterState),db.query(purge)
      ]);
    }else if(!JSON.parse(rows[0].value).pending)return reply(200,{ok:true,videoId:id,pending:[]});
  }catch(error){
    return reply((error as {code?:string}).code==="P0002"?409:503);
  }
  const results=await Promise.allSettled([clearMirror(id),clearLegacy(id)]);
  const pending=["GitHub","Blob"].filter((_,i)=>results[i].status==="rejected");
  if(!pending.length){
    try{await db.query("UPDATE app_state SET value='{}' WHERE key=$1",[marker+id]);}
    catch{pending.push("status");}
  }
  return reply(pending.length?202:200,{ok:true,videoId:id,pending});
}
