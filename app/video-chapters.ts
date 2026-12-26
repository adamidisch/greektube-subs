export type Chapter = { time: number; title: string; summary: string; comment?: string };

function greekText(value: unknown, min: number, max: number) {
  if (typeof value !== "string" || value.length > max * 2) return;
  const text = value.normalize("NFC").replace(/\s+/gu, " ").trim();
  if (text.length < min || text.length > max || !/\p{Script=Greek}/u.test(text)
    || /[<>\p{Cc}\p{Cf}]|https?:|www\./iu.test(text)) return;
  return text;
}

// The model can only refer to an existing slot in its own translated item.
// It cannot invent timestamps or change playback or subtitle boundaries.
export function chapterForSlot(proposal: unknown, startsMs: readonly number[]): Chapter | undefined {
  if (!proposal || typeof proposal !== "object") return;
  const { slot, title, summary } = proposal as Record<string, unknown>;
  if (typeof slot !== "number" || !Number.isInteger(slot) || slot < 1 || slot > startsMs.length) return;
  const start = startsMs[slot - 1];
  const heading = greekText(title, 4, 64);
  const description = greekText(summary, 10, 180);
  if (!Number.isFinite(start) || start < 0 || !heading || !description || heading === description) return;
  return { time: start / 1000, title: heading, summary: description };
}

export function automaticGuide(scopes: readonly {chapter?: Chapter}[], duration: number) {
  const chapters: Chapter[] = [];
  if (!Number.isFinite(duration) || duration <= 0) return chapters;
  const seen = new Set<string>();
  for (const {chapter} of scopes) {
    if (!chapter || chapter.time < 0 || !Number.isFinite(chapter.time) || chapter.time > duration - 10) continue;
    if (chapters.length && chapter.time - chapters[chapters.length - 1].time < 30) continue;
    const key = chapter.title.toLocaleLowerCase("el").normalize("NFD").replace(/[^\p{L}\p{N}]/gu, "");
    if (seen.has(key)) continue;
    seen.add(key);
    chapters.push(chapter);
  }
  return chapters;
}

export function chooseGuide(creator: Chapter[], editorial: Chapter[], automatic: Chapter[]) {
  for (const [source, list] of [["creator",creator], ["editorial",editorial], ["automatic",automatic]] as const) {
    if (!Array.isArray(list)) continue;
    const items = list.filter(item => item && Number.isFinite(item.time) && item.time >= 0
      && typeof item.title === "string" && item.title.trim().length >= 2).sort((a,b) => a.time - b.time);
    if (items.length) return {source, items};
  }
  return {source:"none" as const, items:[] as Chapter[]};
}
