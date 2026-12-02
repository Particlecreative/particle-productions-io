// The shot list as a PDF, made in the browser (jsPDF is already in the app): one table per set-up in shooting order,
// with the frame when the picture's server lets the browser read it (otherwise the row simply has no picture).
import { shootingOrder, progressOf } from '../set/setLogic';
import { minutes as fmtMinutes } from './format';

async function toDataUrl(url, timeoutMs = 6000) {
  if (!url) return null;
  if (url.startsWith('data:image/')) return url;
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeoutMs);
    const r = await fetch(url, { mode: 'cors', signal: ctrl.signal });
    clearTimeout(t);
    if (!r.ok) return null;
    const blob = await r.blob();
    if (!/^image\/(png|jpe?g|webp)/.test(blob.type)) return null;
    return await new Promise((resolve) => { const fr = new FileReader(); fr.onload = () => resolve(fr.result); fr.onerror = () => resolve(null); fr.readAsDataURL(blob); });
  } catch { return null; }
}

/** set = GET /api/scripts-home/:id/set. Downloads "<title> — shot list.pdf". */
export async function downloadShotListPdf(set) {
  const { jsPDF } = await import('jspdf');
  const autoTable = (await import('jspdf-autotable')).default;
  const shoot = set?.shoot || {};
  const groups = shootingOrder(shoot, set?.ticks || {});
  if (!groups.length) throw new Error('This script has no shot list yet — turn on Shoot Mode first');
  const prog = progressOf(groups);
  const title = set?.script?.title || 'Script';

  // pictures, at most 6 at a time
  const shots = groups.flatMap(g => g.shots);
  const pics = {};
  for (let i = 0; i < shots.length; i += 6) {
    const batch = shots.slice(i, i + 6);
    const urls = await Promise.all(batch.map(s => toDataUrl(s.frame?.url)));
    batch.forEach((s, j) => { if (urls[j]) pics[s.id] = urls[j]; });
  }
  const withPics = Object.keys(pics).length > 0;

  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  doc.setFont('helvetica', 'bold'); doc.setFontSize(15);
  doc.text(title, 14, 15);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(110);
  const meta = [
    set?.script?.project_name, shoot.product,
    `${prog.total} shots in ${groups.length} set-up${groups.length === 1 ? '' : 's'}`,
    prog.done ? `${prog.done} done` : null,
    `Printed ${new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}`,
  ].filter(Boolean).join('  ·  ');
  doc.text(meta, 14, 21);
  if (shoot.cast?.length) doc.text(`Cast: ${shoot.cast.map(c => `${c.name}${c.description ? ` (${String(c.description).slice(0, 60)})` : ''}`).join('; ')}`.slice(0, 260), 14, 26);
  doc.setTextColor(0);

  let y = shoot.cast?.length ? 31 : 27;
  const picW = 34, picH = shoot.aspect === '9:16' ? 34 : 19;
  for (const g of groups) {
    if (y > 180) { doc.addPage(); y = 15; }
    doc.setFont('helvetica', 'bold'); doc.setFontSize(10.5);
    const head = `${g.id === '__other__' ? '' : `${g.setup.id} · `}${g.setup.location || 'Set-up'}${g.minutes ? `  —  ~${fmtMinutes(g.minutes)}` : ''}`;
    doc.text(head, 14, y);
    if (g.setup.description) { doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5); doc.setTextColor(110); doc.text(String(g.setup.description).slice(0, 180), 14, y + 4.5); doc.setTextColor(0); }
    const columns = [...(withPics ? ['Frame'] : []), 'Done', 'Shot', 'Size · angle · move', 'Action', 'VO / super', 'Cast · props', 'Sec'];
    const body = g.shots.map(s => [
      ...(withPics ? [''] : []),
      set?.ticks?.[s.id]?.done ? 'x' : '',
      s.code || '',
      [s.size, s.angle, s.move, s.lens].filter(Boolean).join(' · '),
      [s.action, s.notes ? `Note: ${s.notes}` : ''].filter(Boolean).join('\n'),
      [s.audio ? `VO: ${s.audio}` : '', s.super ? `SUPER: ${s.super}` : ''].filter(Boolean).join('\n'),
      [(s.cast || []).join(', '), (s.props || []).join(', '), s.wardrobe ? `Wardrobe: ${s.wardrobe}` : ''].filter(Boolean).join('\n'),
      s.duration ? String(s.duration) : '',
    ]);
    autoTable(doc, {
      head: [columns], body, startY: y + (g.setup.description ? 7 : 3),
      styles: { fontSize: 7.8, cellPadding: 1.6, valign: 'top', overflow: 'linebreak' },
      headStyles: { fillColor: [79, 70, 229], textColor: 255, fontStyle: 'bold' },
      alternateRowStyles: { fillColor: [247, 248, 251] },
      columnStyles: withPics
        ? { 0: { cellWidth: picW + 3, minCellHeight: picH + 3 }, 1: { cellWidth: 10, halign: 'center' }, 2: { cellWidth: 12, fontStyle: 'bold' }, 3: { cellWidth: 34 }, 7: { cellWidth: 10, halign: 'right' } }
        : { 0: { cellWidth: 10, halign: 'center' }, 1: { cellWidth: 12, fontStyle: 'bold' }, 2: { cellWidth: 38 }, 6: { cellWidth: 10, halign: 'right' } },
      margin: { left: 14, right: 14 },
      didDrawCell: (data) => {
        if (!withPics || data.section !== 'body' || data.column.index !== 0) return;
        const shot = g.shots[data.row.index];
        const src = shot && pics[shot.id];
        if (!src) return;
        try { doc.addImage(src, src.includes('image/png') ? 'PNG' : 'JPEG', data.cell.x + 1.5, data.cell.y + 1.5, picW, picH); } catch { /* an odd image — skip it */ }
      },
    });
    y = doc.lastAutoTable.finalY + 9;
  }
  const safe = title.replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 80) || 'script';
  doc.save(`${safe} — shot list.pdf`);
}
