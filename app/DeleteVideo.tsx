"use client";
import {useRef,useState} from "react";
import {tr} from "./app-language";
import "./delete-video.css";

export function DeleteVideo({id,stamp,title,onRemoved,onBusy,onConfirm,retry=false}:{
  id:string;stamp:string;title:string;onRemoved:(pending:string[])=>void;onConfirm?:(value:boolean)=>void;onBusy?:(busy:boolean)=>void;retry?:boolean;
}){
  const [confirm,setConfirm]=useState(false);
  const [working,setWorking]=useState(false);
  const [error,setError]=useState("");
  const lock=useRef(false);
  async function remove(){
    if(lock.current)return;
    lock.current=true;setWorking(true);onBusy?.(true);setError("");
    try{
      const response=await fetch("/api/delete-video",{method:"DELETE",credentials:"same-origin",
        headers:{"Content-Type":"application/json","X-GreekTube-Confirm":"delete-permanently"},
        body:JSON.stringify({videoId:id,addedAt:stamp,retry})});
      if(response.status===401){setError(tr("Συνδέσου ξανά ως διαχειριστής.","Sign in again as an administrator."));return;}
      if(response.status===409){setError(tr("Η εγγραφή άλλαξε. Ανανέωσε τη σελίδα.","The entry changed. Reload the page."));return;}
      const data=await response.json();
      if(!response.ok||data.ok!==true||data.videoId!==id||!Array.isArray(data.pending))throw Error();
      onRemoved(data.pending);
    }catch{setError(tr("Δεν επιβεβαιώθηκε η διαγραφή. Ανανέωσε τη σελίδα.","Deletion could not be verified. Reload the page."));}
    finally{lock.current=false;setWorking(false);onBusy?.(false);}
  }
  return <div className="gt-delete">
    {retry?<button type="button" disabled={working} onClick={remove}>{working?tr("Έλεγχος…","Checking…"):tr("Επανάληψη καθαρισμού","Retry cleanup")}</button>:
    !confirm?<button type="button" onClick={()=>{setConfirm(true);onConfirm?.(true);}}>{tr("Διαγραφή βίντεο","Delete video")}</button>:
    <div role="group" aria-label={tr("Οριστική διαγραφή","Permanent deletion")}>
      <strong>{tr("Να διαγραφεί οριστικά το βίντεο","Permanently delete")} «{title}»{tr(";","?")}</strong>
      <p>{tr("Θα χαθούν για όλους οι υπότιτλοι, τα προσχέδια, οι σημειώσεις και το ιστορικό του βίντεο. Το πρωτότυπο στο YouTube παραμένει. Δεν υπάρχει αναίρεση.","Subtitles, drafts, notes and watch history will be removed for everyone. The original stays on YouTube. This cannot be undone.")}</p>
      <div className="gt-delete-actions">
        <button type="button" autoFocus disabled={working} onClick={()=>{setConfirm(false);onConfirm?.(false);setError("");}}>{tr("Ακύρωση","Cancel")}</button>
        <button type="button" disabled={working} className="gt-delete-final" onClick={remove}>{working?tr("Διαγραφή…","Deleting…"):tr("Οριστική διαγραφή","Delete permanently")}</button>
      </div>
    </div>}
    {error&&<p role="alert">{error}</p>}
  </div>;
}
