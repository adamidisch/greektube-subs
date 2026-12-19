/** Mobile fullscreen uses the same mounted iframe; orientation never restarts playback. */
export function isMobilePlayer(win: Pick<Window,"navigator"|"matchMedia">): boolean {
  const nav=win.navigator;
  return /iPad|iPhone|iPod/.test(nav.userAgent)||(nav.platform==="MacIntel"&&nav.maxTouchPoints>1)||
    win.matchMedia("(pointer: coarse)").matches||
    (nav.maxTouchPoints>0&&win.matchMedia("(any-pointer: coarse)").matches);
}
export function subscribePlayerOrientation(win: Window, onChange:(landscape:boolean)=>void):()=>void {
  const landscape=win.matchMedia("(orientation: landscape) and (max-height: 620px)");
  let previous:boolean|undefined;
  const sync=()=>{
    const next=isMobilePlayer(win)&&landscape.matches;
    if(next===previous)return;
    previous=next;
    onChange(next);
  };
  sync();
  landscape.addEventListener("change",sync);
  win.addEventListener("resize",sync);
  win.addEventListener("orientationchange",sync);
  return ()=>{
    landscape.removeEventListener("change",sync);
    win.removeEventListener("resize",sync);
    win.removeEventListener("orientationchange",sync);
  };
}
