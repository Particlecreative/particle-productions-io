/**
 * Settings → Integrations → Particle Brain (15 Dec 2026): keys that let Particle Brain read CP (productions, TV commercials,
 * brand kit, product images — never money). A key is shown once; CP keeps only its fingerprint. Revoke any time.
 * The connection details (MCP address, REST address) and the latest requests are here too.
 */
import { useEffect, useState } from 'react';
import { Brain, Copy, Check, KeyRound, Trash2, Plus, RefreshCw } from 'lucide-react';
import { apiGet, apiPost, apiDelete } from '../../lib/apiClient';
import { getBrands } from '../../lib/dataService';

const when = (iso) => (iso ? new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');

function CopyBox({ label, value, mono = true }) {
  const [done, setDone] = useState(false);
  const copy = () => { navigator.clipboard?.writeText(value).then(() => { setDone(true); setTimeout(() => setDone(false), 1500); }); };
  return (
    <div>
      <div className="text-[11px] font-semibold text-gray-500 mb-1">{label}</div>
      <div className="flex items-center gap-2">
        <code className={`flex-1 min-w-0 truncate text-[12px] px-2.5 py-1.5 rounded-lg bg-gray-50 border border-gray-200 ${mono ? 'font-mono' : ''}`}>{value}</code>
        <button type="button" onClick={copy} className="flex items-center gap-1 text-[12px] font-semibold px-2.5 py-1.5 rounded-lg border border-gray-200 hover:border-gray-400 bg-white">
          {done ? <Check size={13} className="text-green-600" /> : <Copy size={13} />} {done ? 'Copied' : 'Copy'}
        </button>
      </div>
    </div>
  );
}

export default function BrainAccess() {
  const [brands, setBrands] = useState([]);
  const [data, setData] = useState(null);
  const [log, setLog] = useState([]);
  const [err, setErr] = useState('');
  const [label, setLabel] = useState('Particle Brain');
  const [brandId, setBrandId] = useState('particle');
  const [made, setMade] = useState(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(null);

  const load = async () => {
    try {
      const [k, l] = await Promise.all([apiGet('/brain/keys'), apiGet('/brain/log?limit=20')]);
      setData(k || null); setLog(l?.log || []); setErr('');
    } catch (e) { setErr(e.message || 'Could not load the keys'); }
  };
  useEffect(() => {
    load();
    Promise.resolve(getBrands()).then(b => setBrands(Array.isArray(b) ? b : [])).catch(() => {});
  }, []);

  const create = async () => {
    setBusy(true);
    try { const r = await apiPost('/brain/keys', { label, brand_id: brandId }); setMade(r?.key || null); await load(); } catch (e) { setErr(e.message); }
    setBusy(false);
  };
  const revoke = async (id) => {
    setBusy(true);
    try { await apiDelete(`/brain/keys/${id}`); setConfirm(null); await load(); } catch (e) { setErr(e.message); }
    setBusy(false);
  };

  const keys = data?.keys || [];
  const live = keys.filter(k => !k.revoked_at);
  const brandName = (id) => brands.find(b => b.id === id)?.name || id;

  return (
    <section className="brand-card">
      <div className="flex items-center gap-2 mb-1">
        <Brain size={18} style={{ color: '#0808f8' }} />
        <h2 className="font-bold" style={{ color: 'var(--brand-primary)' }}>Particle Brain</h2>
        <span className={`ml-auto text-[11px] font-semibold px-2 py-0.5 rounded-full ${live.length ? 'bg-green-50 text-green-700' : 'bg-gray-100 text-gray-500'}`}>{live.length ? `${live.length} active key${live.length > 1 ? 's' : ''}` : 'No key yet'}</span>
      </div>
      <p className="text-xs text-gray-400 mb-4">
        Lets Particle Brain read CP to answer questions like “what are our fonts”, “link to the latest logo” or “all Face Cream commercials”:
        productions, TV commercials and their files, the brand kit and product pictures. It only reads — and never sees budgets, payments, suppliers or contracts. The file links in its answers don't expire and always open the current file; revoking a key stops its links.
      </p>

      {err && <div className="text-[12px] text-red-600 mb-3">{err}</div>}

      {data && (
        <div className="space-y-2.5 mb-4">
          <CopyBox label="MCP server (for Brain, Claude or any MCP client)" value={data.mcp} />
          <CopyBox label="REST API (GET …/v1/search?q=…, /v1/commercials, /v1/brand-kit…)" value={`${data.endpoint}/v1`} />
          <div className="text-[11px] text-gray-400">Send the key in the header: <code className="font-mono">Authorization: Bearer pcp_…</code></div>
        </div>
      )}

      {made && (
        <div className="rounded-xl border-2 border-[#0808f8] bg-[#f3f3ff] p-3 mb-4">
          <div className="flex items-center gap-1.5 text-[13px] font-bold text-[#030b2e] mb-1"><KeyRound size={14} /> New key “{made.label}” — copy it now</div>
          <p className="text-[11.5px] text-gray-600 mb-2">This is the only time CP shows it. Send it to whoever sets up Particle Brain (not by public chat or e-mail lists).</p>
          <CopyBox label="Key" value={made.key} />
          <button type="button" onClick={() => setMade(null)} className="mt-2 text-[12px] font-semibold text-gray-500 hover:text-gray-800">I’ve saved it — hide</button>
        </div>
      )}

      <div className="flex flex-wrap items-end gap-2 mb-4">
        <label className="flex-1 min-w-[160px]">
          <div className="text-[11px] font-semibold text-gray-500 mb-1">Key name</div>
          <input value={label} onChange={e => setLabel(e.target.value)} maxLength={60} className="w-full text-[13px] px-2.5 py-1.5 rounded-lg border border-gray-200" />
        </label>
        {brands.length > 1 && (
          <label>
            <div className="text-[11px] font-semibold text-gray-500 mb-1">Brand</div>
            <select value={brandId} onChange={e => setBrandId(e.target.value)} className="text-[13px] px-2.5 py-1.5 rounded-lg border border-gray-200 bg-white">
              {brands.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </label>
        )}
        <button type="button" disabled={busy} onClick={create} className="flex items-center gap-1.5 text-[13px] font-semibold px-3.5 py-1.5 rounded-lg text-white disabled:opacity-60" style={{ background: '#0808f8' }}>
          <Plus size={14} /> Make a key
        </button>
      </div>

      {keys.length > 0 && (
        <div className="divide-y divide-gray-100 border border-gray-100 rounded-xl mb-4">
          {keys.map(k => (
            <div key={k.id} className={`flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-[12.5px] ${k.revoked_at ? 'opacity-50' : ''}`}>
              <span className="font-semibold text-[#030b2e]">{k.label}</span>
              <code className="font-mono text-[11px] text-gray-500">{k.key_hint}</code>
              {brands.length > 1 && <span className="text-gray-500">{brandName(k.brand_id)}</span>}
              <span className="text-gray-400">made {when(k.created_at)}{k.created_by ? ` by ${k.created_by}` : ''}</span>
              <span className="text-gray-400">{k.last_used_at ? `last used ${when(k.last_used_at)} · ${k.week} this week` : 'not used yet'}</span>
              {k.revoked_at ? (
                <span className="ml-auto text-gray-500">revoked {when(k.revoked_at)}</span>
              ) : confirm === k.id ? (
                <span className="ml-auto flex items-center gap-1.5">
                  <span className="text-gray-600">Brain stops reading CP with this key, and the file links it gave out stop working.</span>
                  <button type="button" disabled={busy} onClick={() => revoke(k.id)} className="font-semibold px-2.5 py-1 rounded-lg text-white bg-red-600">Revoke</button>
                  <button type="button" onClick={() => setConfirm(null)} className="font-semibold px-2 py-1 rounded-lg text-gray-500 hover:bg-gray-100">Cancel</button>
                </span>
              ) : (
                <button type="button" onClick={() => setConfirm(k.id)} className="ml-auto flex items-center gap-1 font-semibold text-gray-500 hover:text-red-600"><Trash2 size={13} /> Revoke</button>
              )}
            </div>
          ))}
        </div>
      )}

      <div className="flex items-center gap-2 mb-1.5">
        <div className="text-[11px] font-bold uppercase tracking-wider text-gray-400">Latest requests</div>
        <button type="button" onClick={load} className="ml-auto flex items-center gap-1 text-[11.5px] font-semibold text-gray-500 hover:text-gray-800"><RefreshCw size={12} /> Refresh</button>
      </div>
      {log.length === 0 ? (
        <div className="text-[12px] text-gray-400">Nothing yet.</div>
      ) : (
        <div className="max-h-56 overflow-y-auto text-[11.5px]">
          {log.map((r, i) => {
            const args = r.args && typeof r.args === 'object' ? Object.entries(r.args).map(([k, v]) => `${k}: ${v}`).join(' · ') : '';
            return (
              <div key={i} className="flex gap-2 py-1 border-b border-gray-50">
                <span className="text-gray-400 w-[92px] flex-none">{when(r.at)}</span>
                <span className={`w-9 flex-none font-semibold ${r.status === 200 ? 'text-green-700' : 'text-red-600'}`}>{r.status}</span>
                <span className="font-semibold text-[#030b2e] flex-none">{r.tool}</span>
                <span className="text-gray-500 truncate">{args}{r.results != null ? ` → ${r.results}` : ''}</span>
                <span className="ml-auto text-gray-400 flex-none">{r.label || ''}{r.via ? ` · ${r.via}` : ''}</span>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
