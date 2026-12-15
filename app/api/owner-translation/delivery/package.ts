import { createHash } from "node:crypto";
import { parseManualSubtitleText } from "../../manual-captions/parser.ts";
import { numberTokensMatch } from "../../captions/numeric-integrity.ts";
import { reviewedTrack } from "../../subtitle-track.ts";

export const digest = (s: string) => createHash("sha256").update(s).digest("hex");
export const validId = (id: string) => /^[\w-]{11}$/.test(id);
export const limit = 3_900_000;

function field(value: unknown, max: number) {
  if (typeof value !== "string" || !value.trim() || value.length > max || /[<>\p{Cc}]/u.test(value))
    throw Error("metadata");
  return value.trim();
}

function strictSrt(input: unknown) {
  if (typeof input !== "string") throw Error("srt");
  const blocks = input.replace(/^\uFEFF/, "").trim().split(/\r?\n\s*\r?\n/);
  if (blocks.length < 3 || blocks.length > 15000) throw Error("count");
  const cues = parseManualSubtitleText(input);
  if (cues.length !== blocks.length) throw Error("dropped cues");
  const seconds = (t: string) => {
    const [h,m,s,ms] = t.split(/[:,]/).map(Number);
    return 3600*h+60*m+s+ms/1000;
  };
  blocks.forEach((block,i) => {
    const [n,range,...lines] = block.split(/\r?\n/);
    const match = /^(\d\d:[0-5]\d:[0-5]\d,\d{3}) --> (\d\d:[0-5]\d:[0-5]\d,\d{3})$/.exec(range);
    const cue = cues[i];
    if (!match || n !== String(i+1) || lines.join(" ").replace(/\s+/gu," ").trim() !== cue.text ||
        Math.abs(cue.start-seconds(match[1])) > .0001 || Math.abs(cue.start+cue.duration-seconds(match[2])) > .0001 ||
        (i && cues[i-1].start+cues[i-1].duration > cue.start+.0001)) throw Error("invalid block "+(i+1));
  });
  return cues;
}

/** Only an explicitly reviewed, source-timed bilingual pair. No inferred audio approval. */
export function prepareDelivery(raw: string, id: string, version: number) {
  if (!validId(id) || Buffer.byteLength(raw)>limit) throw Error("request");
  const data = JSON.parse(raw);
  if (data.videoId!==id || data.mode!=="manual-pro" || data.version!==version ||
      data.preview?.desktop!==true || data.preview?.mobile!==true || data.bilingualReview!=="approved")
    throw Error("review");
  const title=field(data.title,300), originalTitle=field(data.originalTitle,300);
  const channel=field(data.channel,160), duration=data.duration, category=field(data.category,32);
  if (!["Medical","Tech","Podcasts","Comedy","Education","Documentaries","Other"].includes(category) ||
      !Number.isInteger(duration) || duration<1 || duration>86400) throw Error("metadata");
  const english = strictSrt(data.en), greek = strictSrt(data.el);
  const last = greek[greek.length-1], end = last.start+last.duration;
  if (english.length!==greek.length || greek[0].start>Math.max(30,duration*.05) ||
      end<duration*.82 || end>duration+2) throw Error("coverage");
  const sample=greek.map(c=>c.text).join(" ");
  if ((sample.match(/\p{Script=Greek}/gu)?.length || 0) < .2*Math.max(1,sample.match(/\p{L}/gu)?.length || 0)) throw Error("language");
  const events = greek.map((cue,i)=>{
    const source=english[i];
    if (source.start!==cue.start || source.duration!==cue.duration || !numberTokensMatch(source.text,cue.text))
      throw Error("mismatch "+(i+1));
    return {...cue,sourceIndices:[i],timing:"source_cue"};
  });
  const track=reviewedTrack(english,greek,events,data.bilingualReview,field(data.note,1000),undefined,"owner_approved");
  const url="https://www.youtube.com/watch?v="+id;
  const video={id,url,originalVideoUrl:url,title,originalTitle,channel,duration,category,
    speakerName:field(data.speaker,120),speakerRole:"",tags:[],notes:"",description:field(data.description,650),
    favorite:false,lastPosition:0,progress:0,metadataVersion:6,creatorChapters:[],translationMode:"manual-pro"};
  const payload={videoId:id,transcriptVersion:version,status:"ready",progress:100,title,channel,duration,
    sourceLanguage:"en",cues:greek,subtitleTrack:track};
  return {video,payload,english};
}
