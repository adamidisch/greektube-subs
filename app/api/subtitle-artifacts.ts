import { removedVideo } from "./removed-video";
import { database } from "@/db/postgres";
import { createSubtitleArtifactStore } from "./subtitle-artifact-store";

// Private Neon data. No credentials in the client and no Blob writes.
// Old object names remain valid keys so old manifests and review pointers keep working.
const artifacts = createSubtitleArtifactStore(
  async (sql, params) => await database().query(sql, params ?? []) as Record<string, unknown>[],
  () => process.env.VERCEL_ENV !== "preview",
);
export const readSubtitleArtifact:typeof artifacts.read = (path,legacy)=>artifacts.read(path,legacy?async key=>{
  const parts=key.split("/");
  const id=parts[0]==="transcripts"?parts[3].split(".")[0]:parts[2];
  return await removedVideo(id)?null:legacy(key);
}:undefined);
export const writeSubtitleArtifact = artifacts.write;

