/** Keep the same YouTube iframe throughout a turn. Only the player owns fullscreen. */
export function isMobilePlayer(win: Pick<Window,"navigator"|"matchMedia">): boolean {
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
    // On phones the screen supplies the new axis even before the viewport settles.
    // A soft keyboard or collapsing toolbar alone must not count as a physical turn.
    const axis=screenOrientation?.type;
    const handset=/iPhone|iPod|Android.*Mobile/i.test(win.navigator.userAgent);
    let next=w>0&&h>0?w>h&&h<=620:landscape.matches;
    if(handset&&axis&&Math.min(w,h)>0&&Math.min(w,h)<=620){
      next=axis.startsWith("landscape");
    }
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

/** Keep the caption layer and the iframe together. Never fullscreen YouTube alone. */
export function bindMobileFullscreen(win:Window,host:HTMLElement,expand:(value:boolean)=>void){
  const doc=win.document as Document & {
    webkitFullscreenElement?:Element|null;
    webkitExitFullscreen?:()=>Promise<void>|void;
  };
  const frame=host as HTMLElement & {webkitRequestFullscreen?:()=>Promise<void>|void};
  const current=()=>doc.fullscreenElement||doc.webkitFullscreenElement;
  const orientation=win.screen?.orientation;
  let expanded=false,owned=false,pending=false,disposed=false,exiting=false;
  let attempted=false,initial=true,awaitingWebKit=false;
  const exitNative=async()=>{
    if(exiting||current()!==host)return;
    exiting=true;
    try{
      if(doc.fullscreenElement===host)await doc.exitFullscreen();
      else await doc.webkitExitFullscreen?.();
    }catch{/* The browser may already be leaving fullscreen. */}
    finally{exiting=false;}
  };
  const changed=()=>{
    if(current()===host){
      if(!pending&&!owned&&!awaitingWebKit)return; // A separate tablet control may own the native session.
      awaitingWebKit=false;
      owned=true;
      if(!expanded||disposed)void exitNative();
    }else if(owned){
      // Android Back or the system exit gesture must win until the next turn.
      owned=false;
      expanded=false;
      expand(false);
    }
  };
  const request=async(manual=false)=>{
    if(disposed||pending||!expanded||doc.hidden||current()||!host.isConnected)return;
    pending=true;
    try{
      if((doc.fullscreenEnabled||(manual&&doc.fullscreenEnabled===undefined))&&typeof host.requestFullscreen==="function"){
        await host.requestFullscreen({navigationUI:"hide"});
      }else if(manual&&frame.webkitRequestFullscreen){
        // Use the original tap, never a delayed replay. WebKit may return void
        // before reporting the change. Keep the viewport fallback in the meantime.
        awaitingWebKit=true;
        await frame.webkitRequestFullscreen();
      }else return;
      owned=current()===host;
      if(owned)awaitingWebKit=false;
      // A quick return to portrait can beat the asynchronous permission result.
      if(disposed||!expanded)await exitNative();
    }catch{awaitingWebKit=false;} // Keep the viewport layout when native presentation is denied.
    finally{pending=false;}
  };
  const onTurn=()=>{
    if(!expanded||attempted)return;
    attempted=true;
    void request();
  };
  doc.addEventListener("fullscreenchange",changed);
  doc.addEventListener("webkitfullscreenchange",changed);
  const unsubscribe=subscribePlayerOrientation(win,landscape=>{
    const opening=initial;
    initial=false;
    expanded=landscape;
    expand(landscape);
    if(!landscape){
      attempted=false;
      void exitNative();
    }else if((!opening&&!orientation?.type)||(opening&&win.navigator.userActivation?.isActive)){
      onTurn();
    }
  });
  // Some browsers only allow the request inside the screen change event itself.
  // The orientation subscription above runs first, even if resize arrived earlier.
  orientation?.addEventListener("change",onTurn);
  return {
    toggle(){
      expanded=!expanded;
      expand(expanded);
      if(expanded)void request(true);
      else void exitNative();
    },
    dispose(){
      disposed=true;
      unsubscribe();
      orientation?.removeEventListener("change",onTurn);
      doc.removeEventListener("fullscreenchange",changed);
      doc.removeEventListener("webkitfullscreenchange",changed);
      if(owned)void exitNative();
    }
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
