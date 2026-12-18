"use client";
import {useEffect,useRef,useState} from "react";
import {momentContext,localMomentDraft,validateMomentDraft,type MomentCue} from "./moment-context";
import {momentLabel} from "./moment-label";
import {tr} from "./app-language";

type Props={videoId:string;time:number;excerpt:string;cues:readonly MomentCue[];existing?:{note:string;tags:string[]}};
export default function MomentDraftFields({videoId,time,excerpt,cues,existing}:Props){
  const [initial]=useState(()=>{
    const context=momentContext(cues,time);
    const local=localMomentDraft(context,excerpt);
    const auto=!existing||(!existing.tags.length&&existing.note===momentLabel(excerpt,tr("Αποθηκευμένη στιγμή")));
    return {context,auto,note:existing&&!auto?existing.note:local.note,tags:existing&&!auto?existing.tags.join(", "):local.tags.join(", ")};
  });
  const [note,setNote]=useState(initial.note);
  const [tags,setTags]=useState(initial.tags);
  const [status,setStatus]=useState<"loading"|"ai"|"local"|"edited">(initial.auto&&initial.context?"loading":initial.auto?"local":"edited");
  const noteEdited=useRef(false),tagsEdited=useRef(false);
  useEffect(()=>{
    if(!initial.auto||!initial.context)return;
    const controller=new AbortController();
    const timeout=window.setTimeout(()=>controller.abort(),15000);
    // One bounded request per opened dialog. An offline extract stays editable.
    void fetch("/api/moment-draft",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({videoId,time}),signal:controller.signal,credentials:"same-origin"})
      .then(async response=>response.ok?validateMomentDraft(await response.json()):null)
      .then(draft=>{
        if(controller.signal.aborted)return;
        if(!draft){setStatus("local");return;}
        if(!noteEdited.current)setNote(draft.note);
        if(!tagsEdited.current)setTags(draft.tags.join(", "));
        setStatus("ai");
      }).catch(()=>{if(!controller.signal.aborted)setStatus("local");})
      .finally(()=>window.clearTimeout(timeout));
    const onAbort=()=>setStatus("local");
    controller.signal.addEventListener("abort",onAbort);
    return()=>{controller.signal.removeEventListener("abort",onAbort);window.clearTimeout(timeout);controller.abort();};
  },[initial,videoId,time]);
  return <>
    <p className="moment-draft-status" role="status">{status==="loading"?tr("Προετοιμασία πρότασης AI…","Preparing AI suggestion…"):status==="ai"?tr("Πρόταση AI · μπορείς να την επεξεργαστείς","AI suggestion · editable"):status==="local"?tr("Πρόταση από τους υπότιτλους","Suggestion from subtitles"):null}</p>
    <label>{tr("Σύντομη σημείωση")}<textarea name="note" rows={3} maxLength={280} value={note} onChange={event=>{noteEdited.current=true;setNote(event.target.value);}} placeholder={tr("Τι θέλεις να θυμάσαι από αυτό το σημείο;")}/></label>
    <label>{tr("Ετικέτες")}<small>{tr("Προαιρετικά")}</small><input name="tags" maxLength={140} value={tags} onChange={event=>{tagsEdited.current=true;setTags(event.target.value);}} placeholder={tr("π.χ. ινσουλίνη, διατροφή")}/></label>
  </>;
}