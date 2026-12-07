"use client";

import { useMemo, useState, type ReactNode } from "react";

/** One point the automatic run held back, as saved by the server (display-level checks carry index and greek). */
export type ReviewPoint = { start: number; end: number; english: string; issue: string; index?: number; label?: string; reason?: string; greek?: string };
type Group = { index: number; start: number; end: number; english: string; greek: string; labels: string[]; reasons: string[] };
type Mark = { kind: "ok" | "edited"; text?: string };

export const isReviewable = (issues?: ReviewPoint[]) => Boolean(issues?.length) && issues!.every(point => Number.isInteger(point.index) && typeof point.greek === "string");

const clock = (seconds: number) => {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, r = s % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}` : `${m}:${String(r).padStart(2, "0")}`;
};
const points = (count: number) => count === 1 ? "1 σημείο" : `${count} σημεία`;
const length = (text: string) => Array.from(text.replace(/\s+/gu, " ").trim()).length;
/** Same limit as the correction of a published subtitle: 17 characters per second, at most 84. */
const limit = (group: Group) => Math.min(84, Math.floor(Math.max(0, group.end - group.start) * 17));
const readable = (message: unknown) => typeof message === "string" && /[Ͱ-Ͽ]/u.test(message) ? message : "";

function groupPoints(issues: ReviewPoint[]): Group[] {
  const groups = new Map<number, Group>();
  for (const point of issues) {
    const found = groups.get(point.index!);
    const label = point.label || "Σημείο ελέγχου", reason = point.reason || point.issue;
    if (!found) groups.set(point.index!, { index: point.index!, start: point.start, end: point.end, english: point.english, greek: point.greek!, labels: [label], reasons: [reason] });
    else { if (!found.labels.includes(label)) found.labels.push(label); if (!found.reasons.includes(reason)) found.reasons.push(reason); }
  }
  return [...groups.values()].sort((a, b) => a.start - b.start);
}

const Icon = ({ children }: { children: ReactNode }) =>
  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>;
const PlayIcon = () => <Icon><path d="M8 6l10 6-10 6z" /></Icon>;
const CheckIcon = () => <Icon><path d="M5 12.5l4.5 4.5L19 7.5" /></Icon>;
const PencilIcon = () => <Icon><path d="M4 20l1-4L16.5 4.5l3 3L8 19z" /><path d="M14 7l3 3" /></Icon>;
const UploadIcon = () => <Icon><path d="M12 16V5M7.5 9.5L12 5l4.5 4.5M5 19h14" /></Icon>;

/** Moves the player of the open video to the point; opens YouTube at that time when no player shows this video. */
function play(videoId: string, start: number) {
  const seconds = Math.max(0, start - 1);
  const handled = !window.dispatchEvent(new CustomEvent("greektube:seek", { cancelable: true, detail: { seconds, videoId } }));
  if (!handled) window.open(`https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}&t=${Math.floor(seconds)}s`, "_blank", "noopener,noreferrer");
}

/** The «Ύποπτα» screen: every held point with its English and Greek line, a check or a correction, then one publication. */
export default function SuspectsReview({ videoId, issues, onPublished }: { videoId: string; issues: ReviewPoint[]; onPublished: () => void }) {
  const groups = useMemo(() => groupPoints(issues), [issues]);
  const storeKey = `greektube-suspects:${videoId}:${groups.map(group => `${group.index}.${group.start}`).join("|").slice(0, 400)}`;
  // Rendered only after the run was fetched in the browser, so the saved marks can be read at once.
  const [marks, setMarks] = useState<Record<number, Mark>>(() => {
    try { const saved = JSON.parse(localStorage.getItem(storeKey) || "{}") as Record<number, Mark>; return saved && typeof saved === "object" ? saved : {}; } catch { return {}; }
  });
  const [editing, setEditing] = useState<number | null>(null);
  const [draft, setDraft] = useState("");
  const [fieldError, setFieldError] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [done, setDone] = useState(false);

  const remember = (next: Record<number, Mark>) => { setMarks(next); try { localStorage.setItem(storeKey, JSON.stringify(next)); } catch { /* light convenience only */ } };

  const checked = groups.filter(group => marks[group.index]).length, open = groups.length - checked;
  const startEdit = (group: Group) => { setEditing(group.index); setDraft(marks[group.index]?.text ?? group.greek); setFieldError(""); setMessage(""); };
  const save = (group: Group) => {
    const text = draft.replace(/\s+/gu, " ").trim(), most = limit(group);
    if (!text) { setFieldError("Γράψε το κείμενο του υποτίτλου."); return; }
    if (length(text) > most) { setFieldError(`Πολύ μεγάλο για τον χρόνο του: έως ${most} χαρακτήρες.`); return; }
    remember({ ...marks, [group.index]: text === group.greek ? { kind: "ok" } : { kind: "edited", text } });
    setEditing(null); setFieldError("");
  };
  const undo = (group: Group) => { const next = { ...marks }; delete next[group.index]; remember(next); };

  async function publish() {
    if (editing !== null) { setMessage("Αποθήκευσε ή άκυρωσε τη διόρθωση που είναι ανοιχτή."); return; }
    if (open) { setMessage(`Έλεγξε ακόμη ${points(open)}.`); return; }
    setBusy(true); setMessage("");
    const edits = groups.flatMap(group => marks[group.index]?.kind === "edited" ? [{ cueIndex: group.index, text: marks[group.index].text!, expectedText: group.greek }] : []);
    const post = async (path: string, extra: Record<string, unknown>) => {
      const response = await fetch(path, { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ videoId, ...(edits.length ? { edits } : {}), ...extra }) });
      return { ok: response.ok, data: await response.json().catch(() => ({})) as { error?: unknown; digest?: string; publication?: { ok?: boolean; problem?: unknown } } };
    };
    const fail = (text: string) => { setMessage(text || "Η δημοσίευση δεν ολοκληρώθηκε. Δοκίμασε ξανά."); setBusy(false); };
    try {
      const check = await post("/api/auto-subtitles/check", {});
      if (!check.ok) return fail(readable(check.data.error));
      if (!check.data.publication?.ok) return fail(readable(check.data.publication?.problem));
      if (typeof check.data.digest !== "string") return fail("");
      const applied = await post("/api/auto-subtitles/apply", { digest: check.data.digest });
      if (!applied.ok) return fail(readable(applied.data.error));
      try { localStorage.removeItem(storeKey); } catch { /* nothing stored */ }
      setDone(true); setBusy(false); setMessage("Δημοσιεύτηκε.");
      onPublished();
    } catch { fail(""); }
  }

  const title = open ? `${points(open)} για έλεγχο` : "Όλα ελέγχθηκαν";
  const timeButton = (group: Group) =>
    <button type="button" className="ysr-time" aria-label={`Αναπαραγωγή από ${clock(group.start)}`} onClick={() => play(videoId, group.start)}><PlayIcon />{clock(group.start)}</button>;

  return <section className="ysr" aria-label="Ύποπτα σημεία">
    <h3 className="ysr-title">{title}</h3>
    <p className="ysr-sub">{open ? "Η δημοσίευση ανοίγει όταν ελεγχθούν όλα." : "Δημοσίευσε για να ανέβουν οι υπότιτλοι."}</p>
    <div className="ysr-count"><span>Ελεγμένα</span><span>{checked} από {groups.length}</span></div>
    <div className="ysr-bar" role="progressbar" aria-label="Ελεγμένα σημεία" aria-valuemin={0} aria-valuemax={groups.length} aria-valuenow={checked}><span style={{ width: `${groups.length ? (checked / groups.length) * 100 : 0}%` }} /></div>
    <ol className="ysr-list">
      {groups.map(group => {
        const mark = marks[group.index], isEditing = editing === group.index, most = limit(group), count = length(draft);
        if (mark && !isEditing) return <li key={group.index} className="ysr-card done">
          <span className="ysr-ok"><CheckIcon /></span>{timeButton(group)}<span className="ysr-state">{mark.kind === "edited" ? "Διορθώθηκε" : "Εντάξει"}</span>
          <button type="button" className="ysr-btn q ysr-undo" disabled={busy || done} onClick={() => undo(group)}>Αναίρεση</button>
        </li>;
        return <li key={group.index} className={`ysr-card${isEditing ? " editing" : ""}`}>
          <div className="ysr-row">{timeButton(group)}{group.labels.map(label => <span key={label} className="ysr-tag">{label}</span>)}</div>
          <p className="ysr-en" lang="en">{group.english}</p>
          {isEditing
            ? <>
                <textarea className="ysr-field" aria-label="Ελληνικός υπότιτλος" lang="el" rows={3} value={draft} autoFocus
                  onChange={event => { setDraft(event.target.value); setFieldError(""); }}
                  onKeyDown={event => { if (event.key === "Escape") { setEditing(null); setFieldError(""); } else if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) { event.preventDefault(); save(group); } }} />
                <p className={`ysr-cnt${count > most ? " over" : ""}`}>{count} / {most}</p>
                {fieldError && <p className="ysr-err" role="alert">{fieldError}</p>}
              </>
            : <p className="ysr-gr" lang="el">{group.greek}</p>}
          {group.reasons.map(reason => <p key={reason} className="ysr-why">{reason}</p>)}
          {isEditing
            ? <div className="ysr-acts">
                <button type="button" className="ysr-btn" onClick={() => save(group)}><CheckIcon />Αποθήκευση</button>
                <button type="button" className="ysr-btn q" onClick={() => { setEditing(null); setFieldError(""); }}>Άκυρο</button>
              </div>
            : <div className="ysr-acts">
                <button type="button" className="ysr-btn" disabled={busy || done} onClick={() => remember({ ...marks, [group.index]: { kind: "ok" } })}><CheckIcon />Εντάξει</button>
                <button type="button" className="ysr-btn" disabled={busy || done} onClick={() => startEdit(group)}><PencilIcon />Διόρθωση</button>
              </div>}
        </li>;
      })}
    </ol>
    <button type="button" className="ysr-btn p" disabled={busy || done} onClick={() => void publish()}><UploadIcon />{busy ? "Δημοσίευση…" : "Δημοσίευση"}</button>
    <p className="ysr-msg" role="status" aria-live="polite">{message}</p>
  </section>;
}
