import { get, list } from "@vercel/blob";
import { readSubtitleArtifact, writeSubtitleArtifact } from "./subtitle-artifacts";
import { approvalLevelOf, publishableTrack, subtitleContentHash, subtitleTrackForPayload, type ReviewedSubtitleTrack } from "./subtitle-track";
import { legacySubtitleTrack, validateAuthoredEvents, type SubtitleEvent, type TimedCue } from "../subtitle-track";

export async function saveSubtitleDraft(videoId: string, source: TimedCue[], translation: TimedCue[], events?: SubtitleEvent[], audioEvidence?: unknown) {
  const sourceHash=subtitleContentHash(source),translationHash=subtitleContentHash(translation);
  if(audioEvidence && (audioEvidence as {sourceHash?:unknown}).sourceHash!==sourceHash)throw Error("Audio source changed");
  if(audioEvidence && !events)throw Error("Audio evidence requires authored events");
  const track=events?validateAuthoredEvents(events,translation,audioEvidence?{source,evidence:audioEvidence}:undefined):legacySubtitleTrack(translation);
  const path=`subtitle-review/v1/${videoId}/${sourceHash}/${translationHash}.json`;
  const draft={videoId,sourceHash,translationHash,source,translation,track,createdAt:new Date().toISOString()};
  await writeSubtitleArtifact(path,draft);
  await writeSubtitleArtifact(`subtitle-review/v1/${videoId}/pending.json`,{draftPath:path});
  return {draftPath:path,sourceHash,translationHash,audit:track.audit};
}

export async function pendingSubtitleDraft(videoId:string){
  const pointer=await readSubtitleDraft(`subtitle-review/v1/${videoId}/pending.json`) as {draftPath?:string}|null;
  if(!pointer?.draftPath?.startsWith(`subtitle-review/v1/${videoId}/`))return null;
  const draft=await readSubtitleDraft(pointer.draftPath) as {videoId:string;sourceHash:string;translationHash:string;source:TimedCue[];translation:TimedCue[];track:ReturnType<typeof legacySubtitleTrack>}|null;
  if(!draft||draft.videoId!==videoId||subtitleContentHash(draft.source)!==draft.sourceHash||subtitleContentHash(draft.translation)!==draft.translationHash)return null;
  return draft;
}

export async function saveReviewedTrack(videoId:string,track:ReviewedSubtitleTrack){
  await writeSubtitleArtifact(`subtitle-review/v1/${videoId}/${track.sourceHash}/${track.translationHash}.approved.json`,track);
}

export async function approvedSubtitleTrack(videoId:string,source:TimedCue[],translation:TimedCue[]){
  const candidate=await readSubtitleDraft(`subtitle-review/v1/${videoId}/${subtitleContentHash(source)}/${subtitleContentHash(translation)}.approved.json`).catch(()=>null);
  if(!candidate)return null;
  const track=subtitleTrackForPayload({cues:translation,englishCues:source,subtitleTrack:candidate});
  const reviewed=track as ReviewedSubtitleTrack;
  return publishableTrack(track,approvalLevelOf(reviewed.approvalLevel))?reviewed:null;
}

export async function readSubtitleDraft(path:string) {
  return readSubtitleArtifact(path, async legacyPath => {
    if (!process.env.BLOB_READ_WRITE_TOKEN && !(process.env.VERCEL_OIDC_TOKEN && process.env.BLOB_STORE_ID)) return null;
    let blob=await get(legacyPath,{access:"public",useCache:false}).catch(()=>null);
    if(!blob?.stream){const result=await list({prefix:legacyPath,limit:2});const match=result.blobs.find(item=>item.pathname===legacyPath);if(match)blob=await get(match.url,{access:"public",useCache:false});}
    return blob?.stream?await new Response(blob.stream).json():null;
  });
}

export { reviewedTrack } from "./subtitle-track";

export class SubtitleReviewRequired extends Error{
  constructor(public draft:Awaited<ReturnType<typeof saveSubtitleDraft>>){super(`Η μετάφραση κρατήθηκε ως προσχέδιο για έλεγχο. ${draft.audit.fastPages} εμφανίσεις διαβάζονται πολύ γρήγορα. Δεν αντικαταστάθηκε η δημοσιευμένη έκδοση.`);this.name="SubtitleReviewRequired";}
}

export async function requireReadableImport(videoId:string,source:TimedCue[],translation:TimedCue[]){
  const track=legacySubtitleTrack(translation);
  if(track.audit.readable)return track.audit;
  const approved=await approvedSubtitleTrack(videoId,source,translation);
  if(approved)return approved.audit;
  throw new SubtitleReviewRequired(await saveSubtitleDraft(videoId,source,translation));
}

