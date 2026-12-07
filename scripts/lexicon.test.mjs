// Run with: npm run test:lexicon
import assert from 'node:assert/strict';
import { correctHeard, withLexicon } from '../app/api/auto-subtitles/lexicon.ts';
import { findSuspects, validHeardSuspects } from '../app/api/auto-subtitles/suspects.ts';
import { captureTokens, tokensText } from '../app/api/auto-subtitles/youtube-words.ts';
import { displayNumbersMatch } from '../app/api/auto-subtitles/publication.ts';
import { parseReviewEdits } from '../app/api/auto-subtitles/review-edits.ts';

const spoken = text => text.split(' ').map((word, i) => ({ startMs: i * 500, text: word }));
const fixed = text => correctHeard(spoken(text)).words.map(w => w.text).join(' ');

// 1. The recognition errors found on 3/12/2026 are corrected before translation.
assert.equal(fixed('the new Glip ones, Monero, oimpic have a problem'), 'the new GLP-1s, Mounjaro, Ozempic have a problem');
assert.equal(fixed('bourberine moves glute 4. H III T helps'), 'berberine moves GLUT4. HIIT helps');
assert.equal(fixed('I paid with Monero online'), 'I paid with Monero online', 'a coin stays a coin outside diabetes talk');
const capture = { events: [[0, 4000, [[0, 'Glip', 1], [500, ' ones', 1], [1000, ' work', 1]]]] };
assert.equal(tokensText(captureTokens(capture, words => correctHeard(words).words)), 'GLP-1s work');
assert.ok(displayNumbersMatch('GLP-1s work', 'Τα GLP-1 δουλεύουν'));
assert.ok(displayNumbersMatch('glucose through GLUT4', 'γλυκόζη μέσω GLUT4'));

// 2. The dictionary replaces the model's own rendering of the same term.
const glossary = withLexicon([{ source: 'exercise snack', greek: 'σνακ άσκησης' }, { source: 'insulin', greek: 'ινσουλίνη' }], 'have that kind of exercise snack');
assert.deepEqual(glossary.map(g => g.greek), ['μικρή δόση άσκησης', 'ινσουλίνη']);

// 3. The bad lines of the two videos are caught without any new translation.
const cues = rows => rows.map((text, i) => ({ start: i * 5, duration: 5, text }));
const check = (english, greek, proposals) => findSuspects(cues(english), cues(greek), proposals).map(s => s.issue.split(' Ελληνικά:')[0]);
assert.match(check(["If that's not your main exercise, then have that kind of exercise snack"], ['Κι αν δεν είναι η κύρια άσκησή σας, κάντε τέτοιο σνακ'])[0], /exercise snack/);
assert.match(check(["a small little molecule that punches well above", "its its weight, where the acetic acid"], ['είναι ένα μικρό μόριο που ξεπερνά κατά πολύ', 'το μέγεθός του. Το οξικό οξύ'])[0], /punches above/);
assert.match(check(['one of the best. Over,300 people'], ['Από τις καλύτερες. Πάνω από 300'])[0], /χάθηκε ψηφίο/);
assert.match(check(['the Glip ones'], ['τα Glip ones'])[0], /Λάθος αναγνώρισης/);
assert.match(check(['but the exercise helps'], ['η άσκηση βοηθά Αλλά όχι πάντα'])[0], /χωρίς τελεία/);
assert.match(check(['the the dose'], ['η δόση δόση είναι μικρή'])[0], /δύο φορές/);
assert.match(check(['just take your time after lunch'], ['μετά take your time'])[0], /αμετάφραστη/);
assert.match(check(['we used metmorfin daily'], ['πήραμε μετφορμίνη'], validHeardSuspects([{ heard: 'metmorfin', probably: 'metformin' }]))[0], /Πιθανό λάθος/);

// 4. Correct subtitles are not held back.
assert.deepEqual(check(["If that's not your main exercise, then have that kind of exercise snack"], ['Αν δεν είναι η κύρια άσκησή σας, κάντε μια μικρή δόση άσκησης']), []);
assert.deepEqual(check(['a snack before bed raises it', 'the GLP-1s like Ozempic'], ['ένα σνακ πριν τον ύπνο το ανεβάζει', 'τα GLP-1 όπως το Ozempic']), []);
assert.deepEqual(check(['very very slowly with Dr. Smith, a molecule that punches well above its weight'], ['πολύ πολύ αργά με τον Dr. Smith, μόριο με δράση πολύ μεγαλύτερη από το μέγεθός του']), []);

assert.deepEqual(check(['occasionally as a feast', 'one at a time, the aquatic ape'], ['κάπου κάπου, σαν γιορτή', 'μία μία, «aquatic ape». «Τι είναι;» Τώρα ξέρω.']), []);

// 5. The «Ύποπτα» screen gets the position, a short label, the reason and the Greek line of every point.
const point = findSuspects(cues(['one of the best. Over,300 people']), cues(['Από τις καλύτερες. Πάνω από 300']))[0];
assert.equal(point.index, 0);
assert.equal(point.label, 'Χαμένο ψηφίο');
assert.match(point.reason, /Ίσως χάθηκε ψηφίο/u);
assert.equal(point.greek, 'Από τις καλύτερες. Πάνω από 300');
assert.deepEqual(parseReviewEdits(undefined), { edits: [] });
assert.deepEqual(parseReviewEdits([{ cueIndex: 3, text: ' Καλό. ', expectedText: 'Κακό.' }]), { edits: [{ cueIndex: 3, text: 'Καλό.', expectedText: 'Κακό.' }] });
assert.ok('error' in parseReviewEdits('x') && 'error' in parseReviewEdits([{ cueIndex: 1, text: '', expectedText: 'a' }]));
console.log('lexicon: ok');
