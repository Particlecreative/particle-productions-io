/**
 * SWIPE 🃏 — fonts. Figma always gets the team's real fonts (read from the page's own ads). The browser shows the same
 * family when CP can load it, else a stand-in with the same letter widths, so the measured lines hold in Figma too
 * (Neue Haas Grotesk → Helvetica/Arial are metric twins). The plugin still re-fits a line that comes out wider.
 */
const WEB = [
  [/^sofia sans extra condensed$/i, "'Sofia Sans Extra Condensed', 'Arial Narrow', sans-serif", null],
  [/^sofia sans condensed$/i, "'Sofia Sans Condensed', 'Sofia Sans Extra Condensed', sans-serif", null],
  [/^sofia sans$/i, "'Sofia Sans', Inter, sans-serif", null],
  [/^inter( display)?$/i, 'Inter, sans-serif', null],
  [/^epilogue$/i, 'Epilogue, Inter, sans-serif', null],
  [/neue haas|helvetica|haas grot/i, "'Neue Haas Grotesk Display Pro', 'Helvetica Neue', Helvetica, Arial, sans-serif", 'Helvetica'],
  [/kurdis|druk|compressed|extra ?condensed|condensed/i, "'Sofia Sans Extra Condensed', 'Arial Narrow', sans-serif", 'Sofia Sans Extra Condensed'],
  [/general sans|satoshi|switzer|manrope|dm sans|poppins|montserrat|gilroy|graphik|circular|sf pro|arial/i, 'Inter, Arial, sans-serif', 'Inter'],
];
const WEIGHT = [[/thin|hairline/i, 100], [/extra ?light|ultra ?light/i, 200], [/light/i, 300], [/semi ?bold|demi ?bold/i, 600], [/extra ?bold|heavy/i, 800], [/black|ultra(?! ?light)/i, 900], [/bold/i, 700], [/medium/i, 500]];

export function weightOf(style = 'Regular') {
  for (const [re, w] of WEIGHT) if (re.test(style)) return w;
  return 400;
}

/** A Figma font (family + style) → how the browser shows it. */
export function webFont(family, style) {
  const f = String(family || 'Inter');
  const hit = WEB.find(([re]) => re.test(f));
  return {
    family: f, style: style || 'Regular',
    css: hit ? hit[1] : `'${f.replace(/'/g, '')}', Inter, sans-serif`,
    weight: weightOf(style), italic: /italic|oblique/i.test(style || ''),
    stand_in: hit ? hit[2] : 'Inter',
  };
}

const DEFAULTS = {
  headline: { family: 'Sofia Sans Extra Condensed', style: 'Black', text_case: 'UPPER' },
  body: { family: 'Inter', style: 'Medium' },
  cta: { family: 'Inter', style: 'Bold' },
};

/** The page's house style (house.js) → the three fonts a draft uses, each with its browser twin. */
export function fontsFor(house) {
  const R = house?.roles || {};
  const head = R.headline || DEFAULTS.headline;
  const body = R.subhead || R.body || DEFAULTS.body;
  const cta = R.cta || { family: body.family, style: /bold|black|heavy/i.test(body.style) ? body.style : 'Bold' };
  return {
    headline: { ...webFont(head.family, head.style), upper: (head.text_case || 'UPPER') === 'UPPER', tracking: Number(head.letter_spacing) || 0 },
    body: { ...webFont(body.family, body.style), upper: body.text_case === 'UPPER' },
    cta: { ...webFont(cta.family, cta.style), upper: cta.text_case === 'UPPER' },
    from_page: !!R.headline,
  };
}

/** Wait until the browser has every font a set of drafts uses. */
export async function fontsReady(fonts) {
  if (typeof document === 'undefined' || !document.fonts) return;
  const want = Object.values(fonts).filter(f => f && f.css);
  await Promise.all(want.map(f => document.fonts.load(`${f.italic ? 'italic ' : ''}${f.weight} 100px ${f.css}`).catch(() => null)));
  await document.fonts.ready;
}
