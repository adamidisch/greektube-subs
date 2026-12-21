import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read=(path)=>readFileSync(new URL("../"+path,import.meta.url),"utf8");
const jsx=read("app/GreekTubePlayer.tsx");
const css=read("app/player-design-v7-30-0.css");
const layout=read("app/layout.tsx");
const pkg=JSON.parse(read("package.json"));

assert.match(jsx,/className="gtp-controls"/,"current controls wrapper must exist");
for(const name of ["gtp-play","gtp-skip","gtp-speed","gtp-moment","gtp-pin","gtp-volume-toggle","gtp-transcript","gtp-fullscreen","gtp-cc"]){assert.match(jsx,new RegExp(name),"target "+name+" must be in player markup");}
assert.match(css,/\.gtp-play\{[^}]*width:52px/,"desktop play button 52px");
assert.match(css,/@media \(max-width:720px\)/,"phone layout must exist");
assert.match(css,/grid-template-columns:repeat\(4,minmax\(0,1fr\)\)/,"phone tools are a 4-tile grid");
assert.match(layout,/import "\.\/player-design-v7-30-0\.css";/,"new player design stylesheet must be imported");
assert.doesNotMatch(layout,/import "\.\/player-controls-compact-v7-12-1\.css";/,"obsolete mismatched rules must not load");
assert.match(jsx,/<h1 className="player-greek-title">\{appTitle\(selected\)\}<\/h1>/,"preserve main video title");
assert.doesNotMatch(jsx,/className="paused-video-title"/,"do not show duplicate title over video");
const [major,minor,patch]=pkg.version.split(".").map(Number);
assert.ok(major>7||(major===7&&(minor>12||(minor===12&&patch>=2))),"keep v7.12.2 player control fix in newer releases");
console.log("player gts31 compact controls, correct selectors and single title checks passed");

import {timelineSeconds,timelineDuration} from "../app/player-timeline.ts";
const timelineCss=read("app/mobile-viewer-v7-46-0.css");
assert.equal(timelineDuration(1246,1238,1260),1246,"actual media duration wins");
assert.equal(timelineDuration(0,1238,1246),1246);
assert.equal(timelineSeconds(56,56,1025,1246),0);
assert.equal(timelineSeconds(1081,56,1025,1246),1246);
assert.equal(timelineSeconds(568.5,56,1025,1246),623);
assert.equal(timelineSeconds(56+1025*869/1246,56,1025,1246),869);
assert.equal(timelineSeconds(56+1025*420/1246,56,1025,1246),420);
assert.equal(timelineSeconds(-80,56,1025,1246),0);
assert.equal(timelineSeconds(1500,56,1025,1246),1246);
assert.equal(timelineSeconds(100,56,0,1246),null);
assert.equal(timelineSeconds(NaN,56,100,1246),null);
assert.match(timelineCss,/data-timeline="active".*data-timeline="idle".*focus-visible/);
assert.match(jsx,/onPointerUp=\{event=>finishDrag\(event.pointerId,pointerTime\(event,seekDuration\)\)\}/);
assert.doesNotMatch(jsx,/scrubSeekAt/);
console.log("Timeline hit geometry, playback duration, drag commit and keyboard visibility passed");
