import { database } from "@/db/postgres";
import { createSubtitleArtifactStore } from "./subtitle-artifact-store";

// Private Neon data. No credentials in the client and no Blob writes.
// Old object names remain valid keys so old manifests and review pointers keep working.
const artifacts = createSubtitleArtifactStore(
  async (sql, params) => await database().query(sql, params ?? []) as Record<string, unknown>[],
  () => process.env.VERCEL_ENV !== "preview",
);
export const readSubtitleArtifact = artifacts.read;
export const writeSubtitleArtifact = artifacts.write;

