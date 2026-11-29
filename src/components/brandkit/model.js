// Brand kit — pure helpers shared by the page and its panels (29 Nov 2026).

export const TABS = [
  { key: 'overview', label: 'Overview' },
  { key: 'logos', label: 'Logos' },
  { key: 'products', label: 'Products & 3D' },
  { key: 'motion', label: 'Motion & video' },
  { key: 'backgrounds', label: 'Backgrounds' },
  { key: 'fonts', label: 'Fonts' },
  { key: 'guidelines', label: 'Guidelines' },
  { key: 'copy', label: 'Copy rules' },
  { key: 'all', label: 'All files' },
];
export const FILE_TABS = new Set(['logos', 'products', 'motion', 'backgrounds', 'fonts', 'all']);

export const SECTIONS = [
  ['logos', 'Logos'], ['products', 'Products & 3D'], ['motion', 'Motion & video'], ['social', 'Social & CTAs'],
  ['backgrounds', 'Backgrounds'], ['photos', 'Photos'], ['fonts', 'Fonts'], ['other', 'Other'],
];
const SECTION_TAB = { logos: 'logos', products: 'products', motion: 'motion', social: 'motion', backgrounds: 'backgrounds', photos: 'backgrounds', fonts: 'fonts', other: null };

/** Which tab a file lives in (besides "All files"). */
export function tabOf(file, sectionOf) {
  if (file.kind === 'font') return 'fonts';
  return SECTION_TAB[sectionOf(file.src)] || null;
}

const THUMB_EXT = new Set(['jpg', 'jpeg', 'png', 'gif', 'webp', 'tif', 'tiff', 'bmp', 'pdf']);
const BROWSER_IMG = new Set(['jpg', 'jpeg', 'png', 'gif', 'webp', 'svg']);
export const PLAYABLE = new Set(['mp4', 'm4v', 'webm', 'mov']);

/** How a file previews: 'thumb' (server picture), 'svg' (the file itself), 'font', 'video' (poster + hover-play), or null. */
export function previewKind(f) {
  if (f.ext === 'svg') return 'svg';
  if (f.kind === 'font') return 'font';
  if (f.kind === 'video') return 'video';
  if (THUMB_EXT.has(f.ext)) return 'thumb';
  return null;
}
export const fullImageOk = (f) => BROWSER_IMG.has(f.ext) && f.size < 25 * 1024 * 1024;

/** Signed URL for a file's thumb / view / download (fixture files carry their own). */
export function fileUrl(assets, f, variant) {
  if (!f) return null;
  if (f.fx) return f.fx[variant] ?? (variant === 'download' ? null : f.fx.thumb || null);
  if (!assets?.token) return null;
  return `/api/studio/brand/f/${f.id}/${variant}?bt=${encodeURIComponent(assets.token)}`;
}
export function pageUrl(assets, n) {
  if (assets?.fxPages) return assets.fxPages[n - 1] || null;
  return assets?.token ? `/api/studio/brand/page/${n}?bt=${encodeURIComponent(assets.token)}` : null;
}

export function formatBytes(n) {
  if (!n) return '—';
  const u = ['B', 'KB', 'MB', 'GB'];
  let i = 0;
  let v = n;
  while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
  return `${v >= 100 || i === 0 ? Math.round(v) : v.toFixed(1)} ${u[i]}`;
}
export const KIND_LABEL = { image: 'Image', vector: 'Vector', pdf: 'PDF', video: 'Video', audio: 'Audio', font: 'Font', project: 'Project file', '3d': '3D / render source', archive: 'Archive', lut: 'LUT', doc: 'Document', other: 'File' };
export const EXT_TONE = {
  svg: '#0808f8', png: '#00a37a', jpg: '#00a37a', jpeg: '#00a37a', pdf: '#e2445c', mp4: '#a25ddc', mov: '#a25ddc', zip: '#7a7f99',
  ttf: '#ff7a00', otf: '#ff7a00', aep: '#5b2bd8', prproj: '#5b2bd8', c4d: '#1f6feb', blend: '#ff6a00', tif: '#00a37a', tiff: '#00a37a', exr: '#6e7781', psd: '#1f6feb', cube: '#6e7781',
};

/** Free-text search: every word must match the name, folders, product, tags, type. */
export function matcher(q) {
  const words = String(q || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').split(/\s+/).filter(Boolean);
  if (!words.length) return () => true;
  return (f) => {
    const hay = (f._hay ||= `${f.name} ${f.group} ${f.path} ${f.product || ''} ${(f.tags || []).join(' ')} ${f.ext} ${KIND_LABEL[f.kind] || ''} ${f.font ? `${f.font.family} ${f.font.style}` : ''}`
      .toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, ''));
    return words.every(w => hay.includes(w));
  };
}

/** Logos in white on a transparent background read on navy; everything else on a light checkerboard. */
export function autoBg(f) {
  const n = f.name.toLowerCase();
  if (/\bwhite\b/.test(n) && /transparent/.test(n)) return 'dark';
  if (f.kind === 'image' || f.kind === 'vector') return 'checker';
  return 'light';
}
export const BG_CLASS = {
  light: 'bg-[#f4f5f8]',
  dark: 'bg-[#030b2e]',
  checker: 'bk-checker',
  blue: 'bg-[#0808f8]',
};

/** Font files → families with their styles (copies in two folders count once). */
export function fontFamilies(files) {
  const fams = new Map();
  for (const f of files) {
    if (f.kind !== 'font' || !f.font) continue;
    const fam = fams.get(f.font.family) || { family: f.font.family, styles: new Map() };
    if (!fam.styles.has(f.font.style)) fam.styles.set(f.font.style, f);
    fams.set(f.font.family, fam);
  }
  const order = (s) => {
    const w = ['thin', 'extra light', 'light', 'regular', 'roman', 'italic', 'medium', 'semi bold', 'bold', 'extra bold', 'black', 'variable'];
    const k = s.toLowerCase().replace(/ italic$/, '');
    const i = w.indexOf(k);
    return (i < 0 ? 50 : i) * 2 + (/italic/i.test(s) ? 1 : 0);
  };
  return [...fams.values()].map(f => ({ family: f.family, styles: [...f.styles.entries()].sort((a, b) => order(a[0]) - order(b[0])).map(([style, file]) => ({ style, file })) }))
    .sort((a, b) => b.styles.length - a.styles.length || a.family.localeCompare(b.family));
}
/** CSS weight / style for a style name ("Semi Bold Italic" → 600 italic). */
export function cssWeight(style) {
  const s = String(style).toLowerCase();
  const w = /thin|hairline/.test(s) ? 100 : /extra ?light|ultra ?light/.test(s) ? 200 : /light/.test(s) ? 300 : /semi ?bold|demi/.test(s) ? 600
    : /extra ?bold|ultra ?bold/.test(s) ? 800 : /black|heavy/.test(s) ? 900 : /bold/.test(s) ? 700 : /medium/.test(s) ? 500 : 400;
  return { weight: w, italic: /italic|oblique/.test(s) };
}

// ── Colour maths for the palette ──
export function hexToRgb(hex) {
  const h = String(hex).replace('#', '');
  return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16));
}
function lum([r, g, b]) {
  const c = [r, g, b].map(v => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
export function contrast(a, b) {
  const [l1, l2] = [lum(hexToRgb(a)), lum(hexToRgb(b))].sort((x, y) => y - x);
  return (l1 + 0.05) / (l2 + 0.05);
}
/** The readable text colour on a swatch and its WCAG grade. */
export function inkOn(hex) {
  const w = contrast(hex, '#ffffff');
  const k = contrast(hex, '#030b2e');
  const ink = w >= k ? '#ffffff' : '#030b2e';
  const r = Math.max(w, k);
  return { ink, ratio: r, grade: r >= 7 ? 'AAA' : r >= 4.5 ? 'AA' : r >= 3 ? 'AA large' : '—' };
}

export const ago = (iso) => {
  if (!iso) return 'never';
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (m < 2) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 36) return `${h} h ago`;
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
};
