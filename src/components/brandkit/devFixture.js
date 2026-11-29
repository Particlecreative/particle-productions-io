// Brand kit — local preview data only (npm run dev without the API). The folders mirror the real Dropbox structure;
// every picture is a drawn stand-in (no real files), so the page can be tried end to end on a laptop.
const svgUrl = (svg) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
const NAVY = '#030b2e';
const BLUE = '#0808f8';

function atom(x, y, s, fill) {
  return `<g transform="translate(${x} ${y}) scale(${s})"><circle cx="78" cy="88" r="52" fill="none" stroke="${fill}" stroke-width="16"/><circle cx="134" cy="50" r="34" fill="${fill}"/><circle cx="40" cy="128" r="14" fill="${fill}"/></g>`;
}
function wordmark(fg, bg, withSymbol) {
  const back = bg ? `<rect width="640" height="200" fill="${bg}"/>` : '';
  const sym = withSymbol ? atom(28, 52, 0.62, fg) : '';
  const x = withSymbol ? 365 : 320;
  return svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 200">${back}${sym}<text x="${x}" y="122" text-anchor="middle" font-family="Helvetica Neue, Helvetica, Arial, sans-serif" font-size="66" font-weight="500" letter-spacing="15" fill="${fg}">PARTICLE</text></svg>`);
}
function symbolP(fg, bg) {
  const back = bg ? `<rect width="300" height="300" fill="${bg}"/>` : '';
  return svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 300">${back}<circle cx="150" cy="150" r="104" fill="${fg}"/><text x="150" y="196" text-anchor="middle" font-family="Helvetica, Arial" font-size="138" font-weight="900" fill="${bg && bg !== fg ? bg : (fg === '#ffffff' ? NAVY : '#ffffff')}">P</text></svg>`);
}
function bottle(name, color, view) {
  const shapes = {
    Front: `<rect x="215" y="150" width="170" height="330" rx="34" fill="url(#g)"/><rect x="255" y="96" width="90" height="62" rx="12" fill="${NAVY}"/>`,
    Angle: `<g transform="rotate(-12 300 320)"><rect x="215" y="150" width="170" height="330" rx="34" fill="url(#g)"/><rect x="255" y="96" width="90" height="62" rx="12" fill="${NAVY}"/></g>`,
    Jar: `<rect x="170" y="250" width="260" height="210" rx="40" fill="url(#g)"/><rect x="160" y="205" width="280" height="62" rx="20" fill="#c9ccd6"/>`,
  };
  return svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 600"><defs><linearGradient id="g" x1="0" x2="1"><stop offset="0" stop-color="${color}"/><stop offset=".55" stop-color="${color}" stop-opacity=".82"/><stop offset="1" stop-color="${NAVY}"/></linearGradient></defs><ellipse cx="300" cy="505" rx="150" ry="20" fill="#000" opacity=".12"/>${shapes[view] || shapes.Front}<text x="300" y="${view === 'Jar' ? 370 : 330}" text-anchor="middle" font-family="Helvetica, Arial" font-size="20" font-weight="700" letter-spacing="5" fill="#fff">PARTICLE</text><text x="300" y="${view === 'Jar' ? 398 : 358}" text-anchor="middle" font-family="Helvetica, Arial" font-size="15" fill="#fff" opacity=".85">${name.toUpperCase()}</text></svg>`);
}
function background(i) {
  const hues = [['#0808f8', '#030b2e'], ['#6fcfeb', '#0808f8'], ['#c19ade', '#030b2e'], ['#0a1a7a', '#030b2e'], ['#e9efff', '#b9c8ff']];
  const [a, b] = hues[i % hues.length];
  return svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 900"><defs><radialGradient id="r" cx="${30 + (i * 17) % 50}%" cy="35%" r="90%"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></radialGradient></defs><rect width="1600" height="900" fill="url(#r)"/>${atom(1080, 420 - (i % 3) * 80, 2.6, 'rgba(255,255,255,.12)')}<text x="90" y="820" font-family="Helvetica Neue, Arial" font-size="40" letter-spacing="12" fill="rgba(255,255,255,.75)">PARTICLE</text></svg>`);
}
function poster(title, sub, color, ratio = '9x16') {
  const [w, h] = ratio === '16x9' ? [1600, 900] : ratio === '4x5' ? [800, 1000] : [720, 1280];
  return svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}"><defs><linearGradient id="v" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${color}"/><stop offset="1" stop-color="${NAVY}"/></linearGradient></defs><rect width="${w}" height="${h}" fill="url(#v)"/>${atom(w * 0.55, h * 0.12, w / 420, 'rgba(255,255,255,.14)')}<text x="${w / 2}" y="${h * 0.56}" text-anchor="middle" font-family="Helvetica Neue, Arial" font-size="${w / 11}" font-weight="700" fill="#fff">${title}</text><text x="${w / 2}" y="${h * 0.56 + w / 9}" text-anchor="middle" font-family="Helvetica Neue, Arial" font-size="${w / 24}" fill="rgba(255,255,255,.75)">${sub}</text><text x="${w / 2}" y="${h * 0.9}" text-anchor="middle" font-family="Helvetica Neue, Arial" font-size="${w / 20}" letter-spacing="${w / 80}" fill="#fff">PARTICLE</text></svg>`);
}
function page(n) {
  const pages = [
    ['PARTICLE', 'Brand guidelines', NAVY, '#fff'],
    ['01. Logotype', 'Primary identifier, wordmark', '#f1f1f3', NAVY],
    ['01. Clear space', 'X = the height of the “P”', '#f1f1f3', NAVY],
    ['01. Logo variations', 'Positive · negative · Soft Blue', '#f1f1f3', NAVY],
    ['02. Primary palette', 'Dark Blue · Soft Blue · Gray', BLUE, '#fff'],
    ['02. Secondary palette', 'Light Blue · Orange Radiant · Soft Purple', '#ff5100', '#fff'],
    ['03. Typography', 'Neue Haas Grotesk · Roboto', '#e8e8ef', NAVY],
    ['04. Graphic element', 'The atom', '#f1f1f3', NAVY],
  ];
  const [t, s, bg, ink] = pages[(n - 1) % pages.length];
  return svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 900"><rect width="1600" height="900" fill="${bg}"/>${atom(1050, 230, 2.2, ink === '#fff' ? 'rgba(255,255,255,.18)' : 'rgba(3,11,46,.9)')}<text x="90" y="130" font-family="Helvetica Neue, Arial" font-size="44" fill="${ink}">${t}</text><text x="90" y="200" font-family="Helvetica Neue, Arial" font-size="30" fill="${ink}" opacity=".7">${s}</text><text x="90" y="820" font-family="Helvetica Neue, Arial" font-size="34" letter-spacing="12" fill="${ink}">PARTICLE</text></svg>`);
}

const DAY = 86400000;
let seq = 0;
const id = () => `fx${String(++seq).padStart(18, '0')}`;
const iso = (daysAgo) => new Date(Date.now() - daysAgo * DAY).toISOString();

export function fixtureBrandAssets() {
  seq = 0;
  const files = [];
  const add = (src, path, size, extra = {}) => {
    const name = path.split('/').pop();
    const ext = name.split('.').pop().toLowerCase();
    files.push({ id: id(), src, path, name, ext, size, modified: iso(extra.age ?? 40), ready: true, group: '', ...extra });
  };
  // Logos — the wordmark and the wordmark with the symbol, every colour / background, SVG · PNG · PDF
  const VARIANTS = [['Black', 'Transparent', NAVY, null], ['Black', 'White', NAVY, '#ffffff'], ['Primary Color', 'Transparent', BLUE, null], ['Primary Color', 'White', BLUE, '#ffffff'],
    ['White', 'Transparent', '#ffffff', null], ['White', 'Black', '#ffffff', NAVY], ['White', 'Primary Color', '#ffffff', BLUE]];
  for (const [src, label, sym] of [['s-logo', 'NEW Particle Logo', false], ['s-logosym', 'NEW Particle Logo with Symbol', true]]) {
    for (const [c, b, fg, bg] of VARIANTS) {
      const base = `${label} ${c} - ${b} Background`;
      const pic = wordmark(fg, bg, sym);
      const tags = [c === 'Primary Color' ? 'Primary colour' : c, b === 'Transparent' ? 'Transparent' : `On ${b === 'Primary Color' ? 'primary colour' : b.toLowerCase()}`];
      add(src, `/SVG/${base}.svg`, 6000, { kind: 'vector', tags, fx: { thumb: pic, view: pic }, age: 60 });
      add(src, `/PNG/${base}.png`, 84000, { kind: 'image', tags, fx: { thumb: pic, view: pic }, age: 60 });
      add(src, `/PDF/${base}.pdf`, 41000, { kind: 'pdf', tags, fx: { thumb: pic }, age: 60 });
    }
  }
  for (const [c, fg, bg] of [['Primary Color', BLUE, null], ['White', '#ffffff', NAVY], ['Black', NAVY, '#ffffff']]) {
    const pic = symbolP(fg, bg);
    add('s-logosym', `/PNG/Particle Symbol ${c} - ${bg ? (bg === NAVY ? 'Black' : 'White') : 'Transparent'} Background.png`, 52000, { kind: 'image', tags: [c === 'Primary Color' ? 'Primary colour' : c], fx: { thumb: pic, view: pic }, age: 58 });
  }
  add('s-logosym', '/NEW Particle logo with Symbol.zip', 1900000, { kind: 'archive', age: 58 });
  // 3D renders per product (+ the working files they come from)
  const PRODUCTS = [['Face Cream', '#e2445c'], ['Anti-Gray Serum', '#a25ddc'], ['Gravite', '#579bfc'], ['Hand Cream', '#ff7a00'], ['Shampoo', '#0808f8'], ['Neck Cream', '#00a37a'], ['Body Wash', '#1f6feb'], ['Sunscreen', '#ffb000'], ['Face Wash', '#00c875']];
  const LABEL = { 'Anti-Gray Serum': 'Anti Gray Serum', Gravite: 'Gravité', 'Face Wash': 'Face Wash Cleanser' };
  PRODUCTS.forEach(([p, color], k) => {
    const prod = LABEL[p] || p;
    for (const view of (k % 3 === 0 ? ['Front', 'Angle', 'Jar'] : ['Front', 'Angle'])) {
      const pic = bottle(prod, color, view);
      add('s-3d', `/Products/${p}/${p} ${view} Render 4K.png`, 6200000 + k * 90000, { kind: 'image', group: `Products › ${p}`, product: prod, fx: { thumb: pic, view: pic }, age: 10 + k * 3 });
    }
    add('s-3d', `/Products/${p}/${p}.c4d`, 48000000, { kind: '3d', group: `Products › ${p}`, product: prod, ready: false, age: 90 });
    add('s-3d', `/Products/${p}/tex/${p} label.png`, 3100000, { kind: 'image', group: `Products › ${p} › tex`, product: prod, ready: false, fx: { thumb: bottle(prod, color, 'Front') }, age: 90 });
  });
  for (const b of ['Starter Bundle', 'Essential Bundle', "Golfer's Bundle"]) {
    const pic = bottle(b, '#0a1a7a', 'Jar');
    add('s-3d', `/Bundles/${b}/${b} Hero.png`, 7400000, { kind: 'image', group: `Bundles › ${b}`, product: b, fx: { thumb: pic, view: pic }, age: 25 });
  }
  // Backgrounds
  for (let i = 1; i <= 10; i++) {
    const pic = background(i);
    add('s-bg', `/Particle Zoom Background ${String(i).padStart(2, '0')}.jpg`, 420000 + i * 1000, { kind: 'image', tags: ['16x9'], fx: { thumb: pic, view: pic }, age: 120 });
  }
  // Biomella CTA end cards
  for (const r of ['4x5', '9x16']) {
    for (let i = 1; i <= 4; i++) {
      add('s-cta', `/${r}/Biomella_CTA_${r}_V${i}.mp4`, 9800000, { kind: 'video', group: r, tags: [r], fx: { thumb: poster('Try Biomella', 'Face Cream · 30-day guarantee', '#5b2bd8', r) }, product: 'Face Cream', age: 4 + i });
    }
  }
  // Assets For All — the video team's motion library
  const AFA = [
    ['/3_TV/CTA/Render/Face Cream/FaceCream_TV_CTA_16x9.mp4', 'TV › CTA › Render › Face Cream', 'video', 'Order now', 'Face Cream', '#e2445c', '16x9'],
    ['/3_TV/CTA/Render/Gravite/Gravite_TV_CTA_16x9.mp4', 'TV › CTA › Render › Gravite', 'video', 'Order now', 'Gravité', '#579bfc', '16x9'],
    ['/3_TV/CTA/Render/IEFC/IEFC_TV_CTA_16x9.mp4', 'TV › CTA › Render › IEFC', 'video', 'Order now', 'Instant Eye Firming Cream', '#ff7a00', '16x9'],
    ['/3_TV/Lower Thirds/Deliverabels/Lower Third Testimonial.mov', 'TV › Lower Thirds › Deliverabels', 'video', 'Lower third', null, '#0a1a7a', '16x9'],
    ['/3_TV/Small Logo Animation/Deliverables/TV Logo Animation 2026.mov', 'TV › Small Logo Animation › Deliverables', 'video', 'Logo sting', null, BLUE, '16x9'],
    ['/3_TV/Bottom Bar Animation/06. DELIVERABLES/Bottom Bar 1080p.mov', 'TV › Bottom Bar Animation › Deliverables', 'video', 'Bottom bar', null, '#0a1a7a', '16x9'],
    ['/01_Brand Assets/Atom BG\'s Animation/06. DELIVERABLES/Atom BG Loop 9x16.mp4', 'Brand Assets › Atom BG\'s Animation › Deliverables', 'video', 'Atom loop', null, BLUE, '9x16'],
    ['/01_Brand Assets/Logo Animation InOut/07_Deliverables/Logo In-Out Alpha.mov', 'Brand Assets › Logo Animation InOut › Deliverables', 'video', 'Logo in / out', null, NAVY, '16x9'],
    ['/02_Marketing/Text Animation/Native/Native Text Style 01.mp4', 'Marketing › Text Animation › Native', 'video', 'Text style', null, '#6fcfeb', '9x16'],
    ['/02_Marketing/Atom Transition/Render/Atom Transition 9x16.mp4', 'Marketing › Atom Transition › Render', 'video', 'Transition', null, '#c19ade', '9x16'],
    ['/04_Social/02_Youtube/Deliverables/YouTube End Screen.mp4', 'Social › Youtube › Deliverables', 'video', 'Subscribe', null, '#e2445c', '16x9'],
  ];
  AFA.forEach(([path, group, kind, title, product, color, r], k) => add('s-afa', path, 24000000 + k * 3000000, { kind, group, tags: [r], product: product || undefined, fx: { thumb: poster(title, product || 'Particle', color, r) }, age: 6 + k * 4 }));
  for (const p of ['Face Cream', 'Gravité', 'Shampoo', 'Hand Cream']) {
    const pic = bottle(p, '#0808f8', 'Front');
    add('s-afa', `/01_Brand Assets/Product Sheets/${p} Product Sheet.png`, 2100000, { kind: 'image', group: 'Brand Assets › Product Sheets', product: p, fx: { thumb: pic, view: pic }, age: 30 });
  }
  for (const n of ['CTA.aep', 'Footer Animation.aep', 'LowerThirds.aep']) add('s-afa', `/3_TV/${n.replace('.aep', '')}/AE/${n}`, 32000000, { kind: 'project', group: `TV › ${n.replace('.aep', '')} › AE`, ready: false, age: 50 });
  add('s-afa', '/02_Marketing/Text Animation/Branded/Particle Brand LUT.cube', 330000, { kind: 'lut', group: 'Marketing › Text Animation › Branded', age: 70 });
  // Fonts (the motion templates' fonts) — rendered with the Sofia Sans the page already loads
  const SOFIA = ['Thin', 'ExtraLight', 'Light', 'Regular', 'Medium', 'SemiBold', 'Bold', 'ExtraBold', 'Black'];
  for (const st of SOFIA) {
    for (const it of ['', 'Italic']) {
      const file = `SofiaSans-${it ? (st === 'Regular' ? 'Italic' : `${st}Italic`) : st}.ttf`;
      const style = it ? (st === 'Regular' ? 'Italic' : `${st.replace(/([a-z])([A-Z])/g, '$1 $2')} Italic`) : st.replace(/([a-z])([A-Z])/g, '$1 $2');
      add('s-afa', `/01_Brand Assets/Logo Animation InOut/02_Assets/03_Fonts/Sofia sans/${file}`, 180000, { kind: 'font', group: 'Brand Assets › Logo Animation InOut › Assets › Fonts › Sofia sans', ready: false, font: { family: 'Sofia Sans', style }, fx: { family: 'Sofia Sans' }, age: 200 });
    }
  }
  add('s-afa', '/01_Brand Assets/Logo Animation InOut/02_Assets/03_Fonts/Sofia sans/SofiaSansExtraCondensed-VariableFont_wght.ttf', 240000, { kind: 'font', group: 'Brand Assets › Logo Animation InOut › Assets › Fonts › Sofia sans', ready: false, font: { family: 'Sofia Sans Extra Condensed', style: 'Variable' }, fx: { family: 'Sofia Sans Extra Condensed' }, age: 200 });
  for (const st of ['Regular', 'Bold', 'Oblique', 'Bold Oblique']) {
    add('s-afa', `/01_Brand Assets/Logo Animation InOut/02_Assets/03_Fonts/Helvetica/Helvetica${st === 'Regular' ? '' : `-${st.replace(' ', '')}`}.ttf`, 150000, { kind: 'font', group: 'Brand Assets › Logo Animation InOut › Assets › Fonts › Helvetica', ready: false, font: { family: 'Helvetica', style: st }, fx: { family: 'Helvetica' }, age: 200 });
  }
  const per = (s) => files.filter(f => f.src === s);
  const sources = [
    ['s-logosym', 'NEW Particle logo with Symbol', 'logos'], ['s-logo', 'New Particle Logo', 'logos'], ['s-3d', '3D Models', 'products'],
    ['s-bg', 'Zoom / Google Meet backgrounds', 'backgrounds'], ['s-cta', 'Biomella CTA', 'motion'], ['s-afa', 'Assets For All (video)', 'motion'],
  ].map(([sid, title, section], k) => ({ id: sid, title, section, url: `https://www.dropbox.com/scl/fo/demo${k}/folder?dl=0`, count: per(sid).length, size: per(sid).reduce((s, f) => s + f.size, 0), indexed_at: iso(0.08), error: null, truncated: false }));
  return { token: 'fixture', expires_at: iso(-0.5), indexing: false, sources, files, pages: 8, fxPages: Array.from({ length: 8 }, (_, k) => page(k + 1)) };
}

/** The kit's links as the demo stores them (the real ones live in the database, never in the code). */
export const DEMO_SOURCES = [
  { title: 'NEW Particle logo with Symbol', section: 'logos', url: 'https://www.dropbox.com/scl/fo/demo0/folder?dl=0' },
  { title: 'New Particle Logo', section: 'logos', url: 'https://www.dropbox.com/scl/fo/demo1/folder?dl=0' },
  { title: '3D Models', section: 'products', url: 'https://www.dropbox.com/scl/fo/demo2/folder?dl=0' },
  { title: 'Zoom / Google Meet backgrounds', section: 'backgrounds', url: 'https://www.dropbox.com/scl/fo/demo3/folder?dl=0' },
  { title: 'Biomella CTA', section: 'motion', url: 'https://www.dropbox.com/scl/fo/demo4/folder?dl=0' },
  { title: 'Assets For All (video)', section: 'motion', url: 'https://www.dropbox.com/scl/fo/demo5/folder?dl=0' },
];

/** The brand book's essentials — the same defaults the server uses (lib/studio/brandKit.js DEFAULT_GUIDE). */
export const DEMO_GUIDE = {
  palette: [
    { name: 'Dark Blue', hex: '#030b2e', role: 'primary', pantone: 'PANTONE 296 C', cmyk: '100 93 47 68' },
    { name: 'Soft Blue', hex: '#0808f8', role: 'primary', pantone: 'PANTONE 2728 C', cmyk: '93 75 0 0' },
    { name: 'Gray', hex: '#b7b7b7', role: 'primary', pantone: 'PANTONE Cool Gray 4 C', cmyk: '31 23 24 4' },
    { name: 'Light Blue', hex: '#6fcfeb', role: 'secondary', pantone: 'PANTONE 0821 C', cmyk: '55 0 8 0' },
    { name: 'Orange Radiant', hex: '#ff5100', role: 'secondary', pantone: 'PANTONE Orange 021 C', cmyk: '0 78 94 0' },
    { name: 'Soft Purple', hex: '#c19ade', role: 'secondary', pantone: 'PANTONE Violet 0631 C', cmyk: '31 45 0 0' },
  ],
  typefaces: [
    { name: 'Neue Haas Grotesk Display', role: 'Typeface 01 · brand', usage: 'Boxes, branding, marketing, products and print.', weights: ['Thin', 'Light', 'Roman', 'Medium', 'Bold', 'Black'], link: '' },
    { name: 'Roboto', role: 'Typeface 02 · digital', usage: 'The website and emails.', weights: ['Thin', 'Light', 'Regular', 'Medium', 'Bold', 'Black'], link: 'https://fonts.google.com/specimen/Roboto' },
  ],
  rules: [
    { title: 'Clear space', text: 'Keep a clear space of X on every side of the logo — X is the height of the “P” in PARTICLE, so it scales with the logo.' },
    { title: 'Minimum size', text: 'Never smaller than 215 px wide on screen or 45 mm in print.' },
    { title: 'Logo variations', text: 'Positive (Dark Blue on white), negative (white on Dark Blue), and white on Soft Blue. Nothing else.' },
    { title: 'Reduced logo', text: 'The “P” — alone or in a circle — is for small spaces: social avatars, favicons, app icons.' },
    { title: 'Graphic element', text: 'The atom shape (two circles and a ring) is the secondary identifier — across social, print and packaging.' },
    { title: 'Visual world', text: '3D shapes and science-led photography — bubbles, glass, liquid — in the brand blues.' },
  ],
  taglines: ['Science-Driven. Effortlessly Refined.', 'Empathise, restore, optimise, harmonise your skin.'],
  brandbook: { url: '', title: 'Particle Brand Guidelines', updated: '2025-09-09' },
};
