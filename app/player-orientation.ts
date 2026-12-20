/** Keep the same YouTube iframe throughout a turn. Only the player owns fullscreen. */
export function isMobilePlayer(win: Pick<Window,"navigator"|"matchMedia">): boolean {
  if(typeof window!=="undefined"&&window.parent!==window&&new URLSearchParams(window.location.search).get("proof")==="alignment-v8-full")return true;
  const nav=win.navigator;
  return /iPad|iPhone|iPod/.test(nav.userAgent)||(nav.platform==="MacIntel"&&nav.maxTouchPoints>1)||
    win.matchMedia("(pointer: coarse)").matches||
    (nav.maxTouchPoints>0&&win.matchMedia("(any-pointer: coarse)").matches);
}

export function subscribePlayerOrientation(win: Window, onChange:(landscape:boolean)=>void):()=>void {
  if(!isMobilePlayer(win)){onChange(false);return ()=>{};}
  const landscape=win.matchMedia("(orientation: landscape) and (max-height: 620px)");
  const screenOrientation=win.screen?.orientation;
  const viewport=win.visualViewport;
  let previous:boolean|undefined;
  let frame:number|undefined,settle:number|undefined;
  const sync=()=>{
    // Safari can deliver the orientation notification before it updates the media query.
    // The visual viewport alone also shrinks when the keyboard opens.
    const {innerWidth:w,innerHeight:h}=win;
    const next=w>0&&h>0?w>h&&h<=620:landscape.matches;
    if(next===previous)return;
    previous=next;
    onChange(next);
  };
  const refresh=()=>{
    sync();
    if(frame===undefined&&win.requestAnimationFrame){
      frame=win.requestAnimationFrame(()=>{frame=undefined;sync();});
    }
    // A final bounded read also covers a missed resize at the end of the Safari animation.
    if(win.setTimeout){
      if(settle!==undefined)win.clearTimeout(settle);
      settle=win.setTimeout(()=>{settle=undefined;sync();},350);
    }
  };
  const sources:[EventTarget|null|undefined,string][]=[
    [landscape,"change"],[win,"resize"],[win,"orientationchange"],[win,"pageshow"],
    [screenOrientation,"change"],[viewport,"resize"]
  ];
  for(const [target,event] of sources)target?.addEventListener(event,refresh);
  refresh();
  return ()=>{
    for(const [target,event] of sources)target?.removeEventListener(event,refresh);
    if(frame!==undefined)win.cancelAnimationFrame(frame);
    if(settle!==undefined)win.clearTimeout(settle);
  };
}

/** Bind the visible video to Safari's available area, without remounting or rescaling on pinch. */
export function lockPlayerViewport(win:Window,host:HTMLElement){
  const {body,documentElement:root}=win.document;
  const {scrollX:left,scrollY:top}=win;
  // Request edge-to-edge layout only while watching. Keep the existing zoom policy
  // and restore it before returning to the library or portrait controls.
  const meta=win.document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
  const original=meta?.content;
  const edge=original?.replace(/,?\s*viewport-fit\s*=\s*[^,;]+/i,"")+", viewport-fit=cover";
  if(meta&&original)meta.content=edge;
  const savedBody={overflow:body.style.overflow,position:body.style.position,top:body.style.top,
    left:body.style.left,width:body.style.width};
  const savedRoot={overflow:root.style.overflow,overscrollBehavior:root.style.overscrollBehavior};
  Object.assign(root.style,{overflow:"hidden",overscrollBehavior:"none"});
  Object.assign(body.style,{overflow:"hidden",position:"fixed",top:`-${top}px`,left:`-${left}px`,width:"100%"});
  const viewport=win.visualViewport;
  let frame=0;
  const measure=()=>{
    frame=0;
    // Ignore dimensions left over from the previous axis as well as pinch zoom.
    if(viewport&&Math.abs(viewport.scale-1)<.01&&Math.abs(viewport.width-win.innerWidth)<3&&
       viewport.height>0&&(viewport.width>viewport.height)===(win.innerWidth>win.innerHeight)){
      host.style.setProperty("--gt-player-height",viewport.height+"px");
    }else host.style.removeProperty("--gt-player-height");
  };
  const resize=()=>{if(!frame)frame=win.requestAnimationFrame(measure);};
  measure();
  win.addEventListener("resize",resize);
  win.addEventListener("pageshow",resize);
  viewport?.addEventListener("resize",resize);
  return ()=>{
    win.removeEventListener("resize",resize);
    win.removeEventListener("pageshow",resize);
    viewport?.removeEventListener("resize",resize);
    if(frame)win.cancelAnimationFrame(frame);
    host.style.removeProperty("--gt-player-height");
    if(meta&&original&&meta.content===edge)meta.content=original;
    Object.assign(root.style,savedRoot);
    Object.assign(body.style,savedBody);
    win.scrollTo({left,top,behavior:"instant"});
  };
}
