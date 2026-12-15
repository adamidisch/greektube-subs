/** Run locally with Node 24. No production password, database URL or GitHub token. */
import { randomBytes } from "node:crypto";
import { readFileSync, writeFileSync, unlinkSync, statSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { digest, prepareDelivery } from "../app/api/owner-translation/delivery/package.ts";

const [action,file,secret]=process.argv.slice(2);
if (!["check","grant","publish"].includes(action) || !file) throw Error("check|grant|publish package.json [private temporary key path]");
const raw=readFileSync(file,"utf8");
const id=JSON.parse(raw).videoId;
const version=Number(readFileSync(new URL("../app/api/shared-cache.ts",import.meta.url),"utf8").match(/export const TRANSCRIPT_VERSION = (\d+);/)[1]);
const {payload}=prepareDelivery(raw,id,version);
if (action==="check") console.log(JSON.stringify({id,sha256:digest(raw),audit:payload.subtitleTrack.audit}));
if (action==="grant") {
  const token=randomBytes(32).toString("hex");
  writeFileSync(secret,JSON.stringify({token,body:digest(raw)}),{flag:"wx",mode:0o600});
  // Only non-secret, validated literals cross into the authenticated SQL connector.
  console.log("INSERT INTO public.owner_delivery_grants(token_hash,video_id,body_hash) VALUES ('"+digest(token)+"','"+id+"','"+digest(raw)+"') RETURNING video_id,expires_at");
}
if (action==="publish") {
  if ((statSync(secret).mode&0o077)!==0) throw Error("Private temporary file required");
  const {token,body}=JSON.parse(readFileSync(secret,"utf8"));
  if (body!==digest(raw)||!/^[a-f0-9]{64}$/.test(token)) throw Error("Changed delivery");
  unlinkSync(secret);
  const response=spawnSync("curl",["-q","--silent","--show-error","--fail-with-body","--max-time","135",
    "--proto","=https","--header","@-","--header","Content-Type: application/json","--header","X-Video-Id: "+id,
    "--data-binary","@"+file,"https://greektubesubs.com/api/owner-translation/delivery"],
    {input:"Authorization: Bearer "+token+"\n",encoding:"utf8"});
  let result;
  try {result=JSON.parse(response.stdout);} catch {throw Error("Check the grant and publication before retrying");}
  if (response.status!==0 || result.videoId!==id || !/^[0-9a-f]{64}$/.test(result.contentHash) || result.cues!==payload.cues.length)
    throw Error("Verify state before retrying: "+String(result.error||"no receipt").slice(0,70));
  console.log(JSON.stringify(result));
}
