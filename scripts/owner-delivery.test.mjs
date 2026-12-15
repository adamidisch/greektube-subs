import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { digest, prepareDelivery } from "../app/api/owner-translation/delivery/package.ts";
import { deliver } from "../app/api/owner-translation/delivery/service.ts";
import { createPublishedStore } from "../app/api/published-store.ts";

// Use an empty disposable Postgres only. No application DB environment variables.
const url = process.env.TEST_DATABASE_URL;
let db;
if (url) {
  assert.match(url,/^postgres:\/\/gt@127\.0\.0\.1:\d+\/postgres$/);
  const {Client}=await import("pg");
  const client=new Client({connectionString:url});
  await client.connect();
  db={query:client.query.bind(client),exec:client.query.bind(client),close:client.end.bind(client)};
} else {
  const {PGlite}=await import("@electric-sql/pglite");
  db=new PGlite();
}
const sql=async (q,params=[]) => (await db.query(q,params)).rows;
await db.exec(readFileSync(new URL("../db/migrations/20261215_owner_delivery.sql",import.meta.url),"utf8"));
await db.exec(`CREATE TABLE app_state(key TEXT PRIMARY KEY,value TEXT,created_at TEXT,updated_at TEXT);
INSERT INTO app_state(key,value) VALUES ('greektube-shared-library-v1','{"videos":[{"id":"old"}],"other":true}');
CREATE TABLE video_transcripts(video_id TEXT);
CREATE TABLE auto_subtitle_runs(video_id TEXT);
CREATE TABLE owner_translation_manifests(video_id TEXT);`);
const files=new Map();
const mirror={get:async k=>files.get(k)??null,put:async (k,v)=>{files.set(k,v)}};
const store=createPublishedStore({sql,mirror});
await store.ensureTable();
const deps={sql,production:true,version:12,publish:async ({payload,english})=>store.publish(payload.videoId,12,payload,english,"publish")};
const videoId="A2345678901";
const track=t=>[0,2,4].map((s,i)=>[i+1,`00:00:0${s},000 --> 00:00:0${s+2},000`,t].join("\n")).join("\n\n");
const pkg={videoId,title:"Τίτλος",originalTitle:"Title",category:"Education",channel:"Channel",description:"Περιγραφή",speaker:"Speaker",duration:6,version:12,
  mode:"manual-pro",bilingualReview:"approved",preview:{desktop:true,mobile:true},note:"Bilingual test using original boundaries",en:track("Only 10%."),el:track("Μόνο 10%.")};
const raw=JSON.stringify(pkg);
for(const patch of [{el:track("Μόνο 100%.")},{preview:{}},{el:track("Only 10%.")},{mode:"auto"},{duration:70},{el:pkg.el.replace("02,000","03,000")},{version:11},{el:track("Μόνο 10%. "+"α".repeat(90))}]){
  assert.throws(()=>prepareDelivery(JSON.stringify({...pkg,...patch}),videoId,12));
}
const grant=async (body=raw,expired=false)=>{
  const token=randomBytes(32).toString("hex");
  await sql(`INSERT INTO owner_delivery_grants(token_hash,body_hash,video_id,issued_at,expires_at)
    VALUES($1,$2,$3,now()-interval '2 minutes',now()+$4::interval)`,
    [digest(token),digest(body),JSON.parse(body).videoId,expired?"-1 minute":"5 minutes"]);
  return token;
};
const send=(token,body=raw,options=deps,id=videoId)=>deliver(new Request("https://example.invalid/",{
  method:"POST",body,headers:{"x-video-id":id,"content-type":"application/json",authorization:"Bearer "+token}}),options);
const token=await grant();
assert.equal((await send(token,raw,{...deps,production:false})).status,404);
assert.equal((await send(await grant(raw,true))).status,403);
assert.equal((await send("")).status,403);
assert.equal((await send(token,raw+" ")).status,403);
assert.equal((await send(token,raw,deps,"B2345678901")).status,403);
const concurrent=await Promise.all([send(token),send(token)]);
assert.deepEqual(concurrent.map(r=>r.status).sort(),[201,403]);
assert.equal((await send(await grant())).status,409);
const saved=await store.readNeon(videoId,12,true);
assert.equal(saved.contentHash,(await store.readMirror(videoId,12,true)).contentHash);
assert.equal(saved.payload.subtitleTrack.audit.speechVerified,false);
assert.equal(files.size,3);
const failBody=raw.replace(videoId,"C2345678901");
await assert.rejects(send(await grant(failBody),failBody,{...deps,publish:async()=>{throw Error("mirror offline")}},"C2345678901"),/mirror offline/);
const library=JSON.parse((await sql("SELECT value FROM app_state WHERE key='greektube-shared-library-v1'"))[0].value);
assert.deepEqual(library.videos.map(v=>v.id),["old",videoId]);
assert.equal(library.other,true);
await db.close();
console.log("Owner delivery: validation, expiry, binding, replay, concurrency, publication, mirror and preservation passed");
