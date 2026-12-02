// Script statuses (1 Dec 2026): Draft → Review → Approved → In production. "archived" stays for old scripts.
// One place for the label and colours, so the cards, the list, the on-set page and the editor say the same thing.
import { FileText, Eye, CheckCircle2, Clapperboard, Archive } from 'lucide-react';

export const SCRIPT_STATUSES = [
  { key: 'draft', label: 'Draft', pill: 'bg-gray-100 text-gray-600', dot: 'bg-gray-400', icon: FileText },
  { key: 'review', label: 'Review', pill: 'bg-amber-100 text-amber-700', dot: 'bg-amber-500', icon: Eye },
  { key: 'approved', label: 'Approved', pill: 'bg-emerald-100 text-emerald-700', dot: 'bg-emerald-500', icon: CheckCircle2 },
  { key: 'production', label: 'In production', pill: 'bg-indigo-100 text-indigo-600', dot: 'bg-indigo-500', icon: Clapperboard },
];
export const ARCHIVED = { key: 'archived', label: 'Archived', pill: 'bg-gray-100 text-gray-400', dot: 'bg-gray-300', icon: Archive };

/** The four steps, in order (archived isn't a step). */
export const STATUS_FLOW = SCRIPT_STATUSES.map(s => s.key);

export function statusMeta(key) {
  return SCRIPT_STATUSES.find(s => s.key === key) || (key === 'archived' ? ARCHIVED : SCRIPT_STATUSES[0]);
}

/** 0–3 along Draft → Review → Approved → In production (-1 for archived). */
export const statusStep = (key) => STATUS_FLOW.indexOf(key);
