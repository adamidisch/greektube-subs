import {notFound} from "next/navigation";
import {displaySubtitleTrack,type TimedCue,type SubtitleTrack} from "../../subtitle-track";
import {Cinema,Phone} from "./Cinema";
import "./cinema.css";

export const metadata={title:"GreekTube Subs · Cinema", robots:{index:false,follow:false}};

export default async function CinemaPreview({searchParams}:{searchParams:Promise<{phone?:string;demo?:string;frame?:string;light?:string}>}){
  if(process.env.VERCEL_ENV!=="preview")notFound();
  const {phone,demo,frame,light}=await searchParams;
  if(phone==="1")return <Phone demo={demo==="1"} light={light==="1"}/>;
  const id="HGpAxU-8bqA";
  let cues:TimedCue[]=[];
  try{
    // Only the already published track. No user state, credentials or job creation.
    const res=await fetch("https://greektubesubs.com/api/captions?videoId="+id,{next:{revalidate:600},signal:AbortSignal.timeout(7000),redirect:"error"});
    if(res.status===200){
      const data=await res.json() as {videoId:string;cues:TimedCue[];subtitleTrack?:SubtitleTrack};
      if(data.videoId===id&&Array.isArray(data.cues))cues=displaySubtitleTrack(data.cues,data.subtitleTrack).events.map(({start,duration,text})=>({start,duration,text}));
    }
  }catch{ /* The preview remains usable if the track service is down. */ }
  return <Cinema id={id} cues={cues} demo={demo==="1"} frame={frame==="1"} light={light==="1"}/>;
}