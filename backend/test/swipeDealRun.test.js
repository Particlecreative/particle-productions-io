// SWIPE 🃏 — the real dealConcepts() end to end with a stand-in Claude, database and references (30 Nov 2026: the first
// live deal failed with "Cannot access 'refs' before initialization" — the unit tests never ran the function itself).
//   cd backend && node --test test/swipeDealRun.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');

const db = require('../src/db');
const run = { id: 7, mode: 'rehearsal', ticket: { name: 'Infinite Male | Meta | Product As Face', lane: 'Particle', products: ['Infinite Male'], supporting: 'V1:\nHeadline: BRING BACK THE MAN SHE CAN’T RESIST.\nV2 Headline: SHE WILL NOTICE THE DIFFERENCE.', concept: 'Reference: https://app.upspring.ai/public/intelligence/ad/b583bacb13e6', references: [{ id: '1', name: 'ref.jpg' }], upspring: [] }, target: { route: { file_name: 'MEDIA-Products-2026', page_label: 'Infinite Male' }, section_name: 'Infinite Male | Meta | Product As Face | NATALIE', evidence: { layouts_used_in_2026: ['Comparison (41)'] } } };
const saved = [];
const statuses = [];
db.query = async (sql, params = []) => {
  const s = String(sql);
  if (/SELECT \* FROM swipe_runs WHERE id/.test(s)) return { rows: [run] };
  if (/INSERT INTO swipe_concepts/.test(s)) { saved.push(JSON.parse(params[4])); return { rows: [] }; }
  if (/UPDATE swipe_runs SET status = '(\w+)'/.test(s)) { statuses.push(s.match(/status = '(\w+)'/)[1]); return { rows: [] }; }
  return { rows: [], rowCount: 0 };
};

// stand-ins: the ticket's reference image, and Claude
const ticketsPath = require.resolve('../src/lib/swipe/tickets');
require.cache[ticketsPath] = { id: ticketsPath, filename: ticketsPath, loaded: true, exports: { referenceImages: async () => [{ name: 'ref.jpg', mimeType: 'image/jpeg', base64: 'AAAA', from: 'monday' }] } };
let sent = null;
const card = (name, headline, template, copy_v) => ({ name, archetype: 'bold', template, headline, subhead: '', cta: 'Shop Now', badge: '', why: 'Follows the reference', copy_v, background: '#030B2E', accent: '#0808F8', text_color: '#FFFFFF', product: 'center', image_prompt: 'A man, warm light', use_reference: true, layout_spec: { text_pos: 'top', align: 'center', headline_size: 'xl', product_pos: 'center', product_size: 'hero', band: 'bottom', band_text: 'Men 40+' }, alt_hooks: ['a', 'b', 'c'] });
const anthropicPath = path.join(__dirname, '../src/lib/anthropic.js');
require.cache[require.resolve(anthropicPath)] = { id: anthropicPath, filename: anthropicPath, loaded: true, exports: { getAnthropic: () => ({ beta: { messages: { stream: (req) => { sent = req; return { finalMessage: async () => ({ stop_reason: 'end_turn', usage: { input_tokens: 1000, output_tokens: 500 }, content: [{ type: 'text', text: JSON.stringify({ reference_read: { has_reference: true, looks_like_past: false, closest_layout: '', what_to_take: 'oversized bottle over the face' }, concepts: [card('Viking Face', 'BRING BACK THE MAN SHE CAN’T RESIST.', 'reference', 1), card('Notice', 'SHE WILL NOTICE THE DIFFERENCE.', 'reference', 2), card('Bold', 'SHE WILL NOTICE THE DIFFERENCE.', 'bold', 2), card('Odd', 'Hmm', 'not-a-template', 0)] }) }] }) }; } } } }) } };

const { dealConcepts } = require('../src/lib/swipe/deal');

test('a deal runs end to end: references shown to Claude, cards saved, run DEALT', async () => {
  const r = await dealConcepts(7);
  assert.equal(r.concepts, 4);
  assert.deepEqual(statuses, ['DEALING', 'DEALT']);
  const content = sent.messages[0].content;
  assert.equal(content[0].type, 'image');                       // the reference goes first
  assert.match(content[content.length - 1].text, /<references>/);
  assert.match(content[content.length - 1].text, /BRING BACK THE MAN/);
  assert.equal(saved.length, 4);
  assert.equal(saved[0].template, 'reference');
  assert.equal(saved[0].layout_spec.band, 'bottom');
  assert.equal(saved[3].template, 'bold');                      // an unknown template falls back
});
