import assert from "node:assert/strict";
import { chapterForSlot, automaticGuide, chooseGuide } from "../app/video-chapters.ts";

const good = { slot:2, time:888, title:"  Πώς αλλάζει η πόλη  ", summary:"Η συζήτηση αφορά τις αλλαγές στην πόλη." };
const point = chapterForSlot(good,[0,26125]);
assert.deepEqual(point,{ time:26.125,title:good.title.trim(),summary:good.summary });
for (const patch of [{slot:0},{slot:1.5},{slot:3},{slot:"1"},{title:"URL https://example.com"},
  {title:"<b>Πόλη</b>"},{title:"α".repeat(65)},{summary:"English only"},{summary:null}]) {
  assert.equal(chapterForSlot({...good,...patch},[0,26]),undefined);
}
assert.equal(chapterForSlot(good,[0,NaN]),undefined);
const scoped = [point,{...point,time:35,title:"Οι κάτοικοι"},{...point,time:97},
  {...point,time:121,title:"Ο πολιτισμός"},{...point,time:159,title:"Η μουσική"}].map(chapter=>({chapter}));
const auto = automaticGuide([{},...scoped],165);
assert.deepEqual(auto.map(p=>p.time),[26.125,121]);
assert.deepEqual(automaticGuide([],165),[]);
const manual = [26,70,121,246,293,426].map(time=>({...point,time}));
const creator = [{...point,time:0}];
assert.equal(chooseGuide(creator,manual,auto).source,"creator");
assert.deepEqual(chooseGuide([],manual,auto).items,manual);
assert.deepEqual(chooseGuide([],[],auto),{source:"automatic",items:auto});
assert.equal(chooseGuide([],[],[]).source,"none");
console.log("Chapter timing, content, spacing, precedence and all six editorial markers passed.");
