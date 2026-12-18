import { momentLabel } from "./moment-label.ts";

export type MomentCue = { start:number; duration:number; text:string };

/** A bounded, chronological excerpt from the already published track. No translation or remote data. */
export function momentContext(cues: readonly MomentCue[], time:number) {
  if(!Number.isFinite(time)||time<0)return "";
  return cues.filter(cue=>Number.isFinite(cue.start)&&Number.isFinite(cue.duration)&&cue.duration>0&&typeof cue.text==="string"&&cue.start<time+18&&cue.start+cue.duration>time-12)
    .sort((a,b)=>a.start-b.start)
    .map(cue=>cue.text.replace(/\s+/g," ").trim()).filter(Boolean).join(" ").slice(0,2400);
}

export function localMomentDraft(context:string,excerpt:string) {
  const clean=(excerpt||context).replace(/\s+/g," ").trim();
  const sentences=context.match(/[^.!?;]+[.!?;]?/g)||[];
  const meaningful=sentences.find(sentence=>clean&&sentence.includes(clean));
  const note=(meaningful?.trim()||clean||context).slice(0,260);
  return {note,tags:[momentLabel(note)].filter(Boolean)};
}

export function validateMomentDraft(value:unknown){
  if(!value||typeof value!=="object")return null;
  const draft=value as {note?:unknown;tags?:unknown};
  if(typeof draft.note!=="string"||!Array.isArray(draft.tags))return null;
  const note=draft.note.replace(/\s+/g," ").trim();
  if(!note||note.length>280)return null;
  const tags=[...new Set(draft.tags.filter((tag):tag is string=>typeof tag==="string").map(tag=>tag.replace(/\s+/g," ").trim()).filter(tag=>tag.length>0&&tag.length<=40))].slice(0,3);
  return {note,tags};
}
