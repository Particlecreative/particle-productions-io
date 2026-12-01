import { useEffect, useRef, useState } from 'react';

// An "our own" card's face (Tomer, 1 Dec 2026): the designer's ad as copied from Figma, with the new copy and photo,
// drawn in the browser from the same spec the Figma plugin draws. Fonts fall back when the browser doesn't have the
// designer's — Figma gets the real ones.

const rgba = (c = {}, o = 1) => `rgba(${Math.round((c.r ?? 0) * 255)}, ${Math.round((c.g ?? 0) * 255)}, ${Math.round((c.b ?? 0) * 255)}, ${Math.round(((c.a ?? 1) * o) * 1000) / 1000})`;

function background(paints = [], ctx) {
  const layers = [];
  for (const p of paints) {   // Figma lists the bottom paint first; CSS wants the top one first (unshift)
    if (p.type === 'SOLID') layers.unshift({ bg: `linear-gradient(${rgba(p.color, p.opacity)}, ${rgba(p.color, p.opacity)})` });
    else if (/^GRADIENT_/.test(p.type) && p.handles?.length >= 2) {
      const [a, b] = p.handles;
      const deg = Math.round((Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI + 90);
      layers.unshift({ bg: `linear-gradient(${deg}deg, ${(p.stops || []).map(s => `${rgba(s.color, p.opacity ?? 1)} ${Math.round(s.position * 100)}%`).join(', ')})` });
    } else if (p.type === 'IMAGE') {
      const url = p.image != null ? ctx.photo : ctx.refs?.[p.ref];
      if (url && p.scaleMode === 'CROP' && p.transform) {
        // the designer's crop: transform maps the layer to the part of the picture it shows
        const [[a, , tx], [, d, ty]] = p.transform;
        const pos = (t, k) => (k >= 0.999 ? 0 : Math.round((t / (1 - k)) * 1000) / 10);
        layers.unshift({ bg: `url("${url}")`, size: `${Math.round(10000 / a) / 100}% ${Math.round(10000 / d) / 100}%`, position: `${pos(tx, a)}% ${pos(ty, d)}%` });
      } else if (url) layers.unshift({ bg: `url("${url}")`, size: p.scaleMode === 'FIT' ? 'contain' : 'cover' });
    }
  }
  if (!layers.length) return {};
  return { backgroundImage: layers.map(l => l.bg).join(', '), backgroundSize: layers.map(l => l.size || 'cover').join(', '), backgroundPosition: layers.map(l => l.position || 'center').join(', '), backgroundRepeat: 'no-repeat' };
}

function shadows(effects = []) {
  const s = effects.filter(e => /SHADOW/.test(e.type)).map(e => `${e.type === 'INNER_SHADOW' ? 'inset ' : ''}${e.offset?.x || 0}px ${e.offset?.y || 0}px ${e.radius || 0}px ${e.spread || 0}px ${rgba(e.color)}`);
  const blur = effects.find(e => e.type === 'LAYER_BLUR');
  const bblur = effects.find(e => e.type === 'BACKGROUND_BLUR');
  return { ...(s.length ? { boxShadow: s.join(', ') } : {}), ...(blur ? { filter: `blur(${blur.radius / 2}px)` } : {}), ...(bblur ? { backdropFilter: `blur(${bblur.radius / 2}px)` } : {}) };
}

const CASE = { UPPER: 'uppercase', LOWER: 'lowercase', TITLE: 'capitalize' };
function Text({ n }) {
  const st = n.style || {};
  const fill = (n.fills?.length ? n.fills : st.fills || []).find(p => p.type === 'SOLID');
  const accentId = n.overrides ? Object.entries(n.overrides.reduce((m, id) => (id ? { ...m, [id]: (m[id] || 0) + 1 } : m), {})).sort((a, b) => b[1] - a[1])[0]?.[0] : null;
  const accent = accentId ? n.table?.[accentId]?.fills?.find(p => p.type === 'SOLID') : null;
  const parts = n.replaced ? String(n.chars).split('**') : [String(n.chars)];
  const lh = st.lineHeight ? (st.lineHeight.unit === 'PIXELS' ? `${st.lineHeight.value}px` : `${st.lineHeight.value}%`) : '1.15';
  return (
    <div style={{
      position: 'absolute', left: n.x, top: n.y, width: n.w, minHeight: n.h, color: fill ? rgba(fill.color, fill.opacity) : '#fff', opacity: n.opacity ?? 1,
      fontFamily: `"${st.family || 'Inter'}", "Anton", "Oswald", "Bebas Neue", Impact, "Arial Narrow", sans-serif`, fontWeight: st.weight || 400, fontStyle: st.italic ? 'italic' : 'normal',
      fontSize: st.size || 24, lineHeight: lh, letterSpacing: st.tracking ? `${st.tracking}px` : undefined, textAlign: (st.align || 'LEFT').toLowerCase().replace('justified', 'justify'),
      textTransform: CASE[st.textCase] || 'none', whiteSpace: 'pre-wrap', overflowWrap: 'break-word',
      display: 'flex', flexDirection: 'column', justifyContent: st.valign === 'CENTER' ? 'center' : st.valign === 'BOTTOM' ? 'flex-end' : 'flex-start',
    }}>
      <span>{parts.map((p, i) => (i % 2 === 1 && accent ? <span key={i} style={{ color: rgba(accent.color, accent.opacity) }}>{p}</span> : <span key={i}>{p}</span>))}</span>
    </div>
  );
}

function Node({ n, ctx }) {
  if (n.type === 'TEXT') return <Text n={n} />;
  const base = { position: 'absolute', left: n.x, top: n.y, width: n.w, height: n.h, opacity: n.opacity ?? 1 };
  if (n.type === 'SVG') {
    const svg = ctx.svgs?.[n.id];
    return svg ? <img alt="" src={`data:image/svg+xml;utf8,${encodeURIComponent(svg)}`} style={base} /> : null;
  }
  const radius = n.type === 'ELLIPSE' ? '50%' : n.radii ? n.radii.map(r => `${r}px`).join(' ') : n.radius ? `${n.radius}px` : undefined;
  const stroke = n.strokes?.find(p => p.type === 'SOLID');
  return (
    <div style={{ ...base, ...background(n.fills, ctx), ...shadows(n.effects), borderRadius: radius, overflow: n.clips ? 'hidden' : 'visible',
      ...(stroke ? { boxShadow: `inset 0 0 0 ${n.strokeWeight || 1}px ${rgba(stroke.color, stroke.opacity)}` } : {}) }}>
      {(n.children || []).map(c => <Node key={c.id} n={c} ctx={ctx} />)}
    </div>
  );
}

/** preview: { w, h, spec, refs, svgs } · photo: the new photo's URL (fetched with the sign-in header by the caller). */
export default function CloneView({ preview, photo }) {
  const box = useRef(null);
  const [scale, setScale] = useState(0.3);
  useEffect(() => {
    const el = box.current;
    if (!el) return undefined;
    const fit = () => setScale(Math.min(el.clientWidth / preview.w, el.clientHeight / preview.h) || 0.3);
    fit();
    const ro = new ResizeObserver(fit); ro.observe(el);
    return () => ro.disconnect();
  }, [preview.w, preview.h]);
  const ctx = { refs: preview.refs || {}, svgs: preview.svgs || {}, photo };
  const s = preview.spec;
  return (
    <div ref={box} className="w-full h-full relative overflow-hidden flex items-center justify-center" aria-label="Preview of the copied ad">
      <div style={{ width: preview.w * scale, height: preview.h * scale, position: 'relative', flex: 'none' }}>
        <div style={{ position: 'absolute', left: 0, top: 0, width: preview.w, height: preview.h, transform: `scale(${scale})`, transformOrigin: '0 0', overflow: 'hidden', ...background(s.fills, ctx) }}>
          {(s.children || []).map(c => <Node key={c.id} n={c} ctx={ctx} />)}
        </div>
      </div>
    </div>
  );
}
