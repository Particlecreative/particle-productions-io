import { useState, useEffect, useMemo } from 'react';
import { X, Plus, ChevronDown, ChevronRight, ExternalLink, Upload, Download, Trash2 } from 'lucide-react';
import { useBrand } from '../context/BrandContext';
import ExportMenu from '../components/ui/ExportMenu';
import { exportBrandedReport } from '../lib/exportUtils';
import { useCurrency } from '../context/CurrencyContext';
import { toast } from '../lib/toast';
import { useAuth } from '../context/AuthContext';
import { useNotifications } from '../context/NotificationsContext';
import { getProductions, getAllLineItems, updateLineItem, createReceipt, updateReceipt, getReceipts, generateId, deleteLineItem } from '../lib/dataService';
import { getDownloadUrl } from '../lib/invoiceUtils';
import { formatDateIST } from '../lib/timezone';
import { useLists } from '../context/ListsContext';
import { CloudLinks, detectCloudUrl } from '../components/shared/FileUploadButton';
import clsx from 'clsx';
import { shown } from '../lib/archived';

const RECEIPTS = shown('receipts');   // archived 31 Dec 2026: still written down when a bill is paid, nothing shows them

// Format amount in its native currency — no conversion
function fmtNative(amount, code) {
  const n = parseFloat(amount) || 0;
  return code === 'ILS' ? `₪${n.toLocaleString()}` : `$${n.toLocaleString()}`;
}

const IL_VAT = 0.18; // Israeli VAT rate (18% as of Jan 2025)
function VATSub({ ils }) {
  if (!ils || ils < 1) return null;
  return (
    <div className="text-[10px] text-gray-400 mt-1 leading-tight">
      ₪{Math.round(ils).toLocaleString()} excl. · <span className="font-semibold text-gray-600">₪{Math.round(ils * (1 + IL_VAT)).toLocaleString()} incl. VAT</span>
    </div>
  );
}

const PAYMENT_STATUS = ['Paid', 'Not Paid', 'Pending'];
const INVOICE_STATUS = ['Pending', 'Received'];

function parsePaidBy(note) {
  if (!note) return null;
  const m = note.match(/Paid by (.+?) on /);
  return m ? m[1] : null;
}
function fmtPayDate(iso) {
  if (!iso) return null;
  try {
    const d = new Date(iso);
    return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
      + ' · ' + d.toTimeString().slice(0, 5);
  } catch { return null; }
}
const DEFAULT_PAYERS = ['Arina', 'Ortal', 'Omer', 'Dorin', 'Tomer'];

function getPayers() {
  try {
    const stored = localStorage.getItem('cp_payers');
    return stored ? JSON.parse(stored) : DEFAULT_PAYERS;
  } catch { return DEFAULT_PAYERS; }
}
function savePayers(list) {
  localStorage.setItem('cp_payers', JSON.stringify(list));
}

export default function Accounting() {
  const { brandId } = useBrand();
  const { fmt, currency, rate } = useCurrency();
  const effectiveRate = rate || 3.7;

  function toDisplay(amount, code) {
    const num = parseFloat(amount) || 0;
    if (code === 'ILS' && currency === 'USD') return num / effectiveRate;
    if (code === 'USD' && currency === 'ILS') return num * effectiveRate;
    return num;
  }
  const getAmt = (i) => toDisplay(parseFloat(i.actual_spent) || parseFloat(i.planned_budget) || 0, i.currency_code || 'USD');
  // the totals are already in the header's currency (toDisplay) — show them as they are; fmt() would convert ₪ again
  const fmtDisplay = (n) => `${currency === 'ILS' ? '₪' : '$'}${Math.round(n || 0).toLocaleString('en-US')}`;
  const { isEditor, user } = useAuth();
  const { addNotification } = useNotifications();

  const [tab, setTab] = useState('by-production');
  const [productions, setProductions] = useState([]);
  const [allItems, setAllItems] = useState([]);
  const [receipts, setReceipts] = useState([]);
  const [filter, setFilter] = useState('');
  const [payStatusFilter, setPayStatusFilter] = useState('');

  // Payment confirmation modal
  const [pendingPayment, setPendingPayment] = useState(null);
  const [payerName, setPayerName] = useState('');
  const [payDate, setPayDate] = useState('');
  const [payTime, setPayTime] = useState('');
  const [payers, setPayers] = useState(getPayers);
  const [newPayer, setNewPayer] = useState('');
  // Invoice guard warning
  const [paymentBlockedId, setPaymentBlockedId] = useState(null);
  const [exportingAccountant, setExportingAccountant] = useState(false);
  const [exportingPDF, setExportingPDF] = useState(false);

  useEffect(() => { load(); }, [brandId]);

  async function load() {
    const prods = await Promise.resolve(getProductions(brandId));
    const prodsArr = Array.isArray(prods) ? prods : [];
    setProductions(prodsArr);
    const prodIds = new Set(prodsArr.map(p => p.id));
    const [items, receiptsRes] = await Promise.all([
      Promise.resolve(getAllLineItems()),
      Promise.resolve(getReceipts()),
    ]);
    setAllItems((Array.isArray(items) ? items : []).filter(li => prodIds.has(li.production_id)));
    setReceipts(Array.isArray(receiptsRes) ? receiptsRes : []);
  }

  function handleUpdate(id, field, value) {
    const item = allItems.find(i => i.id === id);
    const oldVal = item ? item[field] : undefined;
    updateLineItem(id, { [field]: value });
    if (String(oldVal ?? '') !== String(value ?? '')) {
      const prod = productions.find(p => p.id === item?.production_id);
      addNotification('edit',
        `${user?.name || 'Someone'} updated ${field} in accounting for ${prod?.project_name || item?.production_id}`,
        item?.production_id
      );
    }
    load();
  }

  function handleInvoiceUrlUpdate(id, url) {
    const item = allItems.find(i => i.id === id);
    updateLineItem(id, {
      invoice_url: url,
      // auto-set invoice_status to Not Paid when URL first added
      invoice_status: item?.invoice_status || (url ? 'Received' : ''),
    });
    const prod = productions.find(p => p.id === item?.production_id);
    addNotification('invoice_received',
      `Invoice URL set for ${item?.item || item?.full_name || id} in ${prod?.project_name || item?.production_id}`,
      item?.production_id
    );
    load();
  }

  function handlePaymentStatusChange(itemId, newStatus) {
    if (newStatus === 'Paid') {
      // Invoice guard: must have received invoice with a link (unless no invoice is needed — same rule as the Payments tab)
      const item = allItems.find(i => i.id === itemId);
      const invoiceWaived = item?.invoice_status === 'Waived' || item?.invoice_status === 'No invoice needed';
      if (!invoiceWaived && (item?.invoice_status !== 'Received' || !item?.invoice_url)) {
        setPaymentBlockedId(itemId);
        toast.error('Invoice required — mark invoice as "Received" with a link before marking as Paid');
        setTimeout(() => setPaymentBlockedId(id => id === itemId ? null : id), 4000);
        return;
      }
      const now = new Date();
      setPayerName(payers[0] || '');
      setPayDate(now.toISOString().slice(0, 10));
      setPayTime(now.toTimeString().slice(0, 5));
      setPendingPayment({ itemId });
    } else {
      const item = allItems.find(i => i.id === itemId);
      const prod = productions.find(p => p.id === item?.production_id);
      updateLineItem(itemId, { payment_status: newStatus, payment_note: null });
      addNotification('edit',
        `${user?.name || 'Someone'} set payment status to "${newStatus}" for ${item?.item || item?.full_name || itemId}`,
        item?.production_id
      );
      load();
    }
  }

  function confirmPayment() {
    if (!pendingPayment) return;
    const note = `Paid by ${payerName} on ${payDate} at ${payTime}`;
    const item = allItems.find(i => i.id === pendingPayment.itemId);
    const prod = productions.find(p => p.id === item?.production_id);
    const paidAtTs = new Date().toISOString();
    const updates = { payment_status: 'Paid', payment_note: note, paid_by: payerName, paid_at: payDate };
    // Receipt follow-up: when paying a חשבון עסקה, create a receipt record
    if (item?.invoice_type === 'cheshbon_iska') {
      updates.receipt_required = true;
      createReceipt({
        id: generateId('rcpt'),
        line_item_id: item.id,
        production_id: item.production_id,
        supplier_name: item.full_name || item.item || '',
        amount: parseFloat(item.actual_spent) || parseFloat(item.planned_budget) || 0,
        paid_at: paidAtTs,
        receipt_url: null,
        reminder_sent: false,
      });
    }
    updateLineItem(pendingPayment.itemId, updates);
    addNotification('edit',
      `${user?.name || 'Someone'} marked "${item?.item || item?.full_name || pendingPayment.itemId}" as Paid (by ${payerName}) in ${prod?.project_name || item?.production_id}`,
      item?.production_id
    );
    setPendingPayment(null);
    load();
  }

  function handleReceiptUpdate(receiptId, url) {
    updateReceipt(receiptId, { receipt_url: url });
    load();
  }

  function addPayer() {
    const name = newPayer.trim();
    if (!name || payers.includes(name)) return;
    const updated = [...payers, name];
    setPayers(updated);
    savePayers(updated);
    setNewPayer('');
  }

  function removePayer(name) {
    const updated = payers.filter(p => p !== name);
    setPayers(updated);
    savePayers(updated);
    if (payerName === name) setPayerName(updated[0] || '');
  }

  async function exportAccountant() {
    setExportingAccountant(true);
    try {
      const XLSX = await import('xlsx');
      const rows = filteredItems.map(i => {
        const prod = productions.find(p => p.id === i.production_id);
        const paidDate = i.paid_at ? new Date(i.paid_at).toLocaleDateString('en-GB') : '';
        return {
          'Supplier': i.full_name || i.item || '',
          'Job': i.item || '',
          'Production': prod?.project_name || i.production_id || '',
          'Amount (ILS)': (i.currency_code === 'ILS' || !i.currency_code) ? (parseFloat(i.actual_spent) || '') : '',
          'Amount (USD)': i.currency_code === 'USD' ? (parseFloat(i.actual_spent) || '') : '',
          'Payment Method': i.payment_method || '',
          'Payment Date': paidDate,
          'Invoice URL': i.invoice_url || '',
          'Business Type': i.business_type || i.supplier_type || '',
          'Payment Status': i.payment_status || '',
          'Notes': i.notes || i.payment_note || '',
        };
      });
      const ws = XLSX.utils.json_to_sheet(rows);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Payments');
      XLSX.writeFile(wb, `accountant-export-${new Date().toISOString().slice(0,10)}.xlsx`);
    } finally {
      setExportingAccountant(false);
    }
  }

  async function handleExportPDF() {
    setExportingPDF(true);
    try {
      const brandMap = { particle: { name: 'Particle', accent: '#0808f8', primary: '#030b2e' }, biomella: { name: 'Biomella', accent: '#C41E1E', primary: '#8B1515' }, blurr: { name: 'Blurr', accent: '#F86EE6', primary: '#B842A9' } };
      const brand = brandMap[brandId] || brandMap.particle;
      const sym = currency === 'ILS' ? '₪' : '$';

      await exportBrandedReport({
        title: 'Payments Report',
        brand,
        currency,
        filename: 'payments-report',
        kpis: [
          { label: 'Paid',      value: `${sym}${Math.round(paidTotal).toLocaleString()}`,    sub: `${paid.length} items · ₪${Math.round(paidILS).toLocaleString()} ILS`, signal: 'green' },
          { label: 'Not Paid',  value: `${sym}${Math.round(notPaidTotal).toLocaleString()}`, sub: `${notPaid.length} items · ₪${Math.round(notPaidILS).toLocaleString()} ILS`, signal: notPaidTotal > 0 ? 'amber' : null },
          { label: 'Pending',   value: `${sym}${Math.round(pendingTotal).toLocaleString()}`, sub: `${pending.length} items · ₪${Math.round(pendingILS).toLocaleString()} ILS`, signal: pendingTotal > 0 ? 'amber' : null },
        ],
        sections: [
          {
            heading: 'All Payments',
            columns: [
              { key: 'production_id', label: 'Production' },
              { key: 'full_name',     label: 'Supplier' },
              { key: 'item',          label: 'Item' },
              { key: 'amount',        label: 'Amount' },
              { key: 'payment_status',label: 'Status' },
              { key: 'payment_due',   label: 'Due Date' },
              { key: 'paid_at',       label: 'Paid At' },
              { key: 'method',        label: 'Method' },
            ],
            rows: filteredItems.map(i => ({
              production_id: i.production_id,
              full_name: i.full_name || '—',
              item: i.item || '—',
              amount: `${(i.currency_code || 'USD') === 'ILS' ? '₪' : '$'}${(parseFloat(i.actual_spent) || parseFloat(i.planned_budget) || 0).toLocaleString()}`,
              payment_status: i.payment_status || 'Not Paid',
              payment_due: i.payment_due ? new Date(i.payment_due).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—',
              paid_at: i.paid_at ? new Date(i.paid_at).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—',
              method: i.payment_method || '—',
            })),
          },
        ],
      });
    } finally {
      setExportingPDF(false);
    }
  }

  // Summary stats
  const paid = useMemo(() => allItems.filter(i => i.payment_status === 'Paid'), [allItems]);
  const notPaid = useMemo(() => allItems.filter(i => !i.payment_status || i.payment_status === 'Not Paid'), [allItems]);
  const pending = useMemo(() => allItems.filter(i => i.payment_status === 'Pending'), [allItems]);
  const paidTotal = useMemo(() => paid.reduce((s, i) => s + getAmt(i), 0), [paid]);
  const notPaidTotal = useMemo(() => notPaid.reduce((s, i) => s + getAmt(i), 0), [notPaid]);
  const pendingTotal = useMemo(() => pending.reduce((s, i) => s + getAmt(i), 0), [pending]);

  // ILS-only raw amounts for VAT display
  const paidILS = useMemo(() => paid.filter(i => (i.currency_code || 'USD') === 'ILS').reduce((s, i) => s + (parseFloat(i.actual_spent) || 0), 0), [paid]);
  const notPaidILS = useMemo(() => notPaid.filter(i => (i.currency_code || 'USD') === 'ILS').reduce((s, i) => s + (parseFloat(i.actual_spent) || parseFloat(i.planned_budget) || 0), 0), [notPaid]);
  const pendingILS = useMemo(() => pending.filter(i => (i.currency_code || 'USD') === 'ILS').reduce((s, i) => s + (parseFloat(i.actual_spent) || parseFloat(i.planned_budget) || 0), 0), [pending]);

  // Filtered items
  const filteredItems = useMemo(() => {
    let list = allItems.filter(i => (parseFloat(i.actual_spent) || 0) !== 0);
    if (payStatusFilter) list = list.filter(i => (i.payment_status || 'Not Paid') === payStatusFilter);
    if (filter) {
      const q = filter.toLowerCase();
      list = list.filter(i =>
        (i.item || '').toLowerCase().includes(q) ||
        (i.full_name || '').toLowerCase().includes(q) ||
        (i.production_id || '').toLowerCase().includes(q) ||
        (productions.find(p => p.id === i.production_id)?.project_name || '').toLowerCase().includes(q)
      );
    }
    return list;
  }, [allItems, filter, payStatusFilter, productions]);

  // Group by production
  const byProduction = useMemo(() => {
    const map = {};
    filteredItems.forEach(item => {
      if (!map[item.production_id]) {
        map[item.production_id] = {
          production: productions.find(p => p.id === item.production_id),
          items: [],
        };
      }
      map[item.production_id].items.push(item);
    });
    return Object.entries(map).sort((a, b) => a[0].localeCompare(b[0]));
  }, [filteredItems, productions]);

  // By payment date (unpaid only, sorted ascending; then no-due-date; then paid at end)
  const byDate = useMemo(() => {
    const today = new Date();
    const withDue = filteredItems.filter(i => i.payment_due && i.payment_status !== 'Paid');
    const withoutDue = filteredItems.filter(i => !i.payment_due && i.payment_status !== 'Paid');
    const paidItems = filteredItems.filter(i => i.payment_status === 'Paid');
    withDue.sort((a, b) => new Date(a.payment_due) - new Date(b.payment_due));
    return { items: [...withDue, ...withoutDue, ...paidItems], today };
  }, [filteredItems]);

  const ACCOUNTING_EXPORT_COLS = [
    { key: 'production_id', label: 'Production' },
    { key: 'item', label: 'Item' },
    { key: 'full_name', label: 'Name' },
    { key: 'type', label: 'Type' },
    { key: 'planned_budget', label: 'Planned' },
    { key: 'actual_spent', label: 'Actual' },
    { key: 'payment_status', label: 'Pay Status' },
    { key: 'payment_method', label: 'Method' },
    { key: 'payment_due', label: 'Due Date' },
    { key: 'invoice_status', label: 'Invoice Status' },
    { key: 'business_type', label: 'Business Type' },
    { key: 'notes', label: 'Notes' },
  ];

  return (
    <div className="animate-fade-in">
      {/* Header */}
      <div className="flex items-center justify-between mb-6 flex-wrap gap-4">
        <h1 className="text-2xl font-black brand-title" style={{ color: 'var(--brand-primary)' }}>
          Payments
        </h1>
        <div className="flex items-center gap-2">
          <button onClick={exportAccountant} disabled={exportingAccountant}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-gray-200 bg-white text-sm font-semibold text-gray-600 hover:bg-gray-50 hover:border-gray-300 transition-all">
            {exportingAccountant ? '…' : '📊'} Accountant Export
          </button>
          <ExportMenu rows={filteredItems} columns={ACCOUNTING_EXPORT_COLS} filename="accounting" title="Payments" />
          <button onClick={handleExportPDF} disabled={exportingPDF}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold transition-all hover:opacity-80 disabled:opacity-50"
            style={{ background: 'var(--brand-accent)', color: '#fff' }}>
            <Download size={13} />
            {exportingPDF ? 'Generating…' : 'Save PDF'}
          </button>
        </div>
      </div>

      {/* VAT info strip */}
      <div className="mb-4 flex items-center gap-2 px-3 py-2 bg-blue-50 border border-blue-100 rounded-xl text-xs text-blue-700">
        <span className="font-bold shrink-0">₪ VAT</span>
        <span>All ILS (₪) amounts are <strong>excl. VAT</strong>. Israeli VAT = <strong>18%</strong>. Incl. VAT figures shown below each total.</span>
      </div>

      {/* Summary Stats */}
      <div className="grid grid-cols-3 gap-4 mb-6">
        <div
          className={clsx('brand-card border-l-4 border-green-400 cursor-pointer transition-all', payStatusFilter === 'Paid' && 'ring-2 ring-green-400')}
          onClick={() => setPayStatusFilter(p => p === 'Paid' ? '' : 'Paid')}
        >
          <div className="text-xs text-gray-400 mb-1">Paid</div>
          <div className="text-xl font-black text-green-700">{fmtDisplay(paidTotal)}</div>
          <div className="text-xs text-gray-400 mt-1">{paid.length} items</div>
          <VATSub ils={paidILS} />
        </div>
        <div
          className={clsx('brand-card border-l-4 border-orange-400 cursor-pointer transition-all', payStatusFilter === 'Not Paid' && 'ring-2 ring-orange-400')}
          onClick={() => setPayStatusFilter(p => p === 'Not Paid' ? '' : 'Not Paid')}
        >
          <div className="text-xs text-gray-400 mb-1">Not Paid</div>
          <div className="text-xl font-black text-orange-700">{fmtDisplay(notPaidTotal)}</div>
          <div className="text-xs text-gray-400 mt-1">{notPaid.length} items</div>
          <VATSub ils={notPaidILS} />
        </div>
        <div
          className={clsx('brand-card border-l-4 border-gray-300 cursor-pointer transition-all', payStatusFilter === 'Pending' && 'ring-2 ring-gray-400')}
          onClick={() => setPayStatusFilter(p => p === 'Pending' ? '' : 'Pending')}
        >
          <div className="text-xs text-gray-400 mb-1">Pending</div>
          <div className="text-xl font-black text-gray-700">{fmtDisplay(pendingTotal)}</div>
          <div className="text-xs text-gray-400 mt-1">{pending.length} items</div>
          <VATSub ils={pendingILS} />
        </div>
      </div>

      {/* Toolbar */}
      <div className="flex items-center gap-3 mb-5 flex-wrap">
        <div className="flex gap-1 bg-gray-100 rounded-xl p-1">
          {[
            { id: 'by-production', label: '🎬 By Production' },
            { id: 'full-table', label: '📋 Full Table' },
            { id: 'by-date', label: '📅 By Date' },
          ].map(t => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={clsx(
                'px-4 py-2 rounded-lg text-sm font-semibold transition-all',
                tab === t.id ? 'bg-white shadow text-gray-800' : 'text-gray-500 hover:text-gray-700'
              )}
            >
              {t.label}
            </button>
          ))}
        </div>
        <input
          className="brand-input"
          style={{ width: 220 }}
          placeholder="Search…"
          value={filter}
          onChange={e => setFilter(e.target.value)}
        />
        {(filter || payStatusFilter) && (
          <button
            className="text-xs text-blue-500 hover:underline"
            onClick={() => { setFilter(''); setPayStatusFilter(''); }}
          >
            Clear filters
          </button>
        )}
        <div className="ml-auto text-sm text-gray-400">
          {filteredItems.length} items
        </div>
      </div>

      {/* BY PRODUCTION */}
      {tab === 'by-production' && (
        <div className="space-y-3">
          {byProduction.length === 0 ? (
            <div className="brand-card text-center py-16">
              <div className="text-4xl mb-3">📭</div>
              <p className="text-sm font-semibold text-gray-400">No items found</p>
              <p className="text-xs text-gray-300 mt-1">Try adjusting your filters</p>
            </div>
          ) : byProduction.map(([prodId, data]) => (
            <AccountingProductionGroup
              key={prodId}
              prodId={prodId}
              data={data}
              fmt={fmt}
              isEditor={isEditor}
              onUpdate={handleUpdate}
              onPaymentStatusChange={handlePaymentStatusChange}
              paymentBlockedId={paymentBlockedId}
              receipts={receipts}
              onReceiptUpdate={handleReceiptUpdate}
            />
          ))}
        </div>
      )}

      {/* FULL TABLE */}
      {tab === 'full-table' && (
        <AccountingFullTable
          items={filteredItems}
          productions={productions}
          fmt={fmt}
          isEditor={isEditor}
          onUpdate={handleUpdate}
          onPaymentStatusChange={handlePaymentStatusChange}
          paymentBlockedId={paymentBlockedId}
          receipts={receipts}
          onReceiptUpdate={handleReceiptUpdate}
        />
      )}

      {/* BY DATE */}
      {tab === 'by-date' && (
        <div className="brand-card p-0 overflow-hidden">
          <div className="table-scroll-wrapper">
            <table className="data-table" style={{ minWidth: 1300 }}>
              <thead>
                <tr>
                  <th>Production</th>
                  <th>Priority</th>
                  <th>Name</th>
                  <th>Role / Item</th>
                  <th>Amount</th>
                  <th>Invoice</th>
                  {RECEIPTS && <th>Receipt Doc</th>}
                  <th>Inv. Status</th>
                  <th>Payment Due</th>
                  <th>Payment Status</th>
                  <th>Paid By / When</th>
                  <th>Method</th>
                  <th style={{ minWidth: 160 }}>Notes</th>
                  <th>Business Type</th>
                  <th>Payment Proof</th>
                </tr>
              </thead>
              <tbody>
                {byDate.items.length === 0 ? (
                  <tr><td colSpan={14} className="text-center py-10 text-gray-400 text-sm">📭 No items found — try adjusting your filters</td></tr>
                ) : byDate.items.map(item => {
                  const isOverdue = item.payment_due && new Date(item.payment_due) < byDate.today && item.payment_status !== 'Paid';
                  const isDueSoon = item.payment_due && !isOverdue && item.payment_status !== 'Paid' &&
                    (new Date(item.payment_due) - byDate.today) < 7 * 86400000;
                  return (
                    <AccountingRow
                      key={item.id}
                      item={item}
                      fmt={fmt}
                      isEditor={isEditor}
                      showProduction
                      productionName={productions.find(p => p.id === item.production_id)?.project_name}
                      onUpdate={handleUpdate}
                      onPaymentStatusChange={handlePaymentStatusChange}
                      paymentBlocked={paymentBlockedId === item.id}
                      receipt={receipts.find(r => r.line_item_id === item.id)}
                      onReceiptUpdate={handleReceiptUpdate}
                      priorityBadge={
                        item.payment_status === 'Paid' ? <span className="text-xs text-green-500">✓ Paid</span> :
                        isOverdue ? <span className="badge text-xs" style={{ background: '#fee2e2', color: '#b91c1c', border: '1px solid #fca5a5' }}>⚠ Overdue</span> :
                        isDueSoon ? <span className="badge text-xs" style={{ background: '#fff7ed', color: '#c2410c', border: '1px solid #fdba74' }}>Due soon</span> :
                        <span className="text-xs text-gray-300">—</span>
                      }
                    />
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Payment Confirmation Modal */}
      {pendingPayment && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'rgba(0,0,0,0.4)' }}>
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md p-6 animate-fade-in">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-bold text-gray-800">Confirm Payment</h3>
              <button onClick={() => setPendingPayment(null)} className="p-1 rounded hover:bg-gray-100">
                <X size={16} />
              </button>
            </div>
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">Who paid?</label>
                <div className="flex flex-wrap gap-2 mb-2">
                  {payers.map(name => (
                    <button
                      key={name}
                      onClick={() => setPayerName(name)}
                      className={clsx(
                        'flex items-center gap-1 px-3 py-1.5 rounded-full text-sm font-medium border transition-colors',
                        payerName === name
                          ? 'border-blue-500 bg-blue-50 text-blue-700'
                          : 'border-gray-200 text-gray-600 hover:border-gray-300'
                      )}
                    >
                      {name}
                      <span onClick={e => { e.stopPropagation(); removePayer(name); }} className="ml-1 text-gray-400 hover:text-red-500">×</span>
                    </button>
                  ))}
                </div>
                <div className="flex gap-2">
                  <input
                    className="brand-input text-sm flex-1"
                    placeholder="Add person…"
                    value={newPayer}
                    onChange={e => setNewPayer(e.target.value)}
                    onKeyDown={e => e.key === 'Enter' && addPayer()}
                  />
                  <button onClick={addPayer} className="px-3 py-1.5 rounded-lg bg-gray-100 hover:bg-gray-200 text-sm">
                    <Plus size={14} />
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1.5">Date</label>
                  <input type="date" className="brand-input text-sm" value={payDate} onChange={e => setPayDate(e.target.value)} />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1.5">Time</label>
                  <input type="time" className="brand-input text-sm" value={payTime} onChange={e => setPayTime(e.target.value)} />
                </div>
              </div>
              {payerName && (
                <div className="text-xs text-gray-400 bg-gray-50 rounded-lg p-2">
                  Note: Paid by <strong>{payerName}</strong> on {payDate} at {payTime}
                </div>
              )}
            </div>
            <div className="flex gap-3 mt-6">
              <button onClick={() => setPendingPayment(null)} className="flex-1 py-2.5 rounded-xl border border-gray-200 text-sm text-gray-600 hover:bg-gray-50">
                Cancel
              </button>
              <button
                onClick={confirmPayment}
                disabled={!payerName}
                className="flex-1 btn-cta py-2.5 rounded-xl text-sm"
                style={{ opacity: !payerName ? 0.5 : 1 }}
              >
                Confirm Paid
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Collapsible production group ───────────────────────────────────────────

function AccountingProductionGroup({ prodId, data, fmt, isEditor, onUpdate, onPaymentStatusChange, paymentBlockedId, receipts = [], onReceiptUpdate }) {
  const usdItems = data.items.filter(i => (i.currency_code || 'USD') === 'USD');
  const ilsItems = data.items.filter(i => i.currency_code === 'ILS');
  const hasMixed = usdItems.length > 0 && ilsItems.length > 0;
  const usdTotal = usdItems.reduce((s, i) => s + (parseFloat(i.actual_spent) || parseFloat(i.planned_budget) || 0), 0);
  const ilsTotal = ilsItems.reduce((s, i) => s + (parseFloat(i.actual_spent) || parseFloat(i.planned_budget) || 0), 0);
  const usdPaid = usdItems.filter(i => i.payment_status === 'Paid').reduce((s, i) => s + (parseFloat(i.actual_spent) || parseFloat(i.planned_budget) || 0), 0);
  const ilsPaid = ilsItems.filter(i => i.payment_status === 'Paid').reduce((s, i) => s + (parseFloat(i.actual_spent) || parseFloat(i.planned_budget) || 0), 0);
  const usdUnpaid = usdTotal - usdPaid;
  const ilsUnpaid = ilsTotal - ilsPaid;
  // For simple single-currency display
  const total = hasMixed ? usdTotal : (ilsItems.length > 0 ? ilsTotal : usdTotal);
  const paidTotal = hasMixed ? usdPaid : (ilsItems.length > 0 ? ilsPaid : usdPaid);
  const notPaidTotal = total - paidTotal;
  const totalCurrency = ilsItems.length > 0 && usdItems.length === 0 ? 'ILS' : 'USD';
  const allPaid = data.items.length > 0 && data.items.every(i => i.payment_status === 'Paid');

  // Auto-collapse when fully paid; allow manual toggle
  const [expanded, setExpanded] = useState(!allPaid);

  return (
    <div className={clsx('brand-card transition-all', allPaid && 'border border-green-200 bg-green-50/40')}>
      <button className="w-full flex items-center justify-between" onClick={() => setExpanded(e => !e)}>
        <div className="flex items-center gap-3">
          {expanded
            ? <ChevronDown size={14} className={allPaid ? 'text-green-400' : 'text-gray-400'} />
            : <ChevronRight size={14} className={allPaid ? 'text-green-400' : 'text-gray-400'} />}
          <span className="font-mono text-xs font-bold" style={{ color: 'var(--brand-secondary)' }}>{prodId}</span>
          <span className={clsx('font-semibold', allPaid ? 'text-green-800' : 'text-gray-800')}>
            {data.production?.project_name || ''}
          </span>
          <span className="text-xs text-gray-400">{data.items.length} items</span>
          {allPaid && (
            <span className="flex items-center gap-1 text-[11px] font-semibold text-green-700 bg-green-100 border border-green-200 rounded-full px-2.5 py-0.5">
              ✓ Payments Completed
            </span>
          )}
        </div>
        <div className="flex items-center gap-4">
          {hasMixed ? (
            <>
              <span className="text-xs text-green-600 font-semibold">✓ ${usdPaid.toLocaleString()} + ₪{ilsPaid.toLocaleString()}</span>
              {(usdUnpaid > 0 || ilsUnpaid > 0) && <span className="text-xs text-orange-600 font-semibold">⊘ ${usdUnpaid.toLocaleString()} + ₪{ilsUnpaid.toLocaleString()}</span>}
              <span className="font-bold text-sm" style={{ color: 'var(--brand-primary)' }}>${usdTotal.toLocaleString()} + ₪{ilsTotal.toLocaleString()}</span>
            </>
          ) : allPaid ? (
            <span className="text-sm font-bold text-green-700">{fmtNative(total, totalCurrency)}</span>
          ) : (
            <>
              <span className="text-xs text-green-600 font-semibold">✓ {fmtNative(paidTotal, totalCurrency)}</span>
              <span className="text-xs text-orange-600 font-semibold">⊘ {fmtNative(notPaidTotal, totalCurrency)}</span>
              <span className="font-bold text-sm" style={{ color: 'var(--brand-primary)' }}>{fmtNative(total, totalCurrency)}</span>
            </>
          )}
        </div>
      </button>

      {expanded && (
        <div className="mt-3 pt-3 border-t border-green-100 table-scroll-wrapper">
          <table className="data-table" style={{ minWidth: 1300 }}>
            <thead>
              <tr>
                <th>Name</th>
                <th>Role / Item</th>
                <th>Amount</th>
                <th>Invoice</th>
                {RECEIPTS && <th>Receipt Doc</th>}
                <th>Inv. Status</th>
                <th>Payment Due</th>
                <th>Payment Status</th>
                <th>Paid By / When</th>
                <th>Method</th>
                <th style={{ minWidth: 160 }}>Notes</th>
                <th>Business Type</th>
                <th>Payment Proof</th>
              </tr>
            </thead>
            <tbody>
              {[...data.items]
                .sort((a, b) => (a.payment_status === 'Paid' ? 1 : 0) - (b.payment_status === 'Paid' ? 1 : 0))
                .map(item => (
                  <AccountingRow
                    key={item.id}
                    item={item}
                    fmt={fmt}
                    isEditor={isEditor}
                    onUpdate={onUpdate}
                    onPaymentStatusChange={onPaymentStatusChange}
                    paymentBlocked={paymentBlockedId === item.id}
                    receipt={receipts.find(r => r.line_item_id === item.id)}
                    onReceiptUpdate={onReceiptUpdate}
                  />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// ─── Full table view ─────────────────────────────────────────────────────────

function AccountingFullTable({ items, productions, fmt, isEditor, onUpdate, onPaymentStatusChange, paymentBlockedId, receipts = [], onReceiptUpdate }) {
  const sorted = [...items].sort((a, b) => (a.payment_status === 'Paid' ? 1 : 0) - (b.payment_status === 'Paid' ? 1 : 0));
  return (
    <div className="brand-card p-0 overflow-hidden">
      <div className="table-scroll-wrapper">
        <table className="data-table" style={{ minWidth: 1400 }}>
          <thead>
            <tr>
              <th>Production</th>
              <th>Name</th>
              <th>Role / Item</th>
              <th>Amount</th>
              <th>Invoice</th>
              {RECEIPTS && <th>Receipt Doc</th>}
              <th>Inv. Status</th>
              <th>Payment Due</th>
              <th>Payment Status</th>
              <th>Method</th>
              <th style={{ minWidth: 160 }}>Notes</th>
              <th>Business Type</th>
              <th>Payment Proof</th>
            </tr>
          </thead>
          <tbody>
            {sorted.length === 0 ? (
              <tr><td colSpan={13} className="text-center py-10 text-gray-400 text-sm">📭 No items found — try adjusting your filters</td></tr>
            ) : sorted.map(item => (
              <AccountingRow
                key={item.id}
                item={item}
                fmt={fmt}
                isEditor={isEditor}
                showProduction
                productionName={productions.find(p => p.id === item.production_id)?.project_name}
                onUpdate={onUpdate}
                onPaymentStatusChange={onPaymentStatusChange}
                paymentBlocked={paymentBlockedId === item.id}
                receipt={receipts.find(r => r.line_item_id === item.id)}
                onReceiptUpdate={onReceiptUpdate}
              />
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ─── Single editable accounting row ─────────────────────────────────────────

function AccountingRow({ item, fmt, isEditor, showProduction, productionName, onUpdate, onPaymentStatusChange, priorityBadge, paymentBlocked, receipt, onReceiptUpdate }) {
  const { lists } = useLists();
  const [editingScreenshot, setEditingScreenshot] = useState(false);
  const [editingReceiptUrl, setEditingReceiptUrl] = useState(false);
  const [editingDueDate, setEditingDueDate] = useState(false);

  return (
    <tr className={clsx(
      item.payment_status === 'Paid' && item.invoice_type === 'cheshbon_iska' && RECEIPTS && !receipt?.receipt_url
        ? 'bg-orange-50'
        : item.payment_status === 'Paid' ? 'paid-row' : ''
    )}>
      {showProduction && (
        <td className="font-mono text-xs font-semibold" style={{ color: 'var(--brand-secondary)' }}>
          {productionName || item.production_id}
        </td>
      )}
      {priorityBadge !== undefined && <td>{priorityBadge}</td>}

      {/* Name */}
      <td className="font-medium text-sm">{item.full_name || '—'}</td>

      {/* Role / Item */}
      <td className="text-gray-600 text-sm">{item.item || '—'}</td>

      {/* Amount */}
      <td className="font-semibold">{fmtNative(parseFloat(item.actual_spent) || parseFloat(item.planned_budget) || 0, item.currency_code || 'USD')}</td>

      {/* Invoice URL — read-only; set via InvoiceModal on production board */}
      <td>
        {item.invoice_url ? (
          <div className="flex items-center gap-1">
            <span className="text-xs text-green-600 font-semibold">✓</span>
            <CloudLinks {...detectCloudUrl(item.invoice_url, item.drive_url, item.dropbox_url)} />
          </div>
        ) : (
          <span className="text-gray-300 text-xs">—</span>
        )}
      </td>

      {/* Receipt Doc — only relevant for cheshbon_iska items */}
      {RECEIPTS && <td>
        {item.invoice_type === 'cheshbon_iska' && item.payment_status === 'Paid' ? (
          receipt?.receipt_url ? (
            <div className="flex items-center gap-1">
              <span className="text-xs text-green-600 font-semibold">✓</span>
              <CloudLinks {...detectCloudUrl(receipt.receipt_url)} />
              {isEditor && (
                <button onClick={() => setEditingReceiptUrl(true)} className="text-gray-300 hover:text-gray-500 ml-1 text-xs">✏</button>
              )}
            </div>
          ) : editingReceiptUrl ? (
            <input
              autoFocus
              className="text-xs border rounded px-2 py-1 outline-none"
              style={{ borderColor: 'var(--brand-border)', width: 140 }}
              defaultValue=""
              onBlur={e => { if (receipt && e.target.value) onReceiptUpdate(receipt.id, e.target.value); setEditingReceiptUrl(false); }}
              onKeyDown={e => {
                if (e.key === 'Enter') e.target.blur();
                if (e.key === 'Escape') setEditingReceiptUrl(false);
              }}
              placeholder="Paste receipt URL…"
            />
          ) : (
            <button
              onClick={() => isEditor && setEditingReceiptUrl(true)}
              className="text-[10px] font-semibold text-orange-600 bg-orange-50 border border-orange-200 rounded px-1.5 py-0.5 hover:bg-orange-100 transition-colors"
              title="Awaiting חשבונית מס/קבלה receipt"
            >
              ⚠ Missing
            </button>
          )
        ) : (
          <span className="text-gray-300 text-xs">—</span>
        )}
      </td>}

      {/* Invoice Status */}
      <td>
        {isEditor ? (
          <select
            value={item.invoice_status || ''}
            onChange={e => onUpdate(item.id, 'invoice_status', e.target.value)}
            className={clsx(
              'text-xs border rounded px-2 py-1 outline-none cursor-pointer font-semibold',
              item.invoice_status === 'Received' ? 'bg-green-50 border-green-200 text-green-700' :
              item.invoice_status === 'Pending' ? 'bg-orange-50 border-orange-200 text-orange-700' :
              'border-gray-200 text-gray-400'
            )}
          >
            <option value="">—</option>
            {INVOICE_STATUS.map(s => <option key={s}>{s}</option>)}
          </select>
        ) : (
          item.invoice_status ? (
            <span className={clsx('badge text-xs',
              item.invoice_status === 'Received' ? 'inv-status-paid' :
              'inv-status-pending'
            )}>
              {item.invoice_status}
            </span>
          ) : <span className="text-gray-300 text-xs">—</span>
        )}
      </td>

      {/* Payment Due — inline editable */}
      <td className="text-xs whitespace-nowrap">
        {editingDueDate ? (
          <input
            type="date"
            autoFocus
            className="text-xs border rounded px-1.5 py-0.5 outline-none"
            style={{ borderColor: 'var(--brand-accent)', width: 130 }}
            defaultValue={item.payment_due ? item.payment_due.slice(0, 10) : ''}
            onBlur={e => {
              if (e.target.value) onUpdate(item.id, 'payment_due', new Date(e.target.value).toISOString());
              else onUpdate(item.id, 'payment_due', null);
              setEditingDueDate(false);
            }}
            onKeyDown={e => {
              if (e.key === 'Enter') e.target.blur();
              if (e.key === 'Escape') setEditingDueDate(false);
            }}
          />
        ) : isEditor ? (
          <button
            onClick={() => setEditingDueDate(true)}
            className={clsx(
              'hover:underline cursor-pointer',
              item.payment_due
                ? new Date(item.payment_due) < new Date() && item.payment_status !== 'Paid'
                  ? 'text-red-500 font-semibold'
                  : 'text-gray-500'
                : 'text-gray-300 hover:text-gray-500'
            )}
            title="Click to set payment due date"
          >
            {item.payment_due ? formatDateIST(item.payment_due) : '+ Set date'}
          </button>
        ) : (
          <span className={item.payment_due ? 'text-gray-500' : 'text-gray-300'}>
            {item.payment_due ? formatDateIST(item.payment_due) : '—'}
          </span>
        )}
      </td>

      {/* Payment Status */}
      <td>
        {isEditor ? (
          <div>
            <select
              value={item.payment_status || 'Not Paid'}
              onChange={e => onPaymentStatusChange(item.id, e.target.value)}
              className={clsx(
                'text-xs border rounded px-2 py-1 outline-none cursor-pointer font-semibold',
                item.payment_status === 'Paid' ? 'bg-green-50 border-green-200 text-green-700' :
                item.payment_status === 'Pending' ? 'bg-gray-100 border-gray-200 text-gray-600' :
                'bg-orange-50 border-orange-200 text-orange-700'
              )}
            >
              {PAYMENT_STATUS.map(s => <option key={s}>{s}</option>)}
            </select>
            {paymentBlocked && (
              <div className="text-[10px] text-red-600 bg-red-50 border border-red-200 rounded px-1.5 py-1 mt-1 max-w-[160px]">
                ⚠ Invoice must be received with a link first
              </div>
            )}
          </div>
        ) : (
          <span className={clsx('badge text-xs',
            item.payment_status === 'Paid' ? 'status-done' :
            item.payment_status === 'Pending' ? 'status-not-started' :
            'status-working'
          )}>
            {item.payment_status || 'Not Paid'}
          </span>
        )}
      </td>

      {/* Paid By / When */}
      <td>
        {item.payment_status === 'Paid' ? (
          <div className="flex flex-col gap-0.5">
            {(item.paid_by || parsePaidBy(item.payment_note)) && (
              <span className="text-xs font-semibold text-gray-800">{item.paid_by || parsePaidBy(item.payment_note)}</span>
            )}
            {item.paid_at && (
              <span className="text-[10px] text-gray-400">{fmtPayDate(item.paid_at)}</span>
            )}
          </div>
        ) : (
          <span className="text-gray-300 text-xs">—</span>
        )}
      </td>

      {/* Payment Method */}
      <td>
        {isEditor ? (
          <select
            value={item.payment_method || ''}
            onChange={e => onUpdate(item.id, 'payment_method', e.target.value)}
            className="text-xs border rounded px-2 py-1 outline-none cursor-pointer"
            style={{ borderColor: 'var(--brand-border)' }}
          >
            <option value="">—</option>
            {lists.paymentMethods.map(m => <option key={m}>{m}</option>)}
          </select>
        ) : (
          <span className="text-xs text-gray-600">{item.payment_method || '—'}</span>
        )}
      </td>

      {/* Notes */}
      <td>
        {isEditor ? (
          <input
            className="text-xs border rounded px-2 py-1 w-full outline-none"
            style={{ borderColor: 'var(--brand-border)' }}
            value={item.notes || ''}
            onChange={e => onUpdate(item.id, 'notes', e.target.value)}
            placeholder="Notes…"
          />
        ) : (
          <span className="text-xs text-gray-500">{item.notes || '—'}</span>
        )}
      </td>

      {/* Business Type */}
      <td>
        {isEditor ? (
          <select
            value={item.business_type || ''}
            onChange={e => onUpdate(item.id, 'business_type', e.target.value)}
            className="text-xs border rounded px-2 py-1 outline-none cursor-pointer"
            style={{ borderColor: 'var(--brand-border)' }}
          >
            <option value="">—</option>
            {lists.businessTypes.map(t => <option key={t}>{t}</option>)}
          </select>
        ) : (
          <span className="text-xs">{item.business_type || '—'}</span>
        )}
      </td>

      {/* Payment Proof */}
      <td>
        {editingScreenshot ? (
          <input
            autoFocus
            className="text-xs border rounded px-2 py-1 outline-none"
            style={{ borderColor: 'var(--brand-border)', width: 140 }}
            defaultValue={item.payment_screenshot_url || ''}
            onBlur={e => { onUpdate(item.id, 'payment_screenshot_url', e.target.value); setEditingScreenshot(false); }}
            onKeyDown={e => {
              if (e.key === 'Enter') e.target.blur();
              if (e.key === 'Escape') setEditingScreenshot(false);
            }}
            placeholder="https://…"
          />
        ) : item.payment_screenshot_url ? (
          <div className="flex items-center gap-1">
            <span className="text-xs text-green-600 font-semibold">✓</span>
            <CloudLinks {...detectCloudUrl(item.payment_screenshot_url || item.payment_proof_url, item.payment_proof_drive_url, item.payment_proof_dropbox_url)} />
            {isEditor && (
              <button onClick={() => setEditingScreenshot(true)} className="text-gray-300 hover:text-gray-500 ml-1 text-xs">✏</button>
            )}
          </div>
        ) : isEditor ? (
          <button onClick={() => setEditingScreenshot(true)}
            className="flex items-center gap-1 text-xs text-blue-500 hover:underline">
            <Upload size={10} /> Add
          </button>
        ) : <span className="text-gray-300 text-xs">—</span>}
      </td>

      {/* Delete */}
      {isEditor && (
        <td className="text-center">
          <button
            onClick={async () => {
              if (!confirm(`Delete "${item.full_name || item.item}" from the budget? Their contract and casting stay.`)) return;
              try {
                // only the line: a contract or a cast member is deleted from the production's Budget Table, which asks about each
                const r = await Promise.resolve(deleteLineItem(item.id, { deleteContract: 'false', deleteCast: 'false' }));
                if (r?.cancelled) return;
                refresh();
              } catch (e) { toast.error(e.message || 'Couldn’t delete this line'); }
            }}
            className="p-1 rounded hover:bg-red-50 text-gray-300 hover:text-red-500 transition-colors"
            title="Delete line"
          >
            <Trash2 size={12} />
          </button>
        </td>
      )}

    </tr>
  );
}
