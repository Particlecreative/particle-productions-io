// Medium — Higgsfield story films read into one clear shape, honest evidence, and the score's format note (13 Dec 2026).
const test = require('node:test');
const assert = require('node:assert/strict');
const SF = require('../src/lib/medium/storyFilm');

// shaped like the Face Cream "Bathroom Mirror Audit" film (one label per line, cast as bullets, steps last)
const BRIEF = `A 58-year-old man in his bathroom at 6:45am, caught by his wife and daughter dabbing her moisturiser under his eyes. Real, not styled.

Logline: A proud husband's secret morning habit gets busted, and the family "audit" ends with a compliment he didn't see coming.

Look: Realistic live action, shot like a film. Warm bathroom light. Not glossy, not cartoon.

Cast (one reference sheet each, same in every clip):
- GARY, 58, salt-and-pepper hair, grey robe. Proud, dry.
- MARGE, 56, silver bob, cardigan. Sharp, deadpan.
- DANA, 29, their daughter, hoodie. Teasing.

Location: One small family bathroom, white tile, a mirror cabinet, a towel rail.

The product moment: Marge hands Gary the Particle Face Cream bottle in Beat 3 [HERO SHOT], label to camera, held 2s.

End card (last 3.5 seconds, after the final line): Particle Face Cream / Try it risk-free with a 30-day money-back guarantee / Shop Now.

Music: A light score under the dialogue.

Captions: Burn in white capitals, three words at a time.

Weakest beat: Beat 3's swap could be missed. Fix: a close insert of the bottle.

MAKE IT IN HIGGSFIELD ADS STUDIO
1. Ads Studio → brand "Particle for Men" → product "Particle Face Cream".
2. Story style "Micro drama" → card "Caught in the act" → Recreate Ad.
3. Reference sheets: one per character.
4. Generate the 4 clips, one per beat.
5. Assemble to exactly 60s, 9×16 1080p.
6. Burn in the captions, export, and upload to Frame.io.`;

const SCRIPT = `Beat 1 (0–15s) — Clip 1: Busted
VISUALS: (1) Close on Gary in the mirror, tapping cream under his eyes. (2) The door swings open; Marge and Dana stand there.
LINES:
MARGE: "Gary, is that my moisturiser?"
GARY: "It was... on my side."

Beat 2 (15–30s) — Clip 2: The audit
VISUALS: (1) Dana raises her phone like a microphone. (2) Marge inspects his eye bags.
LINES:
DANA: "Day one of the audit."

Beat 3 (30–45s) — Clip 3: The swap
VISUALS: (1) [HERO SHOT] Marge hands him the Particle Face Cream bottle, label to camera. (2) He reads it.
LINES:
MARGE: "Use your own. Particle Face Cream."

Beat 4 (45–60s) — Clip 4: The compliment
VISUALS: (1) Three weeks later, same mirror. (2) Marge stops in the doorway.
LINES:
MARGE: "Your eye bags look smaller, Gary."
GARY (V.O.): Write that down.
END CARD TEXT: Particle Face Cream / Try it risk-free with a 30-day money-back guarantee / Shop Now`;

test('Story film: the brief and script read into the idea, the beats in order, who and where, and the steps last', () => {
  const f = SF.storyFilm({ brief: BRIEF, script: SCRIPT, hook: 'MARGE: "Gary, is that my moisturiser?"\nDANA: "Dad. Put the tub down."' });
  assert.match(f.opening, /^A 58-year-old man in his bathroom/);
  assert.match(f.logline, /^A proud husband/);
  assert.deepEqual(f.cast.map(c => c.who), ['GARY', 'MARGE', 'DANA']);
  assert.match(f.cast[0].text, /^58, salt-and-pepper/);
  assert.match(f.location, /^One small family bathroom/);
  assert.match(f.product_moment, /Beat 3 label to camera|Beat 3, label to camera|Beat 3 label/);
  assert.doesNotMatch(f.product_moment, /HERO SHOT|End card/);   // the end card is its own part, not swallowed
  assert.match(f.end_card, /^Particle Face Cream \/ Try it risk-free/);
  assert.match(f.weakest, /^Beat 3's swap/);
  assert.equal(f.steps.length, 6);
  assert.match(f.steps[0], /^Ads Studio → brand/);
  assert.equal(f.beats.length, 4);
  assert.deepEqual(f.beats.map(b => [b.n, b.time, b.title]), [[1, '0–15s', 'Busted'], [2, '15–30s', 'The audit'], [3, '30–45s', 'The swap'], [4, '45–60s', 'The compliment']]);
  assert.deepEqual(f.beats[0].shots.map(s => s.text), ['Close on Gary in the mirror, tapping cream under his eyes.', 'The door swings open; Marge and Dana stand there.']);
  assert.deepEqual(f.beats[2].shots.map(s => s.hero), [true, false]);
  assert.doesNotMatch(f.beats[2].shots[0].text, /HERO SHOT/);
  assert.deepEqual(f.beats[0].lines, [{ who: 'MARGE', text: 'Gary, is that my moisturiser?' }, { who: 'GARY', text: 'It was... on my side.' }]);
  assert.deepEqual(f.beats[3].lines[1], { who: 'GARY (V.O.)', text: 'Write that down.' });
  assert.equal(f.end_card_text, 'Particle Face Cream / Try it risk-free with a 30-day money-back guarantee / Shop Now');
  assert.equal(f.hooks.length, 2);
  assert.ok(f.beats.every(b => b.notes.length === 0));
});

test('Story film: older briefs with every label in one paragraph, numbered casts, hook tests and CTA cards in the script', () => {
  const brief = 'A 58-year-old man at his daughter\'s engagement brunch, hat pulled low. Real, not styled. Logline: a thinning-haired dad wins the room. Look: realistic live action, warm wood. Cast (one reference sheet each): WALT, 58, thinning at the crown, dry wit. MR. ELLIS, 62, the brother-in-law, sugar-coated jabs. Location: one sunlit dining room. The product moment: the shampoo on the bathroom shelf in Beat 2. Music: none, room sound. Captions: white capitals. Weakest beat: the shelf insert. MAKE IT IN HIGGSFIELD ADS STUDIO 1. Ads Studio → brand. 2. Generate the clips.';
  const script = 'HOOK TEST — same body, two openings (first 3 seconds)\nHOOK 1 — THE JAB: Ellis lifts the hat.\nHOOK 2 — TO CAMERA: Walt, deadpan.\n\nBeat 1 (0–15s) — Clip 1: The Jab\nVISUALS: 0–3s: Ellis lifts Walt\'s hat. 3–8s: The table goes quiet. 8–15s: Walt takes it back.\nLINES:\nMR. ELLIS: "Still hiding it, Walt?"\n\nBeat 2 (15–30s) — Clip 2: The shelf\nVISUALS: Walt in the bathroom. Mr. Pruitt knocks. He picks up the bottle.\nLINES:\nWALT: "Fine."\nCTA CARD (54–60s): Particle Thickening Shampoo · Shop Now';
  const f = SF.storyFilm({ brief, script });
  assert.match(f.logline, /^a thinning-haired dad/);
  assert.match(f.look, /^realistic live action/);
  assert.deepEqual(f.cast.map(c => c.who), ['WALT', 'MR. ELLIS']);
  assert.match(f.location, /^one sunlit dining room/);
  assert.match(f.weakest, /^the shelf insert/);
  assert.equal(f.steps.length, 2);
  assert.equal(f.beats[0].shots.length, 3);
  assert.equal(f.beats[1].shots.length, 3);   // "Mr. Pruitt knocks." stays one shot
  assert.match(f.beats[1].shots[1].text, /^Mr\. Pruitt knocks/);
  assert.equal(f.hooks.length, 2);
  assert.match(f.end_card_text, /Shop Now/);
  assert.ok(f.beats.every(b => b.notes.length === 0));

  const numbered = SF.readBrief('Cast (one line each):\n1. FRANK, 58, broad build.\n2. LINDA, 56, silver hair.\nLocation: a hallway.');
  assert.deepEqual(numbered.cast.map(c => c.who), ['FRANK', 'LINDA']);
  const inline = SF.readBrief('Cast (one line each, for the reference sheets): (1) Frank, 54, broad, quiet. (2) Dave, 50, loud. Location: a hallway.');
  assert.deepEqual(inline.cast.map(c => c.who), ['Frank', 'Dave']);
});

test('Story film: no beats → null (the plain view stays); a brief is a film by its move or its video type', () => {
  assert.equal(SF.storyFilm({ brief: 'A man at the sink.', script: '0–4s — THE HOOK\nSCRIPT: "Hi."' }), null);
  assert.equal(SF.storyFilm({}), null);
  assert.equal(SF.isStoryFilm({ move: 'HIGGSFIELD_DRAMA' }), true);
  assert.equal(SF.isStoryFilm({ move: 'NEW_ANGLE', fields: { video_type: 'Higgsfield micro drama' } }), true);
  assert.equal(SF.isStoryFilm({ move: 'NEW_ANGLE', fields: { video_type: 'AI Creator' } }), false);
});

test('Monday: a story film goes out in story order — the idea, the beats, end card, who and where, then the Ads Studio steps last', () => {
  const { briefHtml } = require('../src/lib/medium/monday');
  const b = { format: 'video', lane: 'Particle', product: 'Face Cream', move: 'HIGGSFIELD_DRAMA',
    fields: { brief: BRIEF, script: SCRIPT, hook: 'MARGE: "Gary, is that my moisturiser?"\nDANA: "Dad. Put the tub down."', video_type: 'Higgsfield micro drama', sizes: ['9x16'], duration: 60,
      donts: ['No slapstick'], test: 'Test: story film vs our UGC median on hook rate and ROAS.', why: 'The buyer\'s real moment.' } };
  const h = briefHtml(b, 'Tomer Wilf Lezmy');
  const at = (re) => { const m = h.search(re); assert.ok(m >= 0, `missing ${re}`); return m; };
  const order = [/The idea/, /In one line:/, /The story, beat by beat \(4\)/, /Beat 1 · 0–15s · Busted/, /Beat 4 · 45–60s · The compliment/, /<strong>End card<\/strong>/, /The product moment/, /Who and where/, /Look and sound/, /Other openings to test/, /Watch out for/, /Don’ts/, /How to make it in Higgsfield Ads Studio/, /What we’re testing/];
  const pos = order.map(at);
  assert.deepEqual([...pos].sort((x, y) => x - y), pos);
  assert.match(h, /<li>⭐ <strong>Hero shot:<\/strong> Marge hands him the Particle Face Cream bottle/);
  assert.match(h, /<li><strong>MARGE:<\/strong> “Gary, is that my moisturiser\?”<\/li>/);
  assert.match(h, /<li><strong>GARY<\/strong> — 58, salt-and-pepper hair/);
  assert.match(h, /<ol><li>Ads Studio → brand/);
  assert.doesNotMatch(h, /\[HERO SHOT\]|MAKE IT IN HIGGSFIELD/);
  assert.match(h, /approved by Tomer Wilf Lezmy/);
});

test('Monday: the plain script view bolds "Beat N" headers and the LINES / END CARD labels', () => {
  const { briefHtml } = require('../src/lib/medium/monday');
  const h = briefHtml({ format: 'video', lane: 'Particle', product: 'Face Cream', move: 'NEW_ANGLE', fields: { brief: 'A man.', script: 'Beat 1 (0–8s) — The open\nLINES: GARY: "Hi."\nEND CARD TEXT: Shop Now' } }, 'Tomer');
  assert.match(h, /<p><strong>Beat 1 \(0–8s\) — The open<\/strong><\/p>/);
  assert.match(h, /<strong>LINES:<\/strong>/);
  assert.match(h, /<strong>END CARD TEXT:<\/strong>/);
});

test('Score: Evidence says what the brief rests on, instead of a flat 70', () => {
  const { evidenceScore } = require('../src/lib/medium/writer');
  const winners = { available: true, winners: [{ label: 'Starter Bundle 25% Image V2 Dan Bundles Elpage', product: 'Starter Bundle' }] };
  const cfg = { language_bank: ['He said my face looks better!', 'My husband loves it'] };
  const strong = evidenceScore({ evidence: [
    { claim: 'Starter Bundle 25% Image V2 Dan Bundles Elpage: 97th pct, spend $11,710, ROAS 2.86', source: 'Upspring' },
    { claim: 'Gift-giver social proof is a winning pattern', source: 'Upspring' },
    { claim: "Customer language: 'He said my face looks better!'", source: 'Upspring' },
    { claim: 'The bundle has Face Cream, Neck Cream and Face Wash', source: 'brand doc' },
    { claim: 'House rule: 30-day money-back guarantee', source: 'Captain Brain' },
  ] }, { winners }, cfg);
  assert.equal(strong.score, 90);
  assert.match(strong.why, /names a ranked winner \(Starter Bundle 25% Image V2/);
  assert.match(strong.why, /customers' own words/);

  // a Face Cream film with no Face Cream video ranked: the account read, a quote, brand facts and the corpus — not 70 for free
  const film = evidenceScore({ evidence: [
    { claim: 'Winners use pattern interrupt hooks more (3.6% vs 2.5%).', source: 'Upspring' },
    { claim: "Customers report results others notice: 'He said my face looks better!'", source: 'corpus' },
    { claim: 'Face Cream is a 6-in-1 product.', source: 'brand doc' },
  ] }, { winners: { available: true, winners: [] } }, cfg);
  assert.equal(film.score, 65);   // account read 15 + customers' words 25 + brand 15 + corpus 10
  assert.doesNotMatch(film.why, /ranked winner/);

  const other = evidenceScore({ evidence: [{ claim: 'Neck Cream UGC Partner V3 Tomer: 92nd pct', source: 'Upspring' }] },
    { winners: { available: true, other_products: true, winners: [{ label: 'Neck Cream UGC Partner V3 Tomer', product: 'Neck Cream' }] } }, {});
  assert.equal(other.score, 25);   // another product's winner (the line naming it isn't counted twice as the account read)
  assert.match(other.why, /from another product/);

  const unmatched = evidenceScore({ evidence: [{ claim: "A customer said 'best cream I ever tried'", source: 'idea' }] }, { winners: { available: true, winners: [] } }, cfg);
  assert.equal(unmatched.score, 10);
  assert.equal(evidenceScore({ evidence: [] }, { winners: { available: true, winners: [] } }, {}).score, 0);
  assert.match(evidenceScore({}, {}, {}).why, /Rests on nothing/);
});

test('Score: story films get a format note so the scorer stops docking what the format asks for; other briefs get none', () => {
  const { formatNote } = require('../src/lib/medium/writer');
  const n = formatNote({ move: 'HIGGSFIELD_DRAMA' });
  assert.match(n, /never mark them down/);
  assert.match(n, /proof: judge the story's on-screen payoff/);
  assert.match(n, /pattern_fit: .* not whether story films have won before/);
  assert.match(n, /side gag that opens a second thread/);
  assert.equal(formatNote({ move: 'NEW_ANGLE' }), '');
  assert.equal(formatNote({}), '');
  const scorer = require('fs').readFileSync(require('path').join(__dirname, '../src/lib/medium/prompts/scorer.txt'), 'utf8');
  assert.match(scorer, /\{\{FORMAT_NOTE\}\}/);
  const drama = require('fs').readFileSync(require('path').join(__dirname, '../src/lib/medium/prompts/drama.txt'), 'utf8');
  assert.match(drama, /One thread, told plainly/);
  assert.match(drama, /The first is the film's own opening/);
});

// shaped like the Gravité "Half Each" film of 15 Dec 2026: the whole script in one paragraph, time marks with no colon
const ONE_PARAGRAPH = `Beat 1 (0–15s) — Clip 1: The tag. VISUALS: 0–3s Walt presses a sticker onto the armchair as Dan walks in, keys in hand. 3–8s Dan looks at the boxes. 8–15s Dan puts his hand on the armchair. LINES: DAN: "You're tagging his things?" WALT: "Somebody has to." Beat 2 (15–30s) — Clip 2: The box. VISUALS: 15–18s Dan opens the drawer and finds a gift box. 18–30s They pull at the box. LINES: DAN: "It says boys." WALT: "I'm keeping it." Beat 3 (30–45s) — Clip 3: Golden hour. VISUALS: 30–31.5s Walt lifts out the bottle. 31.5–34s [HERO SHOT] Bottle in his hand, label facing camera. 34–45s Walt sprays Dan's sleeve; Dan sniffs it. LINES: WALT: "Half each." END CARD: Gravité Cologne for Men · Shop Now`;

test('Script: a film written as one paragraph still reads as beats, timed shots and lines (Gravité, 15 Dec 2026)', () => {
  const f = SF.storyFilm({ script: ONE_PARAGRAPH, brief: 'Two brothers and one bottle.' });
  assert.ok(f, 'parses');
  assert.deepEqual(f.beats.map(b => [b.n, b.time, b.title]), [[1, '0–15s', 'The tag.'], [2, '15–30s', 'The box.'], [3, '30–45s', 'Golden hour.']]);
  assert.deepEqual(f.beats[0].shots.map(s => s.text.slice(0, 5)), ['0–3s ', '3–8s ', '8–15s']);
  assert.deepEqual(f.beats[0].lines, [{ who: 'DAN', text: "You're tagging his things?" }, { who: 'WALT', text: 'Somebody has to.' }]);
  assert.ok(f.beats[2].shots.some(s => s.hero && /^31\.5–34s Bottle/.test(s.text)), 'hero shot marked');
  assert.equal(f.end_card_text, 'Gravité Cologne for Men · Shop Now');
});

test('Script: a beat named in passing or a quote inside a shot does not split the line', () => {
  const u = SF.unfold('VISUALS: (1) He re-reads Beat 2 notes. (2) She says "fine" and leaves.');
  assert.equal(u.split('\n').length, 1);
  const already = 'Beat 1 (0–15s) — Clip 1: Open\nVISUALS: (1) A door.\nLINES: AL: "Hi."';
  assert.equal(SF.unfold(already), already);
});

test('Films say what the product is for and stay away from grief (Tomer, 16 Dec 2026)', () => {
  const drama = require('fs').readFileSync(require('path').join(__dirname, '../src/lib/medium/prompts/drama.txt'), 'utf8');
  assert.match(drama, /Say what it does, plainly/);
  assert.match(drama, /no story built on grief or loss/);
  const { formatNote } = require('../src/lib/medium/writer');
  const n = formatNote({ move: 'HIGGSFIELD_DRAMA' });
  assert.match(n, /message_match: .*not knowing what the product is for/);
  assert.match(n, /grief or loss/);
});
