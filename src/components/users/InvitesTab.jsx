// Users → Invites (Tomer, 29 Nov 2026: "create an invite link to all studio members … they choose passwords as well …
// once they connect give me a notification"). Paste e-mails → a personal link each (14 days, works once). The list shows
// where everyone is: link sent / opened / joined, Monday, BambooHR, last seen — live — and opens their Team activity.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Send, Loader2, Copy, Check, RotateCcw, X, Activity, AlertTriangle, Link2, MessageSquareText } from 'lucide-react';
import { inviteApi } from '../../lib/inviteService';
import { useLive } from '../../lib/useLive';
import { ARCHIVED_ROLES } from '../../lib/archived';
import { StudioBrandPicker, cpBrandsFor } from '../growth/BrandScope';

const ROLES = [['Creative', 'Creative — editors & designers'], ['Growth', 'Growth'], ['Brand', 'Brand partner — another brand ordering from the studio'], ['Viewer', 'Viewer'], ['Studio', 'Studio'], ['Editor', 'Editor']];
const STATUS = {
  sent: ['Link ready', 'bg-gray-100 text-gray-600'],
  opened: ['Opened the link', 'bg-blue-50 text-blue-700'],
  joined: ['Joined', 'bg-emerald-50 text-emerald-700'],
  expired: ['Expired', 'bg-amber-50 text-amber-700'],
  exists: ['Already has an account', 'bg-gray-100 text-gray-500'],
  invalid: ['Not an e-mail', 'bg-red-50 text-red-600'],
};
const first = (n) => String(n || '').trim().split(/\s+/)[0];
const ago = (iso) => {
  if (!iso) return '—';
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 90) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
};
const list3 = (a) => (a.length > 1 ? `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}` : a[0] || '');
const message = (i) => (i.role === 'Brand'
  ? `Hi ${first(i.name) || 'there'}! Here’s your personal link to Particle Studio’s CP — ask the studio for work, create tickets and follow every request${i.studio_brands?.length ? ` for ${list3(i.studio_brands)}` : ''}: where it is, its updates, links and comments, and your finished ads. Open it, choose a password, then connect your Monday (a minute):\n${i.url}`
  : i.role === 'Growth'
  ? `Hi ${first(i.name) || 'there'}! Here’s your personal link to join Particle CP — ask the studio for work, create tickets and follow every request you made (status, updates, links and comments)${i.studio_brands?.length ? ` for ${list3(i.studio_brands)}` : ''}. Open it, choose a password, then connect your Monday (a minute):\n${i.url}`
  : `Hi ${first(i.name) || 'there'}! Here’s your personal link to join Particle CP — the studio’s home for your tasks, deliveries, the brand kit${i.hr_off ? '' : ' and your hours'}. Open it, choose a password, then connect your Monday${i.hr_off ? ' (a minute)' : ' and BambooHR (a minute each)'}:\n${i.url}`);

function Step({ on, skipped, label }) {
  return (
    <span className={`inline-flex items-center gap-1 text-[11.5px] font-semibold px-2 py-0.5 rounded-full ${on ? 'bg-emerald-50 text-emerald-700' : skipped ? 'bg-amber-50 text-amber-700' : 'bg-gray-100 text-gray-400'}`}>
      {on ? <Check size={11} strokeWidth={3} /> : null}{label}{skipped && !on ? ' — not on it' : ''}
    </span>
  );
}

export default function InvitesTab() {
  const nav = useNavigate();
  const [list, setList] = useState(null);
  const [err, setErr] = useState(null);
  const [emails, setEmails] = useState('');
  const [role, setRole] = useState('Creative');
  const [brands, setBrands] = useState([]);   // a growth manager's studio brands (2 Dec 2026)
  const [hr, setHr] = useState(true);          // uses BambooHR (My HR, clock in / out) — off for people outside the company
  const [busy, setBusy] = useState(false);
  const [made, setMade] = useState(null);
  const [copied, setCopied] = useState(null);

  const load = useCallback(() => inviteApi.list().then(setList).catch(e => setErr(e.message)), []);
  useEffect(() => { load(); }, [load]);
  useLive(load, { every: 20000 });

  const parsed = useMemo(() => [...new Set(emails.split(/[\s,;]+/).map(e => e.trim().toLowerCase()).filter(Boolean))], [emails]);
  const create = async () => {
    setBusy(true); setErr(null);
    // a brand partner sees the studio through Particle's CP brand only; their brands decide which tickets (2 Dec 2026)
    const extra = { ...(role === 'Growth' && brands.length ? { studio_brands: brands, brand_ids: cpBrandsFor(brands) } : {}), ...(role === 'Brand' ? { studio_brands: brands, brand_ids: ['particle'] } : {}), ...(hr && role !== 'Brand' ? {} : { hr_off: true }) };
    try { const r = await inviteApi.create(parsed, role, extra); setMade(r); setEmails(''); load(); } catch (e) { setErr(e.message); } finally { setBusy(false); }
  };
  const copy = (text, key) => navigator.clipboard?.writeText(text).then(() => { setCopied(key); setTimeout(() => setCopied(c => (c === key ? null : c)), 1500); }).catch(() => {});
  const pending = (list || []).filter(i => i.url && (i.status === 'sent' || i.status === 'opened'));
  const act = async (fn) => { setErr(null); try { await fn(); await load(); } catch (e) { setErr(e.message); } };
  const counts = useMemo(() => {
    const l = list || [];
    return { all: l.length, joined: l.filter(i => i.status === 'joined').length, ready: l.filter(i => i.status === 'joined' && i.monday && (i.bamboo || i.bamboo_skipped)).length };
  }, [list]);

  return (
    <div className="flex flex-col gap-6">
      <section className="rounded-2xl border border-gray-200 bg-white p-5">
        <h2 className="font-bold text-[15px] text-gray-800 flex items-center gap-2"><Send size={16} style={{ color: 'var(--brand-primary)' }} /> Invite people</h2>
        <p className="text-[13px] text-gray-500 mt-1">Paste their e-mails. Each gets a personal link (14 days, works once): they choose their own password, then connect Monday and BambooHR before anything else. You get a notification when they join and as they connect each one.</p>
        <div className="mt-3 grid gap-3 md:grid-cols-[1fr_220px]">
          <textarea value={emails} onChange={(e) => setEmails(e.target.value)} rows={3} aria-label="E-mails to invite"
            placeholder="isaac@particleformen.com, yael@particleformen.com …" className="w-full text-[13px] px-3 py-2 rounded-xl border border-gray-200 focus:border-gray-400 outline-none resize-y font-mono" />
          <div className="flex flex-col gap-2">
            <label className="text-[11.5px] font-semibold text-gray-500">Their role
              <select value={role} onChange={(e) => setRole(e.target.value)} className="mt-0.5 w-full text-[13px] px-2.5 py-2 rounded-xl border border-gray-200 bg-white">
                {ROLES.filter(([v]) => !ARCHIVED_ROLES.has(v)).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </label>
            {(role === 'Growth' || role === 'Brand') && (
              <div className="text-[11.5px] font-semibold text-gray-500">Their brands <span className="font-normal text-gray-400">{role === 'Brand' ? '(they only see these brands’ tickets)' : '(optional — their pages start on these)'}</span>
                <div className="mt-1"><StudioBrandPicker compact value={brands} onChange={setBrands} /></div>
                {brands.length > 0 && role === 'Growth' && <div className="mt-1 font-normal text-[11px] text-gray-400">CP access: {cpBrandsFor(brands).map(b => b[0].toUpperCase() + b.slice(1)).join(', ')}</div>}
              </div>
            )}
            {role !== 'Brand' && <label className="flex items-start gap-2 text-[11.5px] font-semibold text-gray-500">
              <input type="checkbox" checked={hr} onChange={(e) => setHr(e.target.checked)} className="mt-0.5" />
              <span>Uses BambooHR <span className="block font-normal text-gray-400">My HR and clock in / out. Untick for people outside the company.</span></span>
            </label>}
            <button type="button" onClick={create} disabled={busy || !parsed.length || (role === 'Brand' && !brands.length)} className="flex items-center justify-center gap-2 text-[13px] font-bold px-4 py-2.5 rounded-xl text-white disabled:opacity-40" style={{ background: 'var(--brand-primary)' }}>
              {busy ? <Loader2 size={14} className="animate-spin" /> : <Link2 size={14} />} Create {parsed.length > 1 ? `${parsed.length} links` : 'the link'}
            </button>
          </div>
        </div>
        {made && (
          <div className="mt-4 rounded-xl bg-gray-50 border border-gray-200 p-3 flex flex-col gap-1.5">
            <div className="text-[12px] font-bold text-gray-600">Just made</div>
            {made.map(i => (
              <div key={i.email} className="flex flex-wrap items-center gap-2 text-[12.5px]">
                <span className="font-semibold text-gray-800 min-w-[200px]">{i.email}</span>
                <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${(STATUS[i.status] || STATUS.sent)[1]}`}>{(STATUS[i.status] || STATUS.sent)[0]}</span>
                {i.url && <button type="button" onClick={() => copy(message(i), `m${i.email}`)} className="ml-auto flex items-center gap-1 text-[12px] font-semibold text-gray-500 hover:text-gray-900">{copied === `m${i.email}` ? <Check size={13} className="text-emerald-600" /> : <MessageSquareText size={13} />} Copy message</button>}
              </div>
            ))}
          </div>
        )}
      </section>

      {err && <div className="flex items-start gap-2 text-[13px] text-red-700 bg-red-50 rounded-xl px-3 py-2.5"><AlertTriangle size={15} className="mt-0.5 flex-none" />{err}</div>}

      <section>
        <div className="flex flex-wrap items-center gap-3 mb-3">
          <h2 className="font-bold text-[15px] text-gray-800">Invited</h2>
          {list && <span className="text-[12.5px] text-gray-500">{counts.joined} of {counts.all} joined · {counts.ready} all set</span>}
          <span className="flex-1" />
          {pending.length > 0 && (
            <button type="button" onClick={() => copy(pending.map(i => `${i.name || i.email} — ${i.url}`).join('\n'), 'all')} className="flex items-center gap-1.5 text-[12.5px] font-semibold px-3 py-1.5 rounded-xl border border-gray-200 bg-white hover:border-gray-400">
              {copied === 'all' ? <Check size={13} className="text-emerald-600" /> : <Copy size={13} />} Copy all {pending.length} links
            </button>
          )}
        </div>
        {!list && !err && <div className="py-10 text-center text-gray-400"><Loader2 className="inline animate-spin" /></div>}
        {list && !list.length && <div className="rounded-2xl border border-dashed border-gray-200 py-10 text-center text-[13px] text-gray-500">Nobody invited yet.</div>}
        {list && list.length > 0 && (
          <div className="rounded-2xl border border-gray-200 bg-white overflow-hidden divide-y divide-gray-100">
            {list.map(i => {
              const [label, cls] = STATUS[i.status] || STATUS.sent;
              const live = i.status === 'sent' || i.status === 'opened';
              return (
                <div key={i.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
                  <div className="min-w-[220px] flex-1">
                    <div className="text-[13.5px] font-semibold text-gray-800">{i.name || i.email}</div>
                    <div className="text-[12px] text-gray-400">{i.email} · {i.role}{i.studio_brands?.length ? ` (${i.studio_brands.join(', ')})` : ''}{i.hr_off ? ' · no BambooHR' : ''}{i.invited_by ? ` · by ${first(i.invited_by)}` : ''}</div>
                  </div>
                  <span className={`text-[11.5px] font-semibold px-2.5 py-1 rounded-full ${cls}`}>{label}{i.status === 'joined' && i.joined_at ? ` ${ago(i.joined_at)}` : ''}</span>
                  <div className="flex items-center gap-1.5">
                    <Step on={i.monday} label="Monday" />
                    <Step on={i.bamboo} skipped={i.bamboo_skipped} label="BambooHR" />
                  </div>
                  <div className="text-[12px] text-gray-500 w-[110px]">{i.status === 'joined' ? <>Seen {ago(i.last_seen)}</> : live ? <>Until {new Date(i.expires_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</> : null}</div>
                  <div className="flex items-center gap-1 ml-auto">
                    {live && i.url && <button type="button" onClick={() => copy(i.url, `l${i.id}`)} title="Copy the link" className="flex items-center gap-1 text-[12px] font-semibold px-2 py-1.5 rounded-lg text-gray-600 hover:bg-gray-100">{copied === `l${i.id}` ? <Check size={13} className="text-emerald-600" /> : <Copy size={13} />} Link</button>}
                    {live && i.url && <button type="button" onClick={() => copy(message(i), `m${i.id}`)} title="Copy a message with the link" className="flex items-center gap-1 text-[12px] font-semibold px-2 py-1.5 rounded-lg text-gray-600 hover:bg-gray-100">{copied === `m${i.id}` ? <Check size={13} className="text-emerald-600" /> : <MessageSquareText size={13} />} Message</button>}
                    {(live || i.status === 'expired') && <button type="button" onClick={() => act(() => inviteApi.renew(i.id))} title="A new link (the old one stops working)" className="p-1.5 rounded-lg text-gray-400 hover:text-gray-800 hover:bg-gray-100" aria-label={`New link for ${i.email}`}><RotateCcw size={14} /></button>}
                    {live && <button type="button" onClick={() => { if (window.confirm(`Cancel ${i.email}’s invite? The link stops working.`)) act(() => inviteApi.revoke(i.id)); }} className="p-1.5 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50" aria-label={`Cancel ${i.email}’s invite`}><X size={14} /></button>}
                    {i.status === 'joined' && i.user_id && <button type="button" onClick={() => nav(`/activity?who=${i.user_id}`)} className="flex items-center gap-1 text-[12px] font-semibold px-2 py-1.5 rounded-lg text-gray-600 hover:bg-gray-100"><Activity size={13} /> Activity</button>}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
