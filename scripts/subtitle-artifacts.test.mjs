import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {createSubtitleArtifactStore,isSubtitleArtifactPath} from "../app/api/subtitle-artifact-store.ts";

const id="n1G3xqgzB2c", hash="a".repeat(64), otherHash="b".repeat(64);
const checkpoint=`transcripts/v12/checkpoints/${id}.json`;
const source=`owner-translations/v12/${id}/r1/source-${hash}.json`;
const draft=`owner-translations/v12/${id}/r1/draft-${otherHash}.json`;
const pending=`subtitle-review/v1/${id}/pending.json`;
const review=`subtitle-review/v1/${id}/${hash}/${otherHash}.json`;
const approval=review.replace(".json",".approved.json");
const rows=new Map();let outage=false, writeFailure=false, reads=0, writes=0, legacyReads=0;
const sql=async (query,[key,body,bodyHash])=>{
  if(outage)throw Error("Neon unavailable");
  if(query.startsWith("SELECT")){reads++;return rows.has(key)?[rows.get(key)]:[];}
  assert.match(query,/INSERT INTO public.subtitle_artifacts/);
  assert.match(query,/ON CONFLICT\(path\) DO UPDATE/);
  if(writeFailure)return [];
  assert.equal(createHash("sha256").update(body).digest("hex"),bodyHash);
  writes++; rows.set(key,{body,body_hash:bodyHash});return [{body_hash:bodyHash}];
};
const store=createSubtitleArtifactStore(sql);
const legacy=async()=>{legacyReads++;throw Error("Blob suspended");};
const fallback=async()=>{legacyReads++;return {legacy:true};};

// All checkpoint, source, draft and review writes succeed without reaching Blob.
for(const key of [checkpoint,source,draft,pending,review,approval]){
  assert.ok(isSubtitleArtifactPath(key));
  await store.write(key,{key,cues:[{start:0,duration:1,text:"Ελληνικά"}]});
  assert.equal((await store.read(key,legacy)).key,key);
}
assert.equal(legacyReads,0); assert.equal(writes,6);
// Same key is updated; a fresh store reads the latest bytes rather than a stale in-memory copy.
await store.write(checkpoint,{cursor:385});const second=createSubtitleArtifactStore(sql);
assert.deepEqual(await second.read(checkpoint,legacy),{cursor:385});
// Missing legacy object can be read but an unavailable database or invalid hash cannot be bypassed.
const missing=`transcripts/v12/checkpoints/abcdefghijk.json`;
assert.deepEqual(await second.read(missing,fallback),{legacy:true});
assert.equal(legacyReads,1);
await assert.rejects(second.read(missing,legacy),/Blob suspended/);
outage=true;await assert.rejects(second.read(checkpoint,fallback),/Neon unavailable/);
await assert.rejects(second.write(checkpoint,{cursor:0}),/Neon unavailable/);outage=false;
assert.equal(legacyReads,2);assert.deepEqual(await second.read(checkpoint,legacy),{cursor:385});
const before=rows.get(checkpoint);rows.set(checkpoint,{...before,body:'{"cursor":0}'});
await assert.rejects(second.read(checkpoint,fallback),/integrity/);assert.equal(legacyReads,2);rows.set(checkpoint,before);
writeFailure=true;await assert.rejects(second.write(checkpoint,{cursor:0}),/not confirmed/);writeFailure=false;
assert.deepEqual(await second.read(checkpoint),{cursor:385});
// Preview cannot mutate anything even if its database URL points at production.
const preview=createSubtitleArtifactStore(sql,()=>false);
await assert.rejects(preview.write(checkpoint,{cursor:0}),/disabled in preview/);
assert.deepEqual(await preview.read(checkpoint),{cursor:385});
const beforeCounts=[reads,writes];
for(const key of ["../../secret","https://example.test/a","subtitle-review/v1/"+id+"/unrelated.json","transcripts/v12/checkpoints/short.json"]){
  assert.equal(isSubtitleArtifactPath(key),false);
  await assert.rejects(store.read(key),/Invalid subtitle artifact path/);
  await assert.rejects(store.write(key,{}),/Invalid subtitle artifact path/);
}
assert.deepEqual([reads,writes],beforeCounts);
assert.equal(rows.size,6);
console.log("subtitle-artifacts: checkpoint, owner source/draft, review, legacy fallback, integrity, unavailable Neon, preview protection passed");
