// Brand kit — Fonts: every font file in the kit, by family, each style rendered in itself (29 Nov 2026).
import { useState } from 'react';
import { Download, ChevronDown, Type } from 'lucide-react';
import { useFontFace } from './Assets';
import { fileUrl, cssWeight } from './model';
import { Typefaces, SectionTitle } from './Guidelines';

function StyleLine({ s, assets, text, px, onOpen }) {
  const fam = useFontFace(fileUrl(assets, s.file, 'view'), s.file.id);
  const local = s.file.fx?.family;
  const { weight, italic } = cssWeight(s.style);
  const family = fam ? `"${fam}"` : local ? `"${local}"` : null;
  const dl = fileUrl(assets, s.file, 'download');
  return (
    <div className="group flex items-center gap-3 py-2 border-t border-gray-100 first:border-t-0 min-w-0">
      <button type="button" onClick={() => onOpen(s.file)} className="w-[150px] flex-none text-left">
        <div className="text-[12.5px] font-semibold text-[#030b2e]">{s.style}</div>
        <div className="text-[11px] text-gray-400 uppercase">{s.file.ext}</div>
      </button>
      <div className="flex-1 min-w-0 truncate text-[#030b2e]" style={{ fontSize: px, fontFamily: family || 'inherit', fontWeight: local ? weight : undefined, fontStyle: local && italic ? 'italic' : undefined, opacity: family ? 1 : 0.3 }}>{text}</div>
      {dl && <a href={dl} download={s.file.name} aria-label={`Download ${s.file.name}`} className="w-8 h-8 rounded-lg flex items-center justify-center text-gray-400 hover:text-[#0808f8] hover:bg-gray-100 opacity-0 group-hover:opacity-100 focus:opacity-100"><Download size={15} /></a>}
    </div>
  );
}

function Family({ fam, assets, text, px, onZip, onOpen }) {
  const [all, setAll] = useState(false);
  const shown = all ? fam.styles : fam.styles.slice(0, 4);
  return (
    <section className="rounded-3xl border border-gray-200 bg-white p-5 min-w-0">
      <div className="flex flex-wrap items-center gap-2 mb-2">
        <Type size={16} className="text-[#0808f8]" />
        <h3 className="font-bold text-[16px] text-[#030b2e] dark:text-white">{fam.family}</h3>
        <span className="text-[12px] text-gray-400 font-semibold">{fam.styles.length} style{fam.styles.length === 1 ? '' : 's'}</span>
        <span className="flex-1" />
        <button type="button" onClick={() => onZip(fam.styles.map(s => s.file), fam.family)} className="flex items-center gap-1.5 text-[12.5px] font-semibold px-3 py-1.5 rounded-xl border border-gray-200 hover:border-gray-400"><Download size={13} /> Download family</button>
      </div>
      {shown.map(s => <StyleLine key={s.style} s={s} assets={assets} text={text} px={px} onOpen={onOpen} />)}
      {fam.styles.length > 4 && (
        <button type="button" onClick={() => setAll(v => !v)} className="mt-1 flex items-center gap-1 text-[12.5px] font-semibold text-[#0808f8]">
          <ChevronDown size={14} className={all ? 'rotate-180' : ''} /> {all ? 'Fewer styles' : `All ${fam.styles.length} styles`}
        </button>
      )}
    </section>
  );
}

export default function FontsPanel({ families, typefaces, assets, onZip, onOpen }) {
  const [text, setText] = useState('Science-Driven. Effortlessly Refined.');
  const [px, setPx] = useState(30);
  return (
    <div className="flex flex-col gap-8">
      <Typefaces typefaces={typefaces} families={families} assets={assets} onZip={onZip} />
      <div>
        <SectionTitle eyebrow="In the kit" title="Font files" right={
          <div className="flex items-center gap-3 flex-wrap">
            <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Type to preview" aria-label="Preview text" className="text-[13px] px-3 py-1.5 rounded-xl border border-gray-200 w-[260px] focus:border-[#0808f8] outline-none" />
            <label className="flex items-center gap-2 text-[12px] text-gray-500">Size <input type="range" min={14} max={72} value={px} onChange={(e) => setPx(Number(e.target.value))} aria-label="Preview size" /></label>
          </div>} />
        {families.length ? (
          <div className="grid gap-4 xl:grid-cols-2">{families.map(f => <Family key={f.family} fam={f} assets={assets} text={text || 'Aa'} px={px} onZip={onZip} onOpen={onOpen} />)}</div>
        ) : <div className="rounded-3xl border border-dashed border-gray-200 py-12 text-center text-gray-500 text-[13px]">No font files in the kit’s Dropbox folders yet.</div>}
      </div>
    </div>
  );
}
