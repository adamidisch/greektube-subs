"use client";
import {useEffect,useRef,useState,type CSSProperties} from "react";
import {subtitleEventAt,type TimedCue} from "../../subtitle-track";
import {subtitleLines} from "../../subtitle-display";
import {subscribePlayerOrientation} from "../../player-orientation";

type Media=InstanceType<NonNullable<Window["YT"]>["Player"]>;
const paths={
 back:"M15 5l-7 7 7 7", sun:"M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0",
 moon:"M21 13A9 9 0 0 1 11 3a9 9 0 1 0 10 10Z",
 expand:"M4 9V4h5m6 0h5v5M4 15v5h5m6 0h5v-5",
 exit:"M9 4v5H4m11-5v5h5M9 20v-5H4m11 5v-5h5",
 share:"M12 15V3m-4 4 4-4 4 4M7 10H4v11h16V10h-3",
 mark:"M6 4q0-1 1-1h10q1 0 1 1v17l-6-4-6 4Z",
 text:"M5 3h14v18H5zM8 8h8m-8 4h8m-8 4h4",
 cc:"M4 5h16q2 0 2 2v10q0 2-2 2H4q-2 0-2-2V7q0-2 2-2ZM6 10h3m3 0h6M6 14h7m3 0h2",
 sliders:"M3 7h3m4 0h11M3 17h11m4 0h3M10 7a2 2 0 1 0-4 0 2 2 0 1 0 4 0ZM18 17a2 2 0 1 0-4 0 2 2 0 1 0 4 0Z",
 hide:"M5 9l7 6 7-6", sound:"M3 9h4l5-4v14l-5-4H3ZM16 9q3 3 0 6m3-9q6 6 0 12", muted:"M3 9h4l5-4v14l-5-4H3ZM16 9l6 6m0-6-6 6",
 play:"M7 4.8v14.4L19 12Z",pause:"M7 5h3v14H7zM14 5h3v14h-3z",
 rotate:"M5 7V2m0 5h5M5 7a9 9 0 0 1 16 5M19 17v5m0-5h-5m5 0A9 9 0 0 1 3 12",
};
function Icon({name}:{name:keyof typeof paths}){
 return <svg viewBox="0 0 24 24" fill={name==="play"||name==="pause"?"currentColor":"none"} stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]}/></svg>;
}
function Skip({forward=false}:{forward?:boolean}){
 return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path transform={forward?"translate(24 0) scale(-1 1)":undefined} d="M12 5a8.4 8.4 0 1 1-8.3 7M12 2 8 5l4 3"/><text x="12" y="16.5" textAnchor="middle" fill="currentColor" stroke="none" fontWeight="600" fontSize="8.5">10</text></svg>
}
function time(t:number){return Math.floor(t/60)+":"+String(Math.floor(t%60)).padStart(2,"0")}
export function Phone({demo,light}:{demo:boolean;light:boolean}){
 const [wide,setWide]=useState(false);
 return <div className="gtc-lab" data-wide={wide}>
 <button onClick={()=>setWide(v=>!v)}><Icon name="rotate"/>{wide?"Κατακόρυφα":"Οριζόντια"}</button>
 <iframe title="GreekTube Cinema" src={"/qa/cinema?frame=1&demo="+Number(demo)+"&light="+Number(light)} allow="autoplay; fullscreen" />
 </div>
}
export function Cinema({id,cues,demo,frame,light}:{id:string;cues:TimedCue[];demo:boolean;frame:boolean;light:boolean}){
 const [day,setDay]=useState(light),[wide,setWide]=useState(false),[full,setFull]=useState(false);
 const [now,setNow]=useState(0),[duration,setDuration]=useState(523),[rate,setRate]=useState(1);
 const [started,setStarted]=useState(false),[playing,setPlaying]=useState(false),[loading,setLoading]=useState(false);
 const [stalled,setStalled]=useState(false);
 const [message,setMessage]=useState(""),[failed,setFailed]=useState(false),[muted,setMuted]=useState(false);
 const [cc,setCc]=useState(true),[reading,setReading]=useState(false),[quiet,setQuiet]=useState(false);
 const [marks,setMarks]=useState<number[]>([]),[note,setNote]=useState("");
 const host=useRef<HTMLDivElement>(null),player=useRef<Media|null>(null),startTime=useRef(0);
 const waitTimer=useRef<number>(0),idle=useRef<number>(0),playingRef=useRef(false);
 const ccPref=useRef(cc);
 useEffect(()=>{ccPref.current=cc;if(cc&&player.current?.getOptions?.().includes("captions"))player.current.unloadModule("captions")},[cc]);
 const region=useRef<HTMLDivElement>(null);
 const immersive=wide||full;
 const idx=subtitleEventAt(cues,now);
 const caption=cues[idx]?.text??"";
 const url="https://greektubesubs.com/?video="+id+"&t="+Math.floor(now);
 const visible=!(quiet&&playing&&!reading&&!loading&&!stalled&&!message);
 const previewLink="/qa/cinema?frame="+Number(frame)+"&demo="+Number(!demo)+"&light="+Number(day);
 function reveal(){
   setQuiet(false);window.clearTimeout(idle.current);
   if(playingRef.current)idle.current=window.setTimeout(()=>{if(!document.activeElement?.matches("input[type=range]:focus-visible"))setQuiet(true)},3600);
 }
 useEffect(()=>{
   function changed(value:boolean){setWide(value);setFull(false);reveal()}
   if(!frame)return subscribePlayerOrientation(window,changed);
   const mq=matchMedia("(orientation:landscape)");
   const sync=()=>changed(mq.matches);
   sync();mq.addEventListener("change",sync);return()=>mq.removeEventListener("change",sync);
 },[frame]);
 useEffect(()=>{
   function esc(e:KeyboardEvent){if(e.key==="Escape"){setWide(false);setFull(false);setReading(false);reveal()}}
   window.addEventListener("keydown",esc);
   return()=>{window.removeEventListener("keydown",esc);window.clearTimeout(idle.current);window.clearTimeout(waitTimer.current)};
 },[]);
 useEffect(()=>{
   if(!immersive)return;
   const o=document.documentElement.style.overflow;
   document.documentElement.style.overflow="hidden";
   return()=>{document.documentElement.style.overflow=o};
 },[immersive]);
 useEffect(()=>{playingRef.current=playing;reveal();return()=>window.clearTimeout(idle.current)},[playing,reading,immersive]);
 useEffect(()=>{
   if(!note)return;
   const n=window.setTimeout(()=>setNote(""),2600);return()=>window.clearTimeout(n);
 },[note]);
 function watchStart(){
   window.clearTimeout(waitTimer.current);
   waitTimer.current=window.setTimeout(()=>{
     setLoading(false);setStalled(true);setMessage("Το βίντεο αργεί να φορτώσει.");
   },8000);
 }
 useEffect(()=>{
   if(!started||demo)return;
   let disposed=false,created=false;
   const mount=host.current;
   if(!mount)return;
   const syncCC=({target}:{target:Media})=>{if(!disposed&&ccPref.current&&target.getOptions?.().includes("captions"))target.unloadModule("captions")};
   const error=()=>{if(disposed)return;window.clearTimeout(waitTimer.current);setPlaying(false);setLoading(false);setFailed(true);setStalled(true);setMessage("Το YouTube δεν μπόρεσε να ξεκινήσει.")};
   const init=()=>{
     if(disposed||created||!window.YT?.Player)return;
     created=true;
     const child=document.createElement("div");mount.replaceChildren(child);
     const p=new window.YT.Player(child,{videoId:id,width:"100%",height:"100%",playerVars:{
       autoplay:1,playsinline:1,controls:0,fs:0,rel:0,origin:window.location.origin,hl:"el",start:Math.floor(startTime.current)
     },events:{
       onApiChange:syncCC,
       onReady:({target}:{target:Media})=>{
         if(disposed)return;
         setLoading(false);
         syncCC({target});
         if(target.getDuration()>0)setDuration(target.getDuration());
         target.setPlaybackRate(rate);
         if(muted)target.mute();
         if(target.getPlayerState()===1||target.getPlayerState()===3)return;
         setMessage("Πάτησε το Play του YouTube για έναρξη.");
       },
       onStateChange:({data,target}:{data:number;target:Media})=>{
         if(disposed)return;
         if(data===3){setPlaying(false);setStalled(false);setLoading(true);setMessage("");watchStart();return}
         if(data===1||data===2||data===0){
           window.clearTimeout(waitTimer.current);setLoading(false);setStalled(false);setPlaying(data===1);setMessage("");
           setNow(target.getCurrentTime());setRate(target.getPlaybackRate()||1);setMuted(target.isMuted());
         }
       },
       onAutoplayBlocked:()=>{if(!disposed){window.clearTimeout(waitTimer.current);setPlaying(false);setLoading(false);setMessage("Πάτησε το Play του YouTube για έναρξη.")}},
       onError:error
     }});
     player.current=p;
   };
   const prev=window.onYouTubeIframeAPIReady;
   window.onYouTubeIframeAPIReady=init;
   let script=document.querySelector<HTMLScriptElement>('script[src="https://www.youtube.com/iframe_api"]');
   if(window.YT?.Player)init();
   else {
     if(!script){script=document.createElement("script");script.src="https://www.youtube.com/iframe_api";document.head.appendChild(script)}
     script.addEventListener("error",error);
   }
   const deadline=window.setTimeout(()=>{if(!player.current?.getCurrentTime)error()},14000);
   return()=>{disposed=true;window.clearTimeout(deadline);window.clearTimeout(waitTimer.current);script?.removeEventListener("error",error);if(window.onYouTubeIframeAPIReady===init)window.onYouTubeIframeAPIReady=prev;player.current?.destroy();player.current=null;mount.replaceChildren()};
   // Only create an embed in response to Play. Changes to layout and controls keep it mounted.
 },[started,demo,id]);
 useEffect(()=>{
   if(!playing)return;
   let previous=performance.now();
   const timer=window.setInterval(()=>{
     const tick=performance.now(),delta=(tick-previous)/1000;previous=tick;
     if(demo)setNow(t=>Math.min(duration,t+delta*rate));
     else{
       const t=player.current?.getCurrentTime?.();
       if(typeof t==="number"&&Number.isFinite(t))setNow(t);
     }
   },200);
   return()=>window.clearInterval(timer);
 },[playing,rate,demo,duration]);
 useEffect(()=>{if(demo&&now>=duration)setPlaying(false)},[now,demo,duration]);
 function go(t:number){
   const value=Math.max(0,Math.min(t,duration));
   startTime.current=value;setNow(value);player.current?.seekTo?.(value,true);reveal();
 }
 function toggle(){
   reveal();setStalled(false);setMessage("");
   if(demo){if(now>=duration)go(0);setStarted(true);setPlaying(!playing);return}
   if(failed){setStarted(false);setFailed(false);return}
   if(!started){startTime.current=now;setLoading(true);setStarted(true);watchStart();return}
   const p=player.current;
   if(!p?.getPlayerState)return;
   if(p.getPlayerState()===1){p.pauseVideo();return}
   watchStart();p.playVideo();
 }
 function changeRate(){const next=rate>=2 ? 0.75 : rate+0.25;setRate(next);player.current?.setPlaybackRate?.(next)}
 async function share(){
   try{if(navigator.share)await navigator.share({url});else{await navigator.clipboard.writeText(url);setNote("Αντιγράφηκε ο σύνδεσμος")}}
   catch(e){if((e as Error).name!=="AbortError")setNote("Η κοινοποίηση δεν είναι διαθέσιμη.")}
 }
 function bookmark(){
   const t=Math.floor(now);setMarks(values=>Array.from(new Set([...values,t])).sort((a,b)=>a-b));setNote("Σημείο προεπισκόπησης · "+time(t));
 }
 function toggleView(){if(immersive){setFull(false);setWide(false)}else{setReading(false);setFull(true)}reveal()}
 const playLabel=failed?"Επιστροφή στο εξώφυλλο":playing?"Παύση":"Αναπαραγωγή";
 const poster=<img alt="" src={"https://i.ytimg.com/vi/"+id+"/maxresdefault.jpg"} onError={e=>{if(!e.currentTarget.src.endsWith("hqdefault.jpg"))e.currentTarget.src="https://i.ytimg.com/vi/"+id+"/hqdefault.jpg"}}/>;
 return <div className="gtc" data-day={day} data-expanded={immersive} data-quiet={!visible} data-demo={demo} data-started={started}>
 <header>
   <a href="https://greektubesubs.com/" target="_top" aria-label="Βιβλιοθήκη"><Icon name="back"/></a>
   <div><img src="/gtslogo.svg" alt="" width="31" height="31"/>GreekTube <span>Subs</span></div>
   <button onClick={()=>setDay(!day)} aria-label={day?"Σκοτεινό θέμα":"Φωτεινό θέμα"}><Icon name={day?"moon":"sun"}/></button>
 </header>
 <main>
   <section className="gtc-screen" onPointerDown={visible?reveal:undefined} onFocus={visible?reveal:undefined}>
     <div className="gtc-visual">
       {!started?<button className="gtc-poster" onClick={toggle} aria-label={demo?"Έναρξη δοκιμής υποτίτλων":"Αναπαραγωγή βίντεο"}>{poster}<span><Icon name="play"/></span></button>:demo?<div className="gtc-still">{poster}</div>:<div className="gtc-embed" ref={host}/>}
     </div>
     {started&&cc&&<div className="gtc-caption" lang="el">{caption?subtitleLines(caption).join("\n"):null}</div>}
     {demo&&<small className="gtc-sample">Δοκιμή υποτίτλων · στατική εικόνα</small>}
     {!visible&&<button className="gtc-peek" onClick={reveal} aria-label="Εμφάνιση χειριστηρίων"><Icon name="sliders"/>Χειριστήρια</button>}
     {visible&&<div className="gtc-deck" onClick={reveal}>
       {(loading||message)&&<div className="gtc-status" role="status">{message||(loading?"Σύνδεση με το YouTube…":"")}{stalled&&<button onClick={()=>{window.clearTimeout(waitTimer.current);setPlaying(false);setLoading(false);setFailed(false);setStalled(false);setStarted(false);setMessage("");if(!window.YT?.Player)document.querySelector('script[src="https://www.youtube.com/iframe_api"]')?.remove()}}>Επαναφορά</button>}</div>}
       <div className="gtc-time"><time>{time(now)}</time><input type="range" min="0" max={duration} step="0.1" value={now} onChange={e=>go(Number(e.target.value))} aria-label="Μετακίνηση στο βίντεο" aria-valuetext={time(now)} style={{"--done":now/duration*100+"%"} as CSSProperties}/><time>{time(duration)}</time></div>
       <div className="gtc-row" data-started={started}>
        <button aria-label={"Ταχύτητα "+rate+"×"} onClick={changeRate}>{rate}×</button>
        <button aria-label="Πίσω 10 δευτερόλεπτα" onClick={()=>go(now-10)}><Skip/></button>
        {started&&<button aria-label={playLabel} className="gtc-play" onClick={toggle} disabled={loading&&!playing}><Icon name={playing?"pause":"play"}/></button>}
        <button aria-label="Μπροστά 10 δευτερόλεπτα" onClick={()=>go(now+10)}><Skip forward/></button>
        <button aria-label={immersive?"Έξοδος από πλήρη οθόνη":"Πλήρης οθόνη"} onClick={toggleView}><Icon name={immersive?"exit":"expand"}/></button>
       </div>
       {immersive&&<button className="gtc-collapse" aria-label="Απόκρυψη χειριστηρίων" hidden={!playing} onClick={e=>{e.stopPropagation();setQuiet(true)}}><Icon name="hide"/></button>}
     </div>}
   </section>
   <div className="gtc-info" onPointerDown={reveal} onFocus={reveal}>
     <h1>Πώς επηρεάζει το ξίδι το σάκχαρο μετά το γεύμα;</h1>
     <a className="gtc-author" href={"https://www.youtube.com/watch?v="+id} target="_blank" rel="noopener noreferrer">Δρ George Gr. <span>·</span> YouTube ↗</a>
     <div className="gtc-options">
       <button aria-pressed={cc} onClick={()=>setCc(!cc)} disabled={!cues.length}><Icon name="cc"/>Υπότιτλοι</button>
       <button aria-expanded={reading} onClick={()=>{setReading(!reading);if(!reading)requestAnimationFrame(()=>region.current?.scrollIntoView({block:"nearest"}))}} disabled={!cues.length}><Icon name="text"/>Κείμενο</button>
       {!demo&&<button onClick={()=>{if(muted)player.current?.unMute?.();else player.current?.mute?.();setMuted(!muted)}} aria-label={muted?"Ενεργοποίηση ήχου":"Σίγαση"}><Icon name={muted?"muted":"sound"}/></button>}
     </div>
     <div className="gtc-actions">
       <button onClick={bookmark}><Icon name="mark"/>Αποθήκευση</button>
       <button onClick={share}><Icon name="share"/>Κοινοποίηση</button>
     </div>
     {note&&<p role="status">{note}</p>}
     {marks.length>0&&<div className="gtc-marks">{marks.map(t=><button key={t} onClick={()=>go(t)}>{time(t)}</button>)}</div>}
     {!cues.length&&<p role="status">Οι υπότιτλοι δεν φορτώθηκαν.</p>}
     {reading&&<div ref={region} className="gtc-list">{cues.map((c,i)=><button key={i} aria-current={idx===i} onClick={()=>{go(c.start);setReading(false);window.scrollTo(0,0)}}><time>{time(c.start)}</time>{c.text}</button>)}</div>}
     <a className="gtc-switch" href={previewLink}>{demo?"Επιστροφή στο βίντεο":"Δοκιμή υποτίτλων χωρίς βίντεο"}</a>
   </div>
 </main>
 </div>;
}
