import {randomUUID} from "node:crypto";
import type {Draft} from "./engine.ts";
type Sql=(text:string,values?:unknown[])=>Promise<Record<string,unknown>[]>;
export type Entry={video_id:string;ticket:string;version:number;state:Draft|null;running:boolean;expired:boolean;cost:number;trouble:string|null};
export function draftStore(sql:Sql){
  let init:Promise<void>|undefined;
  const ensure=()=>init??=(async()=>{
    await sql(`CREATE TABLE IF NOT EXISTS gt_private_drafts (
      video_id text PRIMARY KEY, ticket text NOT NULL, version integer NOT NULL DEFAULT 1,
      state jsonb, running boolean NOT NULL DEFAULT true, trouble text,
      cost integer NOT NULL DEFAULT 0, updated_at timestamptz NOT NULL DEFAULT now())`);
    await sql("CREATE TABLE IF NOT EXISTS gt_draft_spend (period text PRIMARY KEY, micros bigint NOT NULL)");
  })().catch(e=>{init=undefined;throw e;});
  const get=async(id:string)=>{
    await ensure();
    const [row]=await sql("SELECT *, updated_at<now()-interval '6 minutes' AS expired FROM gt_private_drafts WHERE video_id=$1",[id]);
    return row as Entry|undefined;
  };
  return {
    get,
    async begin(id:string,version:number){
      await ensure();
      // One admin workspace. A stale browser cannot replace a completed or newer draft.
      const ticket=randomUUID();
      const rows=version===0?
        await sql("INSERT INTO gt_private_drafts(video_id,ticket) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING ticket",[id,ticket]):
        await sql(`UPDATE gt_private_drafts SET ticket=$2,version=version+1,running=true,trouble=NULL,updated_at=now()
          WHERE video_id=$1 AND version=$3 AND (NOT running OR updated_at<now()-interval '6 minutes')
          AND coalesce(state->>'stage','') NOT IN ('ready','approved') RETURNING ticket`,[id,ticket,version]);
      if(!rows.length)throw Error("conflict");
      return ticket;
    },
    async stop(id:string,ticket:string,reason:string){
      await sql("UPDATE gt_private_drafts SET running=false,trouble=$3,version=version+1,updated_at=now() WHERE video_id=$1 AND ticket=$2 AND running",[id,ticket,reason]);
    },
    async checkpoint(row:Entry,state:Draft){
      const running=state.stage!=="ready" && state.stage!=="approved";
      const changed=await sql(`UPDATE gt_private_drafts SET state=$4::jsonb,version=version+1,running=$5,updated_at=now()
        WHERE video_id=$1 AND ticket=$2 AND version=$3 RETURNING version`,[row.video_id,row.ticket,row.version,JSON.stringify(state),running]);
      if(!changed.length)throw Error("conflict");
    },
    // Reserve BEFORE submitting. An interrupted or unmetered request keeps its
    // conservative reservation instead of assuming a free retry.
    async reserve(row:Entry,amount:number,jobLimit:number,monthlyLimit:number){
      const period=new Date().toISOString().slice(0,7);
      const rows=await sql(`WITH active AS (
         SELECT video_id FROM gt_private_drafts WHERE video_id=$1 AND ticket=$2 AND version=$3 AND running
           AND cost+$4::integer<=$5 FOR UPDATE
       ), spend AS (
         INSERT INTO gt_draft_spend(period,micros) SELECT $6,$4::integer FROM active WHERE $4::integer<=$7
         ON CONFLICT(period) DO UPDATE SET micros=gt_draft_spend.micros+excluded.micros
           WHERE gt_draft_spend.micros+excluded.micros<=$7
         RETURNING period
       ) UPDATE gt_private_drafts SET cost=cost+$4::integer,version=version+1,updated_at=now()
         WHERE video_id=$1 AND EXISTS(SELECT FROM spend) RETURNING version`,
        [row.video_id,row.ticket,row.version,amount,jobLimit,period,monthlyLimit]);
      if(!rows.length)throw Error("budget");
      row.version=Number(rows[0].version);
      return period;
    },
    async settle(row:Entry,state:Draft,period:string,delta:number){
      const rows=await sql(`WITH saved AS (
        UPDATE gt_private_drafts SET cost=cost+$4::integer,version=version+1,state=$5::jsonb,running=$6,updated_at=now()
        WHERE video_id=$1 AND ticket=$2 AND version=$3 AND running RETURNING version
      ) UPDATE gt_draft_spend SET micros=micros+$4::integer WHERE period=$7 AND EXISTS(SELECT FROM saved) RETURNING period`,
      [row.video_id,row.ticket,row.version,delta,JSON.stringify(state),state.stage!=="ready",period]);
      if(!rows.length)throw Error("conflict");
    },
  };
}
