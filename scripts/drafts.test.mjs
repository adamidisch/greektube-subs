// Run with: npm run test:drafts  (temporary local PostgreSQL, no production credentials, no AI provider)
import assert from 'node:assert/strict';
import fs from 'node:fs';
import pg from 'pg';
import { codeFindings, numbersAgree, politePlural } from '../app/api/drafts/checks.ts';
import { answerQuestions, capFor, newDraft, openFindings, questionsFrom, runDraftStep, speechOf } from '../app/api/drafts/engine.ts';
import { TaskError } from '../app/api/drafts/foundation.ts';
import { buildDraft, ownerAction, startDraft, viewDraft } from '../app/api/drafts/owner.ts';
import { applyFixes, choose, groupPhrases, speechUnits } from '../app/api/drafts/phrases.ts';
import { rowsOf } from '../app/api/drafts/prompts.ts';
import { createDraftStore } from '../app/api/drafts/store.ts';

const forbidden = Object.keys(process.env).filter(k => /DATABASE|POSTGRES|PGHOST|PGPASSWORD|NEON|FOUNDATION|DEEPSEEK|BLOB/u.test(k) && k !== 'TEST_DATABASE_URL');
assert.deepEqual(forbidden, [], 'no production credentials');
const url = new URL(process.env.TEST_DATABASE_URL);
assert.equal(url.hostname, '127.0.0.1');
globalThis.fetch = () => { throw Error('network is closed in this test'); };
const client = new pg.Client({ connectionString: url.href });
await client.connect();
const sql = async (text, params = []) => (await client.query(text, params)).rows;
const store = createDraftStore(sql);

const full = JSON.parse(fs.readFileSync(new URL('../public/previews/xYB6uYyRjCA-words.json', import.meta.url), 'utf8'));
const SECONDS = 420;
let videoCount = 0;
const newCapture = () => ({ ...full, videoId: `TESTVIDEO${String(++videoCount).padStart(2, '0')}`, title: 'Test', channel: 'Channel', events: full.events.filter(e => e[0] < SECONDS * 1000) });

/* ---- pure parts ---- */
{
  const { tokens, units, turns } = speechOf(full), phrases = groupPhrases(units, turns);
  let next = 0;
  for (const p of phrases) { assert.equal(p.t[0], next); next = p.t[1] + 1; assert.ok(p.e - p.s >= 1000 && p.e - p.s <= 7000, `${p.n}: ${p.e - p.s} ms`); assert.ok(p.target <= p.max && p.max <= 84); }
  assert.equal(next, tokens.length, 'every spoken word belongs to exactly one subtitle');
  assert.ok(turns.length > 10, 'speaker marks are read');
  assert.ok(!phrases.some(p => p.en.includes('>>')), 'speaker marks are not speech');
  const starts = new Set(phrases.map(p => p.s)), joined = turns.filter(ms => !starts.has(ms)).length;
  assert.equal(joined, phrases.filter(p => p.speakers).length);
  assert.ok(joined <= turns.length * .1, `speakers stay apart (${joined} of ${turns.length} joined)`);
  assert.deepEqual(speechUnits(tokens).at(-1).t[1], tokens.length - 1);
}
assert.deepEqual(applyFixes([{ startMs: 0, text: 'a' }, { startMs: 100, text: 'glip' }, { startMs: 200, text: 'ones' }, { startMs: 400, text: 'b' }], [{ from: 1, to: 2, text: 'GLP-1 drugs today' }]).map(w => [w.startMs, w.text]),
  [[0, 'a'], [100, 'GLP-1'], [200, 'drugs'], [300, 'today'], [400, 'b']]);
assert.equal(choose({ target: 10, max: 12 }, ['μία πολύ μεγάλη πρόταση', 'δώδεκα γράμ', 'λίγα']), 'δώδεκα γράμ');
assert.equal(choose({ target: 5, max: 6 }, ['πολύ μεγάλο κείμενο', '', null]), null, 'nothing that is too long is taken');
assert.ok(politePlural('Κόψτε το ψωμί') && politePlural('Μπορείτε') && !politePlural('Είμαστε εδώ και χρειαζόμαστε χρόνο') && !politePlural('Ώστε ποτέ, ούτε τότε, είτε κάποτε πέντε'));
assert.ok(numbersAgree('in the 1950s and the 1960s', "τη δεκαετία του '50, του '60") && !numbersAgree('in the 1950s', "τη δεκαετία του '60"));
// Only ids that were asked for, once each, also from an answer that was cut.
assert.deepEqual(rowsOf('{"items":[["p1","α"],["p9","β"],["p1","γ"],["p2","δ"]]}', 'items', [1, 2]), [[1, 'α'], [2, 'δ']]);
assert.deepEqual(rowsOf('{"items":[["p1","α \\"β\\""],["p2","γ"],["p3","δ', 'items', [1, 2, 3]), [[1, 'α "β"'], [2, 'γ']]);
{
  const phrase = { n: 1, s: 0, e: 2000, t: [0, 1], en: 'Take 5 grams, says Bravman', target: 31, max: 34 };
  const cats = text => codeFindings([phrase], [text]).map(f => f.category);
  assert.deepEqual(cats('Πάρε 5 γρ., λέει ο Bravman'), []);
  assert.deepEqual(cats('Πάρε 50 γρ., λέει ο Bravman'), ['number']);
  assert.deepEqual(cats('Πάρε 5 γρ., λέει ο Blanchard'), ['name']);
  assert.deepEqual(cats('Πάρε 5 γραμμάρια κάθε μέρα, λέει ο Bravman'), ['length']);
}

/* ---- fake Platform Foundation ---- */
const COST = { english: .012, translate: .02, shorten: .01, review: .006, repair: .02 };
const itemsOf = prompt => prompt.split('\n').filter(l => /^\{"id":"p\d+"/u.test(l)).map(l => JSON.parse(l));
const WORDS = ['λόγια', 'νερό', 'φως', 'δρόμος', 'πόρτα', 'βιβλίο', 'θάλασσα', 'ήλιος'];
function greek(en, max, seed = 0) {
  const digits = en.match(/\S*\d\S*/gu)?.map(n => n.replace(/[.,?!]$/u, '')).join(' ') ?? '';
  let text = digits || WORDS[seed % 8], i = seed;
  while (text.length + 9 < max) text += ` ${WORDS[++i % 8]}`;
  return text;
}
function provider(options = {}) {
  const log = [], paid = new Map();
  const call = async (role, prompt, budget) => {
    const n = log.push({ role, prompt });
    assert.ok(budget > 0);
    if (options.fail?.(role, n)) throw options.fail(role, n);
    paid.set(role + prompt, (paid.get(role + prompt) ?? 0) + 1);
    const items = itemsOf(prompt), done = (text, finish = 'stop') => ({ text, finish, costUsd: options.cost?.[role] ?? COST[role], model: 'fake' });
    if (role === 'english') return done(JSON.stringify({ topic: 'Fatigue', speakers: 'Dr. Myhill, a woman, and a host', glossary: [{ en: 'thyroid', el: 'θυρεοειδής' }], turns: [], broken: options.broken?.(prompt) ?? [] }));
    if (role === 'translate') {
      // Every fifth text is too long, one is missing the first time.
      const rows = items.filter(i => !(options.skip && log.filter(l => l.role === 'translate').length === 1 && i.id === 'p7')).map((i, k) => [i.id, greek(i.en, k % 5 ? i.max : i.max * 1.6, k)]);
      const text = JSON.stringify({ items: rows });
      return options.cut && log.filter(l => l.role === 'translate').length === 1 ? done(text.slice(0, text.length * .6), 'length') : done(text);
    }
    if (role === 'shorten') return done(JSON.stringify({ items: items.map((i, k) => [i.id, greek(i.en, i.max * 1.4, k + 1), greek(i.en, i.max, k + 1), greek(i.en, i.max * .6, k + 1)]) }));
    if (role === 'review') {
      const judged = items.filter(i => i.judge), first = !log.slice(0, -1).some(l => l.role === 'review' && l.prompt.includes(`"id":"${judged[0]?.id}","judge"`));
      return done(JSON.stringify({ v: judged.map((i, k) => first && k === 3 ? [i.id, 'hedge', 'major', 'Χάθηκε το «I think».'] : first && k === 5 ? [i.id, 'greek', 'minor', 'Αφύσικο.']
        : options.stubborn && i.id === 'p2' ? [i.id, 'wrong', 'major', 'Άλλο νόημα.'] : [i.id, 'ok']) }));
    }
    assert.ok(items.length <= 10, 'at most 10 phrases for the expensive model');
    assert.ok(items.every(i => /^(hedge|lost|wrong|name|number):/u.test(i.problem)), 'only meaning reaches the expensive model');
    return done(JSON.stringify({ items: items.map((i, k) => [i.id, `σωστό ${greek(i.en, i.max - 6, k)}`, `σωστό ${greek(i.en, i.max * .6, k)}`]) }));
  };
  return { call, log, paid };
}
const published = [];
const owner = { store, publish: async (state, built) => { published.push({ state, built }); return true; } };
async function drive(videoId, call, extra = {}) {
  for (let i = 0; i < 200; i++) { const r = await runDraftStep({ store, call, ...extra }, videoId); if (r.next === 'stop') return { ...r, steps: i + 1 }; }
  throw Error('did not stop');
}
const dbCost = async id => Number((await sql('SELECT COALESCE(SUM(cost_micro),0) AS c FROM subtitle_draft_calls WHERE video_id=$1', [id]))[0].c) / 1e6;
const state = async id => (await store.read(id)).state;

/* ---- 1. broken English is a question before any translation ---- */
const one = newCapture(), broken = prompt => {
  const line = prompt.split('\n').find(l => /^u\d+ .*wired/u.test(l));
  return [{ id: line.split(' ')[0], heard: 'wired but tired', why: 'Δεν βγάζει νόημα εδώ.', options: ['wired and tired'] }, { id: 'u999999', heard: 'x' }];
};
const P1 = provider({ broken });
{
  assert.equal((await startDraft(store, one)).created, true);
  assert.equal((await startDraft(store, one)).created, false, 'a second start opens no second job');
  assert.equal((await drive(one.videoId, P1.call)).status, 'questions');
  assert.deepEqual(P1.log.map(l => l.role), ['english'], 'nothing was translated');
  let s = await state(one.videoId);
  assert.equal(s.questions.length, 1); assert.equal(s.questions[0].heard, 'wired but tired'); assert.equal(s.phrases, undefined);
  await assert.rejects(ownerAction(owner, one.videoId, { action: 'approve', digest: 'x' }), /δεν είναι έτοιμο/u);
  assert.equal((await ownerAction(owner, one.videoId, { action: 'answer', answers: {} })).work, false, 'an open question keeps the job closed');
  await assert.rejects(ownerAction(owner, one.videoId, { action: 'answer', answers: { [s.questions[0].id]: { kind: 'fix', text: '  ' } } }));
  assert.equal((await ownerAction(owner, one.videoId, { action: 'answer', answers: { [s.questions[0].id]: { kind: 'fix', text: 'wired and exhausted' } } })).work, true);
  s = await state(one.videoId);
  assert.ok(s.phrases.some(p => /wired and exhausted/u.test(p.en)) && !s.phrases.some(p => /wired but tired/u.test(p.en)), 'the answer is in the English');
}

/* ---- 2. an interruption anywhere, then a resume, pays for nothing twice ---- */
assert.equal((await drive(one.videoId, P1.call)).status, 'draft');
const baseline = P1.log.length, baseText = (await state(one.videoId)).el;
assert.ok(new Set(P1.log.map(l => l.role)).size === 5, 'all roles were used');
{
  for (let stop = 1; stop <= baseline; stop++) for (const where of ['time', 'afterAnswer']) {
    const capture = newCapture(), P = provider({ broken });
    await startDraft(store, capture);
    let killed = false, dead = false;
    // afterAnswer: the paid answer is saved, then the server dies before the draft is saved.
    const flaky = { ...store, save: async (...a) => { if (dead || (where === 'afterAnswer' && !killed && P.log.length === stop)) { killed = dead = true; throw Error('server died'); } return store.save(...a); } };
    let clock = 0; const now = () => clock;
    const timed = async (...a) => { const r = await P.call(...a); if (where === 'time' && P.log.length === stop) clock += 1e9; return r; };
    const go = async () => { for (let i = 0; i < 300; i++) {
      const r = await runDraftStep({ store: flaky, call: timed, now, stepMs: 1000 }, capture.videoId).catch(e => { assert.match(e.message, /server died/u); return null; });
      if (!r) { dead = false; assert.equal((await runDraftStep({ store, call: P.call }, capture.videoId)).next, 'wait', 'the lease keeps a second worker out'); await sql("UPDATE subtitle_drafts SET lease_until = now() - interval '1 second' WHERE video_id=$1", [capture.videoId]); continue; }
      if (r.next === 'stop') return r.status;
    } };
    let status = await go();
    if (status === 'questions') { const q = (await state(capture.videoId)).questions[0]; await ownerAction(owner, capture.videoId, { action: 'answer', answers: { [q.id]: { kind: 'fix', text: 'wired and exhausted' } } }); status = await go(); }
    assert.equal(status, 'draft', `${where} ${stop}`);
    assert.equal(P.log.length, baseline, `${where} ${stop}: no extra call`);
    assert.ok([...P.paid.values()].every(n => n === 1), `${where} ${stop}: nothing paid twice`);
    assert.deepEqual((await state(capture.videoId)).el, baseText, 'same result');
    const expected = P.log.reduce((sum, l) => sum + COST[l.role], 0);
    assert.ok(Math.abs(await dbCost(capture.videoId) - expected) < 1e-6, 'the ledger matches the real charges');
  }
}

/* ---- 3. the draft: reading speed, findings, owner's approval ---- */
{
  let s = await state(one.videoId);
  const view = viewDraft(s);
  for (const p of view.phrases) if (p.greek.length / (p.end - p.start) > 17 || !p.greek) assert.ok(view.findings.some(f => f.n === p.n && f.severity === 'major'), `phrase ${p.n} is fast without a mark`);
  for (const f of [...view.findings, ...view.corrected]) assert.ok(f.english && typeof f.greek === 'string' && f.category && ['major', 'minor'].includes(f.severity) && f.note);
  assert.ok(view.corrected.some(f => f.category === 'hedge' && f.now !== f.greek), 'a repaired finding keeps the text before and after');
  assert.equal(published.length, 0, 'nothing was published on its own');
  assert.equal(view.blocking, 0, JSON.stringify(view.findings.slice(0, 5)));

  const target = view.phrases[4];
  await assert.rejects(ownerAction(owner, one.videoId, { action: 'edit', n: 5, text: 'ω'.repeat(target.max + 1), expected: target.greek }), /Πολύ μεγάλο/u);
  await assert.rejects(ownerAction(owner, one.videoId, { action: 'edit', n: 5, text: 'νέο', expected: 'άλλο' }), /άλλαξε/u);
  await ownerAction(owner, one.videoId, { action: 'edit', n: 5, text: 'Το 99 δεν ειπώθηκε', expected: target.greek });
  s = await state(one.videoId);
  await assert.rejects(ownerAction(owner, one.videoId, { action: 'approve', digest: view.digest }), /άλλαξε από τότε/u, 'approval belongs to the text that was seen');
  await assert.rejects(ownerAction(owner, one.videoId, { action: 'approve', digest: viewDraft(s).digest }), /Μένει 1 σημείο/u);
  await ownerAction(owner, one.videoId, { action: 'accept', n: 5 });
  assert.equal(published.length, 0);
  const done = await ownerAction(owner, one.videoId, { action: 'approve', digest: viewDraft(await state(one.videoId)).digest });
  assert.equal(done.state.status, 'published'); assert.equal(published.length, 1);
  const { built } = published[0];
  assert.equal(built.reviewed.approvalLevel, 'owner_approved');
  assert.ok(built.reviewed.audit.readable && built.greek[4].text === 'Το 99 δεν ειπώθηκε');
  assert.ok(built.english.some(c => /wired and exhausted/u.test(c.text)), 'the corrected English is published');
  await assert.rejects(ownerAction(owner, one.videoId, { action: 'approve', digest: viewDraft(done.state).digest }), /δεν είναι έτοιμο/u);
  assert.equal(published.length, 1);
}

/* ---- 4. what the models cannot settle waits for the owner ---- */
{
  const capture = newCapture(), P = provider({ stubborn: true, skip: true, cut: true, cost: { translate: .008 } });
  await startDraft(store, capture);
  assert.equal((await drive(capture.videoId, P.call)).status, 'draft');
  const view = viewDraft(await state(capture.videoId));
  assert.ok(view.phrases.every(p => p.greek), 'missing and cut phrases were asked for again');
  assert.ok(view.findings.some(f => f.n === 2 && f.category === 'wrong') && view.blocking >= 1);
  await assert.rejects(ownerAction(owner, capture.videoId, { action: 'approve', digest: view.digest }), /σημεί/u);
  const translated = P.log.filter(l => l.role === 'translate').flatMap(l => itemsOf(l.prompt).map(i => i.id));
  assert.ok(translated.length < view.phrases.length * 1.8, 'only the missing phrases are asked for again');
}

/* ---- 5. money and outages ---- */
{
  // The provider refuses for a moment: free, then the job goes on.
  const capture = newCapture();
  const P = provider({ fail: (role, n) => n === 2 || n === 3 ? new TaskError('PROVIDER_BILLING_REQUIRED', 0, true) : null });
  await startDraft(store, capture);
  assert.equal((await drive(capture.videoId, P.call)).status, 'draft');
  assert.ok(Math.abs(await dbCost(capture.videoId) - P.log.filter((_, i) => i !== 1 && i !== 2).reduce((s, l) => s + COST[l.role], 0)) < 1e-6);

  // The owner stops while a call is on its way: its answer is kept and the job continues later without paying again.
  const halted = newCapture(), H = provider();
  await startDraft(store, halted);
  const stopping = async (...a) => { const r = await H.call(...a); if (H.log.length === 3) await ownerAction(owner, halted.videoId, { action: 'stop' }); return r; };
  assert.equal((await drive(halted.videoId, stopping)).status, 'paused'); assert.equal(H.log.length, 3); assert.equal((await state(halted.videoId)).pause.reason, 'stopped');
  await ownerAction(owner, halted.videoId, { action: 'resume' });
  assert.equal((await drive(halted.videoId, H.call)).status, 'draft'); assert.ok([...H.paid.values()].every(n => n === 1));

  // Three failures in a row: it waits for the owner and keeps its work.
  const down = newCapture(), D = provider({ fail: (role, n) => n >= 2 && n <= 4 ? new TaskError('UPSTREAM_ERROR', 0, true) : null });
  await startDraft(store, down);
  assert.equal((await drive(down.videoId, D.call)).status, 'paused'); assert.equal((await state(down.videoId)).pause.reason, 'provider'); assert.equal(D.log.length, 4);
  assert.equal((await ownerAction(owner, down.videoId, { action: 'resume' })).work, true);
  assert.equal((await drive(down.videoId, D.call)).status, 'draft'); assert.equal(D.log.filter(l => l.role === 'english').length, 1);

  // The budget of the video ends: it stops before the call that could pass it.
  const poor = newCapture(), cap = capFor(SECONDS), Q = provider({ cost: { translate: .06, review: .05 } });
  await startDraft(store, poor);
  assert.equal((await drive(poor.videoId, Q.call)).status, 'paused');
  let s = await state(poor.videoId);
  assert.equal(s.pause.reason, 'budget'); assert.ok(await dbCost(poor.videoId) <= cap, 'never above the limit'); assert.ok(Object.keys(s.el).length, 'the work is kept');
  await assert.rejects(ownerAction(owner, poor.videoId, { action: 'resume' }), /όριο/u);
  await ownerAction(owner, poor.videoId, { action: 'resume', raiseCap: true });
  assert.ok((await state(poor.videoId)).capUsd > cap);

  // A lost connection is counted at its ceiling, because nobody knows whether it was charged.
  const lost = newCapture(), L = provider({ fail: (role, n) => n === 1 ? new TaskError('CONNECTION', null, true) : null });
  await startDraft(store, lost);
  await runDraftStep({ store, call: L.call }, lost.videoId);
  assert.ok(await dbCost(lost.videoId) > .02);

  // The month ends for every video together.
  const month = new Date().toISOString().slice(0, 7);
  const [{ used }] = await sql("SELECT used FROM usage_budget WHERE period=$1 AND metric='draft_micro_usd'", [month]);
  assert.ok(Math.abs(Number(used) - Number((await sql('SELECT SUM(cost_micro) AS c FROM subtitle_draft_calls'))[0].c)) <= 200, 'the monthly counter follows every call');
  await sql("UPDATE usage_budget SET used = 5000000 WHERE metric='draft_micro_usd'");
  const late = newCapture(), M = provider();
  await startDraft(store, late);
  assert.equal((await drive(late.videoId, M.call)).status, 'paused'); assert.equal((await state(late.videoId)).pause.reason, 'month'); assert.equal(M.log.length, 0);
}

/* ---- 6. a whole video of 113 minutes passes every publication gate ---- */
{
  const draft = newDraft(full), { words } = speechOf(full);
  draft.status = 'questions'; draft.facts = { title: '', channel: '', topic: '', speakers: '', glossary: [] };
  draft.questions = [100, 5000, words.length - 3].map((at, i) => ({ id: String(i), startMs: words[at].startMs, at: [[at, at + 2]], heard: 'x', before: '', after: '', why: '', options: [] }));
  answerQuestions(draft, full, { 0: { kind: 'fix', text: 'one longer corrected sentence here' }, 1: { kind: 'omit' }, 2: { kind: 'fix', text: 'end' } });
  assert.equal(draft.status, 'running'); assert.equal(Object.keys(draft.unclear).length, 1);
  draft.phrases.forEach((p, k) => { draft.el[p.n] = greek(p.en, p.max, k); draft.accepted.push(`${p.n}|number|${draft.el[p.n]}`); });
  const long = draft.phrases.filter(p => draft.el[p.n].length > p.max);
  for (const p of long) { draft.el[p.n] = 'λόγια'; draft.accepted.push(`${p.n}|number|λόγια`); }
  assert.ok(buildDraft(draft, full).reviewed.audit.readable);
}

/* ---- 7. repeated and lost words ---- */
{
  const words = 'I like monero a lot. People take monero too. It costs thousand,500 dollars.'.split(' ').map((text, i) => [i * 400, text, 0]);
  const speech = speechOf({ ...full, events: [[0, 9000, words]] });
  const ids = speech.units.filter(u => /monero/u.test(u.en)).map(u => `u${u.n}`), found = questionsFrom(speech, ids.map(id => ({ id, heard: 'monero', why: 'Όνομα φαρμάκου;', options: ['Mounjaro', 'monero'] })));
  assert.deepEqual(found.map(q => [q.heard, q.at.length, q.options]), [['monero', 2, ['Mounjaro']], ['thousand,500', 1, []]]);
}
assert.equal(openFindings(await state(one.videoId)).filter(f => f.severity === 'major').length, 0);
await client.end();
console.log(`PASS drafts: ${baseline} calls per run, ${baseline * 2} interruptions without a second payment, no publication without approval`);
