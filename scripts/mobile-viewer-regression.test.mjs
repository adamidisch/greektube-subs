import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { momentContext,localMomentDraft,validateMomentDraft } from "../app/moment-context.ts";
const cues=[{start:0,duration:1,text:"Έξω από το απόσπασμα"},{start:20,duration:5,text:"Η συζήτηση αφορά τον ύπνο."},{start:30,duration:5,text:"Ο ομιλητής περιγράφει την κόπωση."},{start:42,duration:5,text:"Ακολουθεί η συζήτηση."},{start:60,duration:3,text:"Μακριά"}];
const context=momentContext(cues,32);
assert.match(context,/ύπνο.*κόπωση.*Ακολουθεί/);
assert.doesNotMatch(context,/Μακριά|Έξω/);
assert.equal(momentContext(cues,NaN),"");
assert.equal(localMomentDraft(context,"Ο ομιλητής περιγράφει την κόπωση.").note,"Ο ομιλητής περιγράφει την κόπωση.");
assert.ok(localMomentDraft(context,"").tags.length);
assert.equal(validateMomentDraft({note:"",tags:[]}),null);
assert.deepEqual(validateMomentDraft({note:"Μια σημείωση.",tags:["ύπνος","ύπνος","ενέργεια"]}),{note:"Μια σημείωση.",tags:["ύπνος","ενέργεια"]});
const read=path=>readFileSync(new URL("../"+path,import.meta.url),"utf8");
const jsx=read("app/GreekTubePlayer.tsx"),draft=read("app/MomentDraftFields.tsx"),css=read("app/mobile-viewer-v7-46-0.css"),route=read("app/api/moment-draft/route.ts");
assert.match(jsx,/linkPending&&!selected/);
assert.match(jsx,/bindMobileFullscreen\(window,host,setIsPseudoFullscreen\)/);
assert.doesNotMatch(jsx,/className="player-cover-badges"/);
assert.match(css,/grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
assert.match(jsx,/className="gtp-share-label"/);
assert.match(jsx,/inert=\{isFullscreen\|\|isPseudoFullscreen\}/);
assert.match(jsx,/buildMomentShareUrl\(selected.id,reliableTime\(\),currentShareSpeed\(\)\)/);
assert.match(jsx,/gtp-moment-share/);
assert.match(draft,/if\(!noteEdited.current\)setNote/);
assert.match(draft,/if\(!tagsEdited.current\)setTags/);
assert.match(route,/readPublished\(body.videoId,12,false\)/);
assert.match(route,/model:"deepseek-flash",maxTokens:900/);
assert.match(css,/data-caption-band/);
assert.match(css,/min-height:44px/);
assert.match(css,/grid-template-areas:'context context' 'media media' 'title favorite' 'speaker favorite' 'actions actions'/);
assert.match(css,/grid-area:media!important;position:relative!important;aspect-ratio:16\/9/);
assert.match(css,/grid-area:actions!important;display:grid/);
assert.match(css,/grid-auto-flow:row!important/,"legacy rail must not generate implicit horizontal columns");
assert.match(css,/grid-column:1!important;grid-row:auto!important/,"all mobile cards occupy the same column");
assert.match(css,/home-minimal[^\n]*:not\(\.viewer\)/);
assert.doesNotMatch(jsx,/className="latest-moment"/,"saved moments are intentionally excluded from home");
assert.match(jsx,/section className="moments"/,"saved moments remain in the player");
assert.match(jsx,/v\.id!==featured\?\.id/,"do not repeat the featured video in continue watching");
assert.match(jsx,/featuredResumeTime>0&&<button className="secondary" onClick=\{\(\)=>void openVideo\(featured,0\)\}/,"restart still seeks to zero");
assert.match(jsx,/featuredHasHistory\?tr\("Τελευταία προβολή","Last watched"\)/);
assert.match(css,/\.home-featured-context\{grid-area:context!important;font-size:14px/);
assert.match(css,/\.library-tools \.search input\{font-size:16px/);
assert.match(jsx,/className="home-card-actions"/,"mobile card keeps favorite and edit controls");
assert.match(jsx,/setFilter\("recent"\);setCategory\("all"\);setSearch\(""\)/,"view all reveals history without stale filters");
assert.match(jsx,/function FeaturedContent/);
assert.match(jsx,/function HomeLayoutFixture/);
assert.doesNotMatch(jsx,/Η διάρκεια υπολογίζεται…/);
assert.match(jsx,/className="caption-media-spacer"/,"fixed aspect media reserve exists in actual player");
assert.doesNotMatch(jsx,/className=\{\x60yt-pause-shield/,"pause must not mask actual video");
assert.match(css,/grid-area:1\/1!important;width:100%!important;height:auto!important;aspect-ratio:16\/9/);
assert.match(css,/grid-area:2\/1!important;position:relative/,"captions fit actual text height rather than covering picture");
assert.doesNotMatch(css,/--gt-caption-band:96px/);
assert.match(jsx,/onKeyDown=\{event=>event.stopPropagation\(\)\} onClick=\{event=>event.stopPropagation\(\)\}/,"keyboard range remains operable");
assert.match(jsx,/\.filter\(m=>m.videoId===selected.id\)\.sort\(\(a,b\)=>a.time-b.time\)/,"saved moments are shown chronologically");
console.log("Mobile viewer and moment draft regression checks passed");

import {subscribePlayerOrientation} from "../app/player-orientation.ts";
const landscape=new EventTarget();landscape.matches=false;
const fake=new EventTarget();fake.navigator={userAgent:"iPhone",platform:"iPhone",maxTouchPoints:5};
fake.matchMedia=query=>query.includes("orientation")?landscape:{matches:true};
const changes=[];
const detach=subscribePlayerOrientation(fake,value=>changes.push(value));
assert.deepEqual(changes,[false]);
landscape.matches=true;landscape.dispatchEvent(new Event("change"));
fake.dispatchEvent(new Event("resize"));
assert.deepEqual(changes,[false,true]);
landscape.matches=false;fake.dispatchEvent(new Event("orientationchange"));
assert.deepEqual(changes,[false,true,false]);
landscape.matches=true;fake.dispatchEvent(new Event("resize"));
assert.deepEqual(changes,[false,true,false,true]);
detach();landscape.matches=false;landscape.dispatchEvent(new Event("change"));
assert.deepEqual(changes,[false,true,false,true]);
const desktop=new EventTarget();desktop.navigator={userAgent:"Desktop",platform:"Linux",maxTouchPoints:0};
desktop.matchMedia=query=>query.includes("orientation")?{matches:true,addEventListener(){},removeEventListener(){}}:{matches:false};
const desktopChanges=[];subscribePlayerOrientation(desktop,value=>desktopChanges.push(value))();
assert.deepEqual(desktopChanges,[false]);
console.log("Orientation transitions, duplicate resize events, desktop exclusion and cleanup passed");

assert.match(jsx,/host\.replaceChildren\(mount\)/,"React host stays mounted while YouTube replaces its own child");
assert.match(jsx,/new window\.YT\.Player\(mount,/);
assert.match(jsx,/\{isPlaying&&<button className="video-tap-toggle"/,"paused YouTube must receive native play clicks");
assert.match(jsx,/const showPlayerCover=!playerReady\|\|playerLoadFailed/);
assert.match(jsx,/onAutoplayBlocked:/);
assert.match(jsx,/if\(linkPending\|\|!hydrated\)return/,"startup waits for the resolved route");
assert.match(css,/\.route-startup\{position:fixed;inset:0/,"fallback covers the footer");
assert.match(jsx,/className="app-header watch-header"/);
console.log("Startup and native player fallback regression checks passed");

assert.match(css,/\.video-frame>\.youtube-player-host iframe:not\(#_\):not\(#__\)\{pointer-events:auto!important\}/,"native iframe must override legacy pointer-events:none");

import { lockPlayerViewport } from "../app/player-orientation.ts";
{
  const w=new EventTarget(), visual=new EventTarget(), orientation=new EventTarget();
  const mq=Object.assign(new EventTarget(),{matches:false});
  const scheduled=new Map(),frames=new Map();
  let id=0;
  Object.assign(w,{
    navigator:fake.navigator,innerWidth:390,innerHeight:844,
    visualViewport:visual,screen:{orientation},matchMedia:()=>mq,
    requestAnimationFrame(fn){frames.set(++id,fn);return id;},
    cancelAnimationFrame(key){frames.delete(key);},
    setTimeout(fn){scheduled.set(++id,fn);return id;},
    clearTimeout(key){scheduled.delete(key);}
  });
  const flush=list=>{for(const [key,fn] of list){list.delete(key);fn();}};
  const turns=[];
  const stop=subscribePlayerOrientation(w,value=>turns.push(value));
  Object.assign(visual,{width:390,height:285,scale:1});
  visual.dispatchEvent(new Event("resize"));
  assert.deepEqual(turns,[false],"keyboard alone cannot trigger fullscreen");
  orientation.dispatchEvent(new Event("change"));
  Object.assign(w,{innerWidth:844,innerHeight:390});
  flush(frames);
  assert.deepEqual(turns,[false,true],"stale query at rotation, new viewport at paint");
  const props=new Map();
  const host={style:{setProperty:(key,val)=>props.set(key,val),removeProperty:key=>props.delete(key)}};
  const body={style:{overflow:"auto",position:"",top:"",left:"",width:""}};
  const root={style:{overflow:"",overscrollBehavior:"auto"}};
  const meta={content:"width=device-width, initial-scale=1, viewport-fit=auto"};
  const original=meta.content;
  let restored;
  Object.assign(w,{document:{body,documentElement:root,querySelector:()=>meta},scrollX:0,scrollY:132,scrollTo:opts=>{restored=opts;}});
  const unlock=lockPlayerViewport(w,host);
  assert.equal(meta.content,"width=device-width, initial-scale=1, viewport-fit=cover");
  assert.equal(props.size,0,"ignore the previous visual axis");
  Object.assign(visual,{width:844,height:328});
  visual.dispatchEvent(new Event("resize"));flush(frames);
  assert.equal(props.get("--gt-player-height"),"328px");
  assert.equal(body.style.top,"-132px");
  visual.height=390;visual.dispatchEvent(new Event("resize"));flush(frames);
  assert.equal(props.get("--gt-player-height"),"390px");
  assert.deepEqual(turns,[false,true],"toolbar resize cannot reopen after manual exit");
  w.dispatchEvent(new Event("orientationchange"));flush(frames);
  Object.assign(w,{innerWidth:390,innerHeight:844});
  flush(scheduled);
  assert.deepEqual(turns,[false,true,false],"late return to portrait even without a resize");
  unlock();
  assert.equal(meta.content,original);
  assert.equal(props.size,0);
  assert.equal(body.style.position,"");
  assert.equal(root.style.overscrollBehavior,"auto");
  assert.deepEqual(restored,{left:0,top:132,behavior:"instant"});
  for(const [innerWidth,innerHeight] of [[812,375],[375,812],[932,430],[430,932]]){
    Object.assign(w,{innerWidth,innerHeight});
    w.dispatchEvent(new Event("pageshow"));
  }
  assert.deepEqual(turns,[false,true,false,true,false,true,false]);
  stop();
  assert.equal(frames.size+scheduled.size,0);
  Object.assign(w,{innerWidth:844,innerHeight:390});
  visual.dispatchEvent(new Event("resize"));
  orientation.dispatchEvent(new Event("change"));
  assert.equal(turns.length,7);
}
assert.match(css,/height:var\(--gt-player-height,100dvh\)/);
assert.doesNotMatch(read("app/MobileUXFixesEnhancer.tsx"),/iPad\|iPhone\|iPod/);
console.log("Phone viewport changes, keyboard, rapid turns, scroll restore and listener cleanup passed");
assert.match(css,/\.pseudo-fullscreen \.custom-fullscreen:not\(#_\)\{color:#fff!important/,"exit icon stays white on a dark video in light mode");
assert.match(css,/\.pseudo-fullscreen \.player-seek-ui \.player-seek-bar:not\(#_\)\{[^}]*height:44px/);

import {bindMobileFullscreen} from "../app/player-orientation.ts";
function phone(mode="supported",initial="portrait-primary"){
  const w=new EventTarget(),axis=new EventTarget(),doc=new EventTarget(),mq=new EventTarget();
  let requests=0,exits=0,grant;
  const states=[];
  const setSize=landscape=>Object.assign(w,landscape?{innerWidth:844,innerHeight:390}:{innerWidth:390,innerHeight:844});
  setSize(initial.startsWith("landscape"));
  axis.type=initial;
  mq.matches=true;
  Object.assign(w,{screen:{orientation:axis},document:doc,matchMedia:()=>mq,
    navigator:{userAgent:mode==="unavailable"?"iPhone":"Android Mobile",maxTouchPoints:5,userActivation:{isActive:false}}});
  const native=element=>{doc.fullscreenElement=element;doc.dispatchEvent(new Event("fullscreenchange"));};
  doc.fullscreenEnabled=mode!=="unavailable";
  doc.exitFullscreen=async()=>{exits++;native(null);};
  const frame={isConnected:true,requestFullscreen:async options=>{
    requests++;
    assert.equal(options.navigationUI,"hide");
    if(mode==="reject")throw new Error("Permission denied");
    if(mode==="late")await new Promise(resolve=>{grant=resolve;});
    native(frame);
  }};
  const session=bindMobileFullscreen(w,frame,value=>states.push(value));
  const turn=(landscape,resizeFirst=false)=>{
    if(resizeFirst){setSize(landscape);w.dispatchEvent(new Event("resize"));}
    axis.type=landscape?"landscape-primary":"portrait-primary";
    axis.dispatchEvent(new Event("change"));
    setSize(landscape);
    w.dispatchEvent(new Event("resize"));
  };
  return {states,session,turn,w,native,doc,frame,grant:()=>grant(),counts:()=>[requests,exits]};
}
const settleNative=()=>new Promise(resolve=>setImmediate(resolve));
for(const mode of ["supported","reject","unavailable"]){
  const p=phone(mode);
  p.w.innerHeight=260;
  p.w.dispatchEvent(new Event("resize"));
  assert.deepEqual(p.states,[false],"portrait keyboard resize must not start native fullscreen");
  p.turn(true,true);
  await settleNative();
  assert.equal(p.states.at(-1),true,mode+" retains the complete frame including captions");
  assert.equal(p.doc.fullscreenElement,mode==="supported"?p.frame:undefined);
  p.w.dispatchEvent(new Event("resize"));
  p.w.screen.orientation.dispatchEvent(new Event("change"));
  assert.deepEqual(p.counts(),[mode==="unavailable"?0:1,0],"no retries on toolbar or duplicate events");
  p.turn(false);
  await settleNative();
  assert.equal(p.states.at(-1),false);
  assert.deepEqual(p.counts(),[mode==="unavailable"?0:1,mode==="supported"?1:0]);
  p.session.dispose();
  p.turn(true);
  assert.equal(p.states.at(-1),false);
}
{
  const p=phone();
  p.turn(true);
  await settleNative();
  p.native(null); // Android Back
  p.w.dispatchEvent(new Event("resize"));
  assert.equal(p.states.at(-1),false);
  p.turn(false);p.turn(true);
  await settleNative();
  assert.deepEqual(p.counts(),[2,0]);
  p.session.toggle();
  await settleNative();
  assert.equal(p.states.at(-1),false);
  assert.deepEqual(p.counts(),[2,1]);
  p.session.dispose();
}
for(const cancel of ["portrait","dispose"]){
  const p=phone("late");
  p.turn(true);
  if(cancel==="portrait")p.turn(false);else p.session.dispose();
  p.grant();
  await settleNative();
  assert.deepEqual(p.counts(),[1,1],"late grant must be released after "+cancel);
  assert.equal(p.doc.fullscreenElement,null);
  if(cancel==="portrait")p.session.dispose();
}
{
  const p=phone("supported","landscape-primary");
  assert.deepEqual(p.states,[true],"direct landscape visit fills available space");
  p.session.toggle();
  p.session.toggle();
  await settleNative();
  assert.equal(p.doc.fullscreenElement,p.frame,"explicit button requests native fullscreen");
  p.session.dispose();
  assert.deepEqual(p.counts(),[1,1]);
}
{
  const p=phone();
  const other={};
  p.native(other);p.turn(true);p.turn(false);p.session.dispose();
  assert.equal(p.doc.fullscreenElement,other);
  assert.deepEqual(p.counts(),[0,0],"leave another element's fullscreen session alone");
}
console.log("Native rotation, blocked requests, direct landscape, Android Back and late grants passed");

// A tap in portrait is a user gesture. Preserve its native session through the
// turn, including older WebKit implementations that only report a prefixed event.
for(const mode of ["supported","webkit","webkit-delayed","unavailable","reject"]){
  const p=phone(mode);
  const webkit=mode.startsWith("webkit");
  let enters=0,leaves=0;
  if(webkit){
    p.w.navigator.userAgent="iPhone";
    delete p.doc.fullscreenEnabled;
    delete p.doc.exitFullscreen;
    delete p.frame.requestFullscreen;
    p.frame.webkitRequestFullscreen=()=>{
      enters++;
      const activate=()=>{
        p.doc.webkitFullscreenElement=p.frame;
        p.doc.dispatchEvent(new Event("webkitfullscreenchange"));
      };
      if(mode==="webkit-delayed")setImmediate(activate);
      else activate();
    };
    p.doc.webkitExitFullscreen=()=>{
      leaves++;
      p.doc.webkitFullscreenElement=null;
      p.doc.dispatchEvent(new Event("webkitfullscreenchange"));
    };
  }
  p.session.toggle();
  if(webkit)assert.equal(enters,1,"call WebKit synchronously in the tap handler");
  await settleNative();
  assert.equal(p.states.at(-1),true);
  p.turn(true,true);
  await settleNative();
  assert.equal(p.states.at(-1),true,"stay expanded on landscape rotation");
  if(webkit){
    assert.equal(p.doc.webkitFullscreenElement,p.frame);
    assert.deepEqual([enters,leaves],[1,0],"rotation must not re-request or drop native presentation");
  }
  if(mode==="supported")assert.deepEqual(p.counts(),[1,0]);
  p.turn(false);
  await settleNative();
  assert.equal(p.states.at(-1),false);
  if(webkit)assert.deepEqual([enters,leaves],[1,1]);
  if(mode==="supported")assert.deepEqual(p.counts(),[1,1]);
  p.session.dispose();
}
console.log("Tap fullscreen before turning the phone: standard, WebKit and fallback paths passed");
{
  const p=phone("unavailable");
  p.w.navigator.userAgent="iPhone";
  let calls=0;
  p.frame.webkitRequestFullscreen=()=>{calls++;throw new Error("Disabled by Safari");};
  p.session.toggle();
  p.turn(true);
  await settleNative();
  assert.equal(calls,1,"do not replay a failed Safari tap on rotation");
  assert.equal(p.states.at(-1),true);
  p.turn(false);
  assert.equal(p.states.at(-1),false);
  p.session.dispose();
}
{
  const p=phone("unavailable");
  delete p.frame.requestFullscreen;
  p.frame.webkitRequestFullscreen=()=>{
    p.doc.webkitFullscreenElement=p.frame;
    p.doc.dispatchEvent(new Event("webkitfullscreenchange"));
  };
  p.session.toggle();
  await settleNative();
  p.turn(true);
  p.doc.webkitFullscreenElement=null;
  p.doc.dispatchEvent(new Event("webkitfullscreenchange"));
  assert.equal(p.states.at(-1),false,"system exit must clear the expanded layout too");
  p.session.dispose();
}
