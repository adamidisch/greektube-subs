// Revisions that failed quality checks remain preserved for review, but cannot be served or restored.
// 22 Dec 2026: Gominak legacy cache was inadvertently published by a viewer GET.
// A new, explicitly validated revision with a different hash is not blocked.
const held = new Set([
  "74a3a9bf120355f276da0594b98f269358ecbad5a92615e5126b4f1927612d07",
  "7278f82d0a7116e8cee95258d678132e1ba8fe3ed9c216ef954a040b58120dbd",
  "2a43efd3d7a1bf101b6204a9a7a0c22d4cd8f7adedcd046973c6836134f85ffd",
]);
export function legacyPublicationHeld(videoId: string, version: number) {
  return videoId === "BbGv7GTbRN8" && version === 12;
}
export function publicationHeld(videoId: string, version: number, contentHash: string) {
  return legacyPublicationHeld(videoId, version) && held.has(contentHash);
}
