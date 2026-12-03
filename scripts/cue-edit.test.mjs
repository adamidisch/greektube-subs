// Run with: npm run test:cue-edit
import assert from 'node:assert/strict';
import { editAuthoredTrack, parseCueEdits } from '../app/api/captions/cue/edit.ts';

const cues = [{ start: 0, duration: 3, text: 'ένα' }, { start: 3, duration: 3, text: 'δύο' }, { start: 6, duration: 1, text: 'τρία' }];
const events = cues.map((c, i) => ({ ...c, sourceIndices: [i] }));

assert.deepEqual(parseCueEdits({ cueIndex: 1, text: ' νέο ', expectedText: 'δύο' }), { edits: [{ cueIndex: 1, text: 'νέο', expectedText: 'δύο' }] });
for (const bad of [{ edits: [] }, { edits: 'x' }, { cueIndex: -1, text: 'α', expectedText: 'β' }, { cueIndex: 0, text: ' ', expectedText: 'ένα' },
  { edits: [{ cueIndex: 0, text: 'α', expectedText: 'ένα' }, { cueIndex: 0, text: 'β', expectedText: 'ένα' }] }]) assert.ok(parseCueEdits(bad).error);

const two = editAuthoredTrack(cues, events, [{ cueIndex: 0, text: 'πρώτο', expectedText: 'ένα' }, { cueIndex: 1, text: 'δεύτερο', expectedText: 'δύο' }]);
assert.deepEqual(two.cues.map(c => c.text), ['πρώτο', 'δεύτερο', 'τρία']);
assert.deepEqual(two.events.map(c => c.text), ['πρώτο', 'δεύτερο', 'τρία']);
assert.equal(cues[0].text, 'ένα', 'the stored track is not changed in place');

// One bad correction refuses all of them.
assert.equal(editAuthoredTrack(cues, events, [{ cueIndex: 0, text: 'πρώτο', expectedText: 'ένα' }, { cueIndex: 1, text: 'δεύτερο', expectedText: 'άλλο' }]).status, 409);
assert.equal(editAuthoredTrack(cues, events, [{ cueIndex: 2, text: 'α'.repeat(30), expectedText: 'τρία' }]).status, 422);
assert.equal(editAuthoredTrack(cues, events, [{ cueIndex: 9, text: 'α', expectedText: '' }]).status, 404);

console.log('cue-edit: ok');
