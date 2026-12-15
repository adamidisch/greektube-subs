import type { Sql } from "../../published-store.ts";
import { digest, limit, prepareDelivery, validId } from "./package.ts";

type Delivery = ReturnType<typeof prepareDelivery>;
type Deps = {sql:Sql;version:number;production:boolean;publish:(item:Delivery)=>Promise<string>};

export async function deliver(request:Request, deps:Deps) {
  const reply=(status:number,result:Record<string,unknown>)=>Response.json(result,{status,headers:{"Cache-Control":"no-store"}});
  if (!deps.production) return reply(404,{error:"disabled"});
  const token=/^Bearer ([a-f0-9]{64})$/.exec(request.headers.get("authorization")||"")?.[1];
  const id=request.headers.get("x-video-id")||"";
  if (!token || !validId(id) || request.headers.has("origin")) return reply(403,{error:"forbidden"});
  if (request.headers.get("content-type")!=="application/json" || Number(request.headers.get("content-length"))>limit)
    return reply(400,{error:"bad request"});
  const raw=await request.text();
  if (Buffer.byteLength(raw)>limit) return reply(413,{error:"size"});
  const hash=digest(token), bodyHash=digest(raw);
  // No admin cookie or ambient authority. Only the exact bytes approved for this new ID.
  const granted=await deps.sql(
    `UPDATE public.owner_delivery_grants SET claimed_at=now()
      WHERE token_hash=$1 AND video_id=$2 AND body_hash=$3 AND claimed_at IS NULL
      AND issued_at <= now() AND expires_at>now() RETURNING video_id`,[hash,id,bodyHash]);
  if (granted.length!==1) return reply(403,{error:"forbidden"});
  let item:Delivery;
  try {item=prepareDelivery(raw,id,deps.version);}
  catch {return reply(422,{error:"validation"});}
  const key="greektube-shared-library-v1";
  // A unique reservation serializes concurrent grants. Never replace a transcript, listing or publication.
  const claimed=await deps.sql(
    `INSERT INTO app_state(key,value,created_at,updated_at)
      SELECT $1,$2,$3,$3 WHERE NOT EXISTS (SELECT 1 FROM published_subtitles WHERE video_id=$4)
      AND NOT EXISTS (SELECT 1 FROM video_transcripts WHERE video_id=$4)
      AND NOT EXISTS (SELECT 1 FROM owner_translation_manifests WHERE video_id=$4)
      AND NOT EXISTS (SELECT 1 FROM auto_subtitle_runs WHERE video_id=$4)
      AND EXISTS (SELECT 1 FROM app_state WHERE key=$5 AND jsonb_typeof(value::jsonb->'videos')='array'
        AND NOT (value::jsonb->'videos' @> jsonb_build_array(jsonb_build_object('id',$4::text))))
      ON CONFLICT(key) DO NOTHING RETURNING key`,
    ["owner-delivery:"+id,bodyHash,new Date().toISOString(),id,key]);
  if (claimed.length!==1) return reply(409,{error:"reserved or existing"});
  const contentHash=await deps.publish(item);
  const now=new Date().toISOString();
  const added=await deps.sql(
    `WITH added AS (
      UPDATE app_state SET value=jsonb_set(value::jsonb,'{videos}',(value::jsonb->'videos') || $1::jsonb)::text,
         updated_at=$2 WHERE key=$3 AND jsonb_typeof(value::jsonb->'videos')='array'
         AND NOT (value::jsonb->'videos' @> jsonb_build_array(jsonb_build_object('id',$4::text)))
         AND EXISTS (SELECT 1 FROM published_subtitles WHERE video_id=$4 AND transcript_version=$5
                      AND confirmed=true AND content_hash=$6)
         RETURNING key)
      UPDATE public.owner_delivery_grants SET published_hash=$6
      WHERE token_hash=$7 AND EXISTS (SELECT 1 FROM added) RETURNING video_id`,
    [JSON.stringify([{...item.video,addedAt:now}]),now,key,id,deps.version,contentHash,hash]);
  if (added.length!==1) return reply(409,{error:"listing requires reconciliation"});
  return reply(201,{videoId:id,contentHash,cues:item.english.length});
}
