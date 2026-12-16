const test = require('node:test');
const assert = require('node:assert');
const { isDigitalTicket, parseTicket, dedupe, matchTicket, variantOf, familyOf } = require('../../src/lib/libraryDigital');

// The Library's commercials (titles as in the TV Commercials sheet, 16 Dec 2026)
let n = 0;
const c = (title, product, production_id = null) => ({ group: `g${++n}`, title, product, production_id, duration: Number((title.match(/(\d{2,3})s\b/) || [])[1]) || null });
const COMMERCIALS = [
  c('Most Men 30s', 'Face Cream'), c('Most Men 30s v2', 'Face Cream'), c('Most Men 60s', 'Face Cream'),
  c('Upgrade 60s', 'Face Cream'), c('Upgrade 90s', 'Face Cream'), c('Split 60s', 'Face Cream'), c('Chorus 60s', 'Face Cream'),
  c('Phil Simms Protection 60s', 'Face Cream'), c('Phil Simms Turning 70 60s', 'Face Cream'), c('Rush Gym', 'Face Cream'), c('Rush Suit', 'Face Cream'),
  c('Something Different 60s', 'Face Cream'), c('Testimonials 1 30s', 'Face Cream'), c('Testimonials 2 30s', 'Face Cream'),
  c('Couples Scripted 60s', 'Face Cream'), c('Couples Non-Scripted 60s', 'Face Cream'), c('Revised Couples 60s', 'Face Cream'),
  c('Dermatologist The Truth 60s', 'Face Cream', 'PRD26-34'), c('Dermatologist Best Version 60s', 'Face Cream', 'PRD26-34'),
  c('Three Problems 60s', 'Face Cream', 'PRD26-73'), c('The Hunt 60s', 'Face Cream', 'PRD26-20'), c("Let's Face It 60s", 'Face Cream'),
  c('Aggressive 30s', 'Face Cream'), c('Aggressive 60s', 'Face Cream'), c('Zoom with Woman 60s', 'Face Cream'),
  c('Elevator 30s', 'Gravité'), c('Elevator 60s', 'Gravité'), c('Elevator Revised 60s', 'Gravité'),
  c('Chosen AI 60s V1 Why Would You', 'Gravité', 'PRD26-23'), c('Chosen AI 90s V1 Why Would You', 'Gravité', 'PRD26-23'), c('Chosen AI 60s V2 Sets You Apart', 'Gravité'),
  c('The Heart Rate Test 30s', 'Gravité', 'PRD26-09'), c('The Heart Rate Test 60s', 'Gravité', 'PRD26-09'), c('The Heart Rate Test 60s PDP', 'Gravité', 'PRD26-09'),
  c('The Lineup 60s', 'Gravité'), c('Excited 60s', 'Gravité'), c('Your Wife Is Lying 30s V1', 'Gravité'), c('Your Wife Is Lying 60s V1', 'Gravité'),
  c('Your Wife Is Lying 60s V1 LP 2', 'Gravité'), c('Gentleman Testimonials 60s', 'Gravité'), c('Women Testimonial 30s', 'Gravité'),
  c('Office 60s', 'Anti-Gray Serum'), c('Hand Cream AI 30s', 'Hand Cream'), c('Hand Cream AI 60s', 'Hand Cream'), c('Masquerade 60s', 'Varros'),
  c("New Year's Sale 30s (NEWYEAR)", null), c('Black Friday Sale 2025 30s (BEST)', null), c('Brandformance 30s', null),
];
const PRODUCTIONS = [
  { id: 'PRD26-73', name: 'The Triple Threat', product_type: ['Face Cream'] },
  { id: 'PRD26-38', name: 'Face Cream Comedy', product_type: ['Face Cream'] },
  { id: 'PRD26-83', name: 'The Birthday party', product_type: ['Face Cream'] },
  { id: 'PRD26-34', name: 'Face Cream Dermatologist TV Campaign', product_type: ['Face Cream'] },
  { id: 'PRD26-08', name: 'Particle Face Cream Performance with Michael', product_type: ['Face Cream'] },
  { id: 'PRD26-41', name: "Gravité: She Won't Have To", product_type: ['Gravité'] },
  { id: 'PRD26-23', name: 'Gravite AI - Why Would You', product_type: ['Gravité'] },
  { id: 'PRD26-30', name: 'Why would you 90-sec', product_type: ['Gravité'] },
];
const titleOf = Object.fromEntries(COMMERCIALS.map(x => [x.group, x.title]));
const ticket = (name, product, dropbox = 'DropBox - https://www.dropbox.com/scl/fo/abc/AAA?rlkey=k&dl=0') => parseTicket({
  id: String(Math.random()).slice(2, 12), name, url: 'https://x.monday.com/boards/1/pulses/2', updated_at: '2026-12-01T00:00:00Z',
  column_values: [{ id: 'dropdown_mm8qh5b', text: product }, { id: 'link4__1', text: dropbox }, { id: 'link', text: 'Frame.io - https://next.frame.io/project/p/f' }],
});
const match = (name, product) => {
  const m = matchTicket(ticket(name, product), COMMERCIALS, PRODUCTIONS);
  return { ...m, titles: m.groups.map(g => titleOf[g]).sort() };
};

test('which Video Projects tickets are digital versions', () => {
  for (const yes of ['Face Cream | TV | Claude | The Chorus- Digital Versions', 'Gravité | Bending Time | Youtube | Bending Time TV to Digital Edit',
    'Face Cream | Meta | Claude | Arabic Subtitles | Upgrade TV Digital', 'Gravité | Youtube | Google | Gravité TV Digital Wives New Hook — Pretend x2 Sizes',
    'Gravite Testimonials new version for digital', 'Create Digital for AGS', 'Digital Versions of Gravite TV Commercials (copy)']) assert.ok(isDigitalTicket(yes), yes);
  for (const no of ['Face Cream The Army - Digital Script 1', 'New Digital CTA', 'Face Cream | TV | The Chorus', 'Digital banner refresh']) assert.ok(!isDigitalTicket(no), no);
});

test('a ticket: its Dropbox folder, Frame.io link, product and hints', () => {
  const t = ticket('Gravité | Meta & YouTube | Digital Version of Elevator 30s Commercial', 'Gravité');
  assert.strictEqual(t.folder_url, 'https://www.dropbox.com/scl/fo/abc/AAA?rlkey=k&dl=0');
  assert.strictEqual(t.frame_url, 'https://next.frame.io/project/p/f');
  assert.strictEqual(t.listable, true);
  assert.strictEqual(t.product_key, 'gravite');
  assert.strictEqual(t.duration_hint, 30);
  assert.strictEqual(ticket('Face Cream | Meta | Claude | Arabic Subtitles | Upgrade TV Digital', 'Face Cream').language, 'AR');
  // A Dropbox path (not a shared link) can't be listed — the ticket still keeps its link
  const home = ticket('Digital Versions of Army Face Cream Commercial', 'Face Cream', 'Login - Dropbox - https://www.dropbox.com/home/Aviad/Videos/FC%20Army/HQ/Digital');
  assert.strictEqual(home.listable, false);
  assert.ok(home.folder_url.includes('/home/Aviad/'));
  assert.strictEqual(ticket('All Products | Meta | Digital Version of Brandformance 30s TV commercial', 'Multiple Products').product_key, null);
  assert.strictEqual(parseTicket({ id: '1', name: 'Face Cream | TV | The Chorus', column_values: [] }), null);
});

test('two tickets on one folder: the newest stays', () => {
  const a = { id: 'a', folder_url: 'https://www.dropbox.com/scl/fo/x/Y?rlkey=1&st=old&dl=0', updated_at: '2026-04-26' };
  const b = { id: 'b', folder_url: 'https://www.dropbox.com/scl/fo/x/Y?rlkey=1&st=new&dl=0', updated_at: '2026-04-29' };
  assert.deepStrictEqual(dedupe([a, b, { id: 'c', folder_url: null }]).map(t => t.id).sort(), ['b', 'c']);
});

test('a ticket finds the commercial it was cut from', () => {
  assert.deepStrictEqual(match('Face Cream | TV | Claude | The Chorus- Digital Versions', 'Face Cream').titles, ['Chorus 60s']);
  assert.deepStrictEqual(match('Face Cream | TV | Claude | Upgrade Digital Versions', 'Face Cream').titles, ['Upgrade 60s'], 'no length named: the 60s');
  assert.deepStrictEqual(match('Gravite | Meta & YouTube | Digital Version of Elevator 30s Commercial', 'Gravité').titles, ['Elevator 30s']);
  assert.deepStrictEqual(match('Gravite | Meta & YouTube | Digital Version of Elevator Commercial', 'Gravité').titles, ['Elevator 60s']);
  assert.deepStrictEqual(match('Face Cream | YOUTUBE | Most Men 30 Sec Digital version', 'Face Cream').titles, ['Most Men 30s', 'Most Men 30s v2']);
  assert.deepStrictEqual(match('Gravité | Youtube | Google | ChatGPT | Heart Rate Digital Versions — New URL in VO and On Screen', 'Gravité').titles, ['The Heart Rate Test 60s']);
  assert.deepStrictEqual(match('Gravité | The Line Up | Meta | Line Up Digital Versions', 'Gravité').titles, ['The Lineup 60s'], '"Line Up" = "Lineup"');
  assert.deepStrictEqual(match('Gravité | Meta | Claude | Excitement Digital Versions', 'Gravité').titles, ['Excited 60s']);
  assert.deepStrictEqual(match('Face Cream | Youtube | Google | FC Couple Testimonials- Scripted Digital Versions', 'Face Cream').titles, ['Couples Scripted 60s']);
  assert.deepStrictEqual(match('Face Cream | Meta | FC Couple testimonials non-scripted -please create digital versions', 'Face Cream').titles, ['Couples Non-Scripted 60s']);
  assert.deepStrictEqual(match('AGS TV The office Digital Versions', 'Anti Gray Serum').titles, ['Office 60s'], 'Anti Gray Serum = Anti-Gray Serum');
  assert.deepStrictEqual(match("All Products | Meta | Digital Version of TV Commercial for New Year's Sale", 'Multiple Products').titles, ["New Year's Sale 30s (NEWYEAR)"]);
  assert.deepStrictEqual(match('Gravité | Youtube | Google | Gravité TV Digital Wives New Hook — Pretend x2 Sizes', 'Gravité').titles, ['Your Wife Is Lying 60s V1'], 'the plain version, not LP 2');
  const why = match('Gravité | Meta | Claude | Gravite Why would you AI project- Digital Versions', 'Gravité');
  assert.deepStrictEqual(why.titles, ['Chosen AI 60s V1 Why Would You']);
  assert.strictEqual(why.production_id, 'PRD26-23');
});

test('the only commercial of a product, and tickets that name several', () => {
  assert.deepStrictEqual(match('Hand Cream | Meta | Claude | Hand Cream Digital versions', 'Hand Cream').titles, ['Hand Cream AI 60s']);
  assert.deepStrictEqual(match('Varros | TV to Meta | Meta | Varros TV to Digital — particleformen.com URL x3 Sizes', 'Varros').titles, ['Masquerade 60s']);
  assert.deepStrictEqual(match('Face Cream | Meta & YouTube | Digital Version of 2 Rush Commercials', 'Face Cream').titles, ['Rush Gym', 'Rush Suit']);
  assert.deepStrictEqual(match('Face Cream | Phil Simms | Digital | Phil Simms Tv commercials digital versions', 'Face Cream').titles, ['Phil Simms Protection 60s', 'Phil Simms Turning 70 60s']);
  const derm = match('Face Cream | Jason Neustadter | Meta | Dermatologist Digital Versions', 'Face Cream');
  assert.deepStrictEqual(derm.titles, ['Dermatologist Best Version 60s', 'Dermatologist The Truth 60s']);
  assert.strictEqual(derm.production_id, 'PRD26-34');
});

test('a production by that name when no commercial has it', () => {
  const bday = match('Face Cream | Claude | Face Cream TV to Digital The Birthday Party Digital Versions', 'Face Cream');
  assert.strictEqual(bday.production_id, 'PRD26-83');
  assert.deepStrictEqual(bday.titles, []);
  const triple = match('Face Cream | Claude | The Triple Threat- Digital versions', 'Face Cream');
  assert.strictEqual(triple.production_id, 'PRD26-73');
  assert.deepStrictEqual(triple.titles, ['Three Problems 60s'], "the production's commercial");
  assert.strictEqual(match('Face Cream | Claude | Comedy digital versions', 'Face Cream').production_id, 'PRD26-38');
  assert.strictEqual(match("Gravité | TV to Meta | Youtube | Gravité TV to Digital She Won't Have To — YouTube & Meta Resizes x2 Sites", 'Gravité').production_id, 'PRD26-41');
});

test('close calls are left for an editor, never guessed', () => {
  const none = (name, product) => { const m = match(name, product); assert.deepStrictEqual([m.titles, m.production_id], [[], null], name); return m; };
  none('Face Cream | META | You Look Different AI Video Digital Versions', 'Face Cream');
  none('Face Cream - Cavemen - Digital Versions', 'Face Cream');
  none('Digital Versions of Gravite TV Commercials (copy)', 'Gravité');
  none('TV Commercial For Digital - Michael Harpaz', 'Face Cream');
  assert.ok(none('Face Cream | YouTube | Testimonial 30 sec Trigger Digital version', 'Face Cream').suggestions.length >= 2, 'with suggestions');
  assert.ok(none('Digital Versions Gravité Testimonials', 'Gravité').suggestions.length === 2);
});

test('which spot a file in a shared folder is', () => {
  assert.strictEqual(variantOf('FaceCream_PhilSimmsAntiAging_9x16_V1_Omri.mp4'), 'Phil Simms Anti Aging');
  assert.strictEqual(variantOf('DIGITAL version_Chorus_4x5_Isaac.mp4'), 'Chorus');
  assert.strictEqual(variantOf('FaceCream_DigitalRushGym_16X9_V1_Matan.mp4'), 'Rush Gym');
  assert.strictEqual(variantOf('Gravité  Claude  The Heart Rate Test digital versions 16x9_Doron.mp4'), 'The Heart Rate Test');
  assert.strictEqual(variantOf('Face Cream Claude Face Cream TV to Digital The Birthday Party Digital Versions_4x5_Doron.mp4'), 'The Birthday Party');
  assert.strictEqual(variantOf('FaceCream_DermatologistDigitalVersionTheConfession_9x16_V1_Omri.mp4'), 'Dermatologist The Confession');
  assert.strictEqual(familyOf('Chosen AI 60s V1 Why Would You'), 'chosen ai why would you');
  assert.strictEqual(familyOf('The Heart Rate Test 60s version #2 (toned down)'), 'the heart rate test');
});
