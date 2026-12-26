"use client";
import {useEffect,useState} from "react";
import {tr} from "./app-language";
import type {Line, Draft} from "./api/auto-subtitles/draft/engine";

type Snapshot={
  stage:Draft["stage"]|"source"|"idle"; version:number; job:number; duration:number;
  running:boolean; cost:number; trouble:string|null; cursor:number; total:number;
  sourceHash?:string; lines?:Line[]; issues?:string[][]; chapters?:Draft["chapters"];
};
type Patch={id:number;text:string;en:string;checked:boolean};
const time=(s:number)=>Math.floor(s/60)+":"+String(Math.floor(s%60)).padStart(2,"0");
const dollars=(n:number)=>"$"+(n/1e6).toFixed(6).replace(/(\.\d{2}\d*?)0+$/,"$1");
function message(code:string){
  const messages:Record<string,string>={
    disabled:tr("Η λειτουργία προσχεδίων δεν έχει ενεργοποιηθεί.","Private drafts are disabled."),
    locked:tr("Το βίντεο λείπει ή έχει δεσμευτεί για χειροκίνητη μετάφραση.","Video missing or reserved for manual translation."),
    published:tr("Υπάρχουν ήδη δημοσιευμένοι υπότιτλοι.","Published subtitles already exist."),
    budget:tr("Το επόμενο βήμα υπερβαίνει το διαθέσιμο ποσό.","Insufficient budget for the next step."),
    quota:tr("Εξαντλήθηκε το όριο του παρόχου.","Provider quota reached."),
    coverage:tr("Δεν επιβεβαιώθηκε η πλήρης διάρκεια της πηγής.","Source coverage could not be verified."),
    context:tr("Το κείμενο υπερβαίνει το διαθέσιμο όριο.","Transcript too large."),
    conflict:tr("Η έκδοση άλλαξε. Άνοιξε ξανά το προσχέδιο.","Version changed. Reopen this draft."),
    format:tr("Μη έγκυρο κείμενο ή ελλιπής απάντηση.","Invalid text or incomplete response."),
    numbering:tr("Διπλή αρίθμηση","Duplicate numbering"),
    empty_text:tr("Λείπει το κείμενο","Missing text"),
    numbers:tr("Διαφορά στους αριθμούς","Number mismatch"),
    line_layout:tr("Το κείμενο δεν χωρά σε δύο γραμμές","Text exceeds two lines"),
    reading_speed:tr("Πολύ γρήγορη ανάγνωση","Reading too fast"),
    term:tr("Έλεγξε την ορολογία","Check terminology"),
    language:tr("Έλεγξε τη γλώσσα του κειμένου","Check text language"),
    ASR:tr("Αλλαγή στην αγγλική πηγή","English source edited"),
    timing:tr("Οι χρόνοι της πηγής χρειάζονται έλεγχο.","Source timestamps need review."),
    source:tr("Δεν βρέθηκε κατάλληλη αγγλική λεζάντα.","No suitable English captions."),
    provider:tr("Ο πάροχος δεν έδωσε έγκυρη απάντηση.","Invalid provider response."),
  };
  return messages[code]||tr("Δεν ολοκληρώθηκε η ενέργεια.","Action incomplete.");
}
export default function DraftReview({videoId,onLogin,dirty}:{videoId:string;onLogin:()=>void;dirty:{current:boolean}}){
  const endpoint="/api/auto-subtitles/draft?videoId="+encodeURIComponent(videoId);
  const [data,setData]=useState<Snapshot>(),[busy,setBusy]=useState(true),[error,setError]=useState("");
  const [index,select]=useState(0),[changes,setChanges]=useState<Record<number,Patch>>({});
  const [confirm,setConfirm]=useState(false);
  async function load(action?:string,signal?:AbortSignal){
    setBusy(true);setError("");
    try{
      async function send(body?:unknown){
        const res=await fetch(endpoint,{cache:"no-store",signal,...(body?{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}:{})});
        const payload=await res.json();
        if(!res.ok)throw Error(res.status===401?"admin":payload.error);
        return payload;
      }
      if(action)await send({action,version:data?.version,sourceHash:data?.sourceHash,job:data?.job,confirm,
        patches:action==="save"?Object.values(changes):undefined});
      const next=await send();
      if(!signal?.aborted){setData(next);setChanges({});dirty.current=false;setConfirm(false);}
    }catch(e){if(!signal?.aborted)setError(e instanceof Error?e.message:"error");}
    finally{if(!signal?.aborted)setBusy(false);}
  }
  useEffect(()=>{
    const controller=new AbortController();
    void load(undefined,controller.signal);
    const warn=(e:BeforeUnloadEvent)=>{if(dirty.current){e.preventDefault();e.returnValue=true;}};
    window.addEventListener("beforeunload",warn);
    return ()=>{controller.abort();window.removeEventListener("beforeunload",warn);};
    // Parent keys this component by video. No polling or automatic starts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[videoId]);
  const stages:Record<Snapshot["stage"],string>={
    idle:tr("Νέο προσχέδιο","New draft"),source:tr("Αγγλική πηγή","English source"),
    analyze:tr("Ανάλυση και κεφάλαια","Analysis and chapters"),translate:tr("Μετάφραση","Translation"),
    review:tr("Έλεγχος νοήματος","Meaning check"),repair:tr("Διόρθωση","Correction"),
    ready:tr("Αναμονή έγκρισης","Awaiting approval"),approved:tr("Εγκεκριμένο προσχέδιο","Approved draft")};
  const lines=data?.lines??[],line=lines[index],pending=Object.keys(changes).length>0;
  const approved=data?.stage==="approved";
  const unresolved=lines.flatMap((l,i)=>data?.issues?.[i].length||((l.notes.length||l.findings.length)&&!l.checked)?[i]:[]);
  const current=line&&(changes[line.id]??{id:line.id,en:line.en,text:line.text,checked:!!line.checked});
  const update=(patch:Partial<Patch>)=>{
    setChanges({...changes,[line.id]:{...current,checked:false,...patch}});dirty.current=true;setConfirm(false);
  };
  const button=(label:string,action:string,disabled=false)=><button type="button" className="primary" disabled={busy||disabled} onClick={()=>void load(action)}>{label}</button>;
  return <div className="gt-draft" aria-busy={busy}>
    {error==="admin"?<button className="secondary" onClick={onLogin}>{tr("Σύνδεση διαχειριστή","Admin sign-in")}</button>:
      error?<p role="alert">{message(error)}</p>:busy&&<p role="status">{tr("Φόρτωση…","Loading…")}</p>}
    {data&&<>
      <div className="gt-draft-row"><strong>{stages[data.stage]}</strong><span>{time(data.duration)} · {dollars(data.cost)} / {dollars(data.job)}</span></div>
      {data.trouble&&<p role="alert">{message(data.trouble)}</p>}
      {data.running?<><progress max={data.total||1} value={data.cursor}/><p>{data.cursor} / {data.total} · {tr("Μπορείς να κλείσεις το παράθυρο. Η εργασία συνεχίζεται.","You can close this window. Processing continues.")}</p>
        <button className="secondary" disabled={busy} onClick={()=>void load()}>{tr("Ανανέωση","Refresh")}</button></>:
      line?<><div className="gt-draft-row">
        <button className="secondary" disabled={index===0} onClick={()=>select(index-1)} aria-label={tr("Προηγούμενος","Previous")}>‹</button>
        <span>{index+1} / {lines.length}</span>
        <a target="_blank" rel="noopener noreferrer" href={"https://www.youtube.com/watch?v="+videoId+"&t="+Math.floor(line.start)+"s"}>▷ {time(line.start)} · YouTube</a>
        <button className="secondary" disabled={index+1===lines.length} onClick={()=>select(index+1)} aria-label={tr("Επόμενος","Next")}>›</button>
      </div>
      {line.originalEn&&<p>EN · {line.originalEn}</p>}
      <label>{tr("Αγγλικά","English")}<textarea lang="en" rows={2} value={current.en} readOnly={approved||busy} onChange={e=>update({en:e.target.value})}/></label>
      <label>{tr("Ελληνικά","Greek")} · {Array.from(current.text).length} / {line.max}<textarea lang="el" rows={3} value={current.text} readOnly={approved||busy} onChange={e=>update({text:e.target.value})}/></label>
      {data.issues?.[index].map(code=><p role="alert" key={code}>{message(code)}</p>)}
      {[...new Set([...line.notes,...line.findings.map(f=>f.replace(/^\w+: /,""))])].map(note=><p className="gt-draft-note" key={note}>{note==="ASR"?message(note):note}</p>)}
      {!approved&&<>
        {(line.notes.length>0||line.findings.length>0||current.en!==line.en)&&<label className="gt-draft-check"><input type="checkbox" disabled={busy} checked={current.checked} onChange={e=>update({checked:e.target.checked})}/>{tr("Άκουσα το σημείο και επιβεβαίωσα το νόημα.","I listened and verified the meaning.")}</label>}
        <div className="gt-draft-row">
          {unresolved.length>0&&<button className="secondary" onClick={()=>select(unresolved.find(i=>i>index)??unresolved[0])}>{tr("Εκκρεμότητες","Pending")} · {unresolved.length}</button>}
          {pending&&button(tr("Αποθήκευση αλλαγών","Save changes"),"save")}
        </div>
        {!pending&&!unresolved.length&&<><label className="gt-draft-check"><input type="checkbox" checked={confirm} onChange={e=>setConfirm(e.target.checked)}/>{tr("Έλεγξα το τελικό κείμενο και τον χρονισμό.","I reviewed the final text and timing.")}</label>
          {button(tr("Έγκριση χωρίς δημοσίευση","Approve privately"),"approve",!confirm)}</>}
      </>}
      {!!data.chapters?.length&&<details><summary>{tr("Κεφάλαια","Chapters")} · {data.chapters.length}</summary>{data.chapters.map(c=><p key={c.time}><b>{time(c.time)} · {c.title}</b><br/>{c.summary}</p>)}</details>}
      {approved&&<div className="gt-draft-row">{["en","el"].map(lang=><a key={lang} href={endpoint+"&file="+lang} download>{lang.toUpperCase()} SRT ↓</a>)}</div>}
      <small>{tr("Εκτιμώμενοι χρόνοι από τις λεζάντες. Η έγκριση επιτρέπει μόνο τη λήψη SRT.","Times estimated from captions. Approval only enables SRT downloads.")}</small></>:
      <>{!data.version&&<p>{tr("Ενδεικτικά με βάση τη δοκιμή των 13 λεπτών","Rough estimate based on one 13-minute trial")} · {dollars(Math.round(data.duration*230000/790/10000)*10000)} · ~{Math.max(1,Math.round(data.duration*2.5/790))} {tr("λεπτά","min")}</p>}<p>{tr("Ιδιωτική επεξεργασία με χρέωση AI. Κόστος μαζί με τυχόν δεσμεύσεις. Η λήψη της πηγής χρεώνεται χωριστά.","Private AI processing. Spend includes reservations. Source retrieval costs are separate.")}</p>
        <label className="gt-draft-check"><input type="checkbox" checked={confirm} onChange={e=>setConfirm(e.target.checked)}/>{tr("Εγκρίνω επεξεργασία με συνολικό όριο AI","I authorize processing up to")} {dollars(data.job)}</label>
        {button(data.version?tr("Συνέχεια από την αποθήκευση","Resume from checkpoint"):tr("Δημιουργία προσχεδίου","Create draft"),"start",!confirm)}
      </>}
    </>}
  </div>;
}
