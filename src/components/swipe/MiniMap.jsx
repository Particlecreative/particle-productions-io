import { useMemo, useRef, useState } from 'react';

/**
 * A map of the target Figma page: real sections as grey blocks (names on hover), month headers as bands, and the new
 * section as a safe-yellow outline breathing in its slot — the only ambient motion on the screen, and it stops after
 * three cycles. Admins can drag the outline to another spot (stored as a correction).
 * view 'row' zooms to the row the new section joins; 'page' shows the whole page.
 */
export default function MiniMap({ nodes = [], slot, view = 'row', canDrag = false, onDrop }) {
  const svg = useRef(null);
  const [drag, setDrag] = useState(null);   // { dx, dy, x, y }
  const pos = drag ? { x: drag.x, y: drag.y } : slot;

  const box = useMemo(() => {
    const all = [...nodes, ...(slot ? [slot] : [])].filter(n => n.w > 0 && n.h > 0);
    if (!all.length) return { x: 0, y: 0, w: 1000, h: 600 };
    let pool = all;
    if (view === 'row' && slot) {
      const band = slot.h * 1.6;
      pool = all.filter(n => n.y + n.h > slot.y - band && n.y < slot.y + slot.h + band * 0.3);
      if (pool.length < 2) pool = all;
    }
    const x0 = Math.min(...pool.map(n => n.x)); const y0 = Math.min(...pool.map(n => n.y));
    const x1 = Math.max(...pool.map(n => n.x + n.w)); const y1 = Math.max(...pool.map(n => n.y + n.h));
    const pad = Math.max(x1 - x0, y1 - y0) * 0.04;
    return { x: x0 - pad, y: y0 - pad, w: x1 - x0 + pad * 2, h: Math.max(y1 - y0 + pad * 2, (x1 - x0) * 0.18) };
  }, [nodes, slot, view]);

  const toPage = (e) => {
    const r = svg.current.getBoundingClientRect();
    return { x: box.x + ((e.clientX - r.left) / r.width) * box.w, y: box.y + ((e.clientY - r.top) / r.height) * box.h };
  };
  const down = (e) => {
    if (!canDrag || !slot) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const p = toPage(e);
    setDrag({ dx: p.x - slot.x, dy: p.y - slot.y, x: slot.x, y: slot.y });
  };
  const move = (e) => { if (!drag) return; const p = toPage(e); setDrag(d => ({ ...d, x: Math.round(p.x - d.dx), y: Math.round(p.y - d.dy) })); };
  const up = () => { if (!drag) return; const d = drag; setDrag(null); if (Math.abs(d.x - slot.x) > 20 || Math.abs(d.y - slot.y) > 20) onDrop?.({ x: d.x, y: d.y }); };
  const stroke = box.w / 300;

  return (
    <svg ref={svg} className="sw-map" viewBox={`${box.x} ${box.y} ${box.w} ${box.h}`} preserveAspectRatio="xMidYMid meet" role="img"
      aria-label={slot ? `The new section goes ${Math.round(slot.x)}, ${Math.round(slot.y)} on this page` : 'Page map'}
      onPointerMove={move} onPointerUp={up} onPointerLeave={up} style={{ aspectRatio: `${box.w} / ${box.h}`, maxHeight: 360 }}>
      {nodes.map(n => (
        <rect key={n.id} x={n.x} y={n.y} width={n.w} height={n.h} rx={stroke * 2} className={n.type === 'SECTION' ? 'sec' : 'band'}>
          <title>{String(n.name || '').replace(/&amp;/g, '&')}</title>
        </rect>
      ))}
      {pos && (
        <rect x={pos.x} y={pos.y} width={slot.w} height={slot.h} rx={stroke * 2} strokeWidth={stroke * 2.2}
          className={`slot ${canDrag ? 'drag' : ''} ${drag ? 'dragging' : ''}`} onPointerDown={down}>
          <title>The new section{canDrag ? ' — drag to move it' : ''}</title>
        </rect>
      )}
    </svg>
  );
}
