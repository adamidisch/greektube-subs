import {notFound} from "next/navigation";
import {HomeLayoutFixture} from "../GreekTubePlayer";
import SubtitleQualityPanel from "../SubtitleQualityPanel";

/** Preview-only real iframe viewports; never exposes a production QA page. */
export default async function QA({searchParams}:{searchParams:Promise<{page?:string;theme?:string;history?:string}>}){
  if(process.env.VERCEL_ENV!=="preview")notFound();
  const {page,theme,history}=await searchParams;
  if(page==="history-panel")return <HomeLayoutFixture theme={theme==="light"?"light":"dark"} history={history!=="0"}/>;
  if(page==="geometry-panel")return <main className="app-shell viewer"><div className="watch-layout player-only"><div className="watch-main"><div className="sticky-player"><div className="video-frame player-ui-visible" data-caption-band="single"><div><img src="https://i.ytimg.com/vi/xYB6uYyRjCA/maxresdefault.jpg" alt="" style={{width:"100%",height:"100%",objectFit:"cover"}}/></div><div className="caption-media-spacer" aria-hidden="true"/><div className="subtitles bottom" style={{"--subtitle-size":"20px"} as React.CSSProperties}>και όλη μέρα έχω χάλια ενέργεια.{"\n"}Πώς αρχίζετε να βρίσκετε τι συμβαίνει;</div><button className="video-tap-toggle" aria-label="Αναπαραγωγή"/></div></div></div></div></main>;
  if(page==="review-panel")return <main style={{maxWidth:850,margin:"auto",padding:16}}><SubtitleQualityPanel videoId="xYB6uYyRjCA"/></main>;
  const src=page==="geometry"?"/qa?page=geometry-panel":page==="history"?`/qa?page=history-panel&theme=${theme==="light"?"light":"dark"}&history=${history==="0"?"0":"1"}`:page==="player"?"/?video=D2RjneeG_xA&proof=alignment-v8-full&t=27":page==="account"?"/account":page==="settings"?"/?view=settings":page==="review"?"/qa?page=review-panel":"/";
  return <main style={{padding:16,display:"flex",alignItems:"start",gap:24,overflow:"auto",background:"#12151b"}}>{((page==="history"||page==="geometry")?[320,390,442,768]:[390,768]).map(width=><section key={width}><h1 style={{fontSize:16,color:"#f2f3f6"}}>{width}px</h1><iframe title={`${width}px preview`} src={src} style={{width,height:860,border:"1px solid #5b6170",borderRadius:12}}/></section>)}</main>;
}
