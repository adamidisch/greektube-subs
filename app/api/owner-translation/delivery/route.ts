import { database } from "@/db/postgres";
import { TRANSCRIPT_VERSION } from "../../shared-cache";
import { publishVerified } from "../../published-subtitles";
import { deliver } from "./service";

export const maxDuration=120;

export async function POST(request:Request) {
  try {
    return await deliver(request,{
      production:process.env.VERCEL_ENV==="production",
      version:TRANSCRIPT_VERSION,
      sql:async (sql,params)=>await database().query(sql,params||[]) as Record<string,unknown>[],
      publish:async ({payload,english})=>publishVerified(payload.videoId,TRANSCRIPT_VERSION,payload,english,"publish"),
    });
  } catch {
    return Response.json({error:"delivery incomplete"},{status:503,headers:{"Cache-Control":"no-store"}});
  }
}
