// Shared words and colours for script sharing (the Share dialog, the share page, the PDF pack). 2 Dec 2026.
import { Eye, MessageSquare, PenLine, Pencil, Table2, LayoutGrid, Clapperboard, Play } from 'lucide-react';

export const ROLES = [
  { id: 'view', label: 'View', icon: Eye, desc: 'Read only — no comments' },
  { id: 'comment', label: 'Comment', icon: MessageSquare, desc: 'Comment, approve or request changes' },
  { id: 'suggest', label: 'Suggest', icon: PenLine, desc: 'All of that, plus propose text changes' },
  { id: 'edit', label: 'Edit', icon: Pencil, desc: 'Change the script directly. The text before their edits stays in Versions' },
];
export const roleMeta = (id) => ROLES.find((r) => r.id === id) || ROLES[0];

export const VIEWS = [
  { id: 'table', label: 'Script', icon: Table2, desc: 'The script table' },
  { id: 'storyboard', label: 'Storyboard', icon: LayoutGrid, desc: 'Frames + text' },
  { id: 'shoot', label: 'Shoot board', icon: Clapperboard, desc: 'Shot board + shot list' },
  { id: 'play', label: 'Play', icon: Play, desc: 'The animatic' },
];
export const ALL_VIEWS = VIEWS.map((v) => v.id);

export const STATUSES = {
  draft: { label: 'Draft', pill: 'bg-gray-100 text-gray-600 ring-gray-200', dot: 'bg-gray-400' },
  review: { label: 'In review', pill: 'bg-amber-50 text-amber-700 ring-amber-200', dot: 'bg-amber-500' },
  approved: { label: 'Approved', pill: 'bg-emerald-50 text-emerald-700 ring-emerald-200', dot: 'bg-emerald-500' },
  production: { label: 'In production', pill: 'bg-indigo-50 text-indigo-700 ring-indigo-200', dot: 'bg-indigo-500' },
  archived: { label: 'Archived', pill: 'bg-gray-100 text-gray-400 ring-gray-200', dot: 'bg-gray-300' },
};
export const statusMeta = (s) => STATUSES[s] || STATUSES.draft;

export const EXPIRY_OPTIONS = [
  { id: 'none', label: 'No expiry' },
  { id: '7', label: '7 days' },
  { id: '30', label: '30 days' },
  { id: 'date', label: 'Pick a date' },
];

export const fmtDate = (d, withTime = false) => {
  if (!d) return '';
  const x = new Date(d);
  if (Number.isNaN(x.getTime())) return '';
  return x.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric', ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}) });
};

/** "2h ago", "3d ago", or the date. */
export const ago = (d) => {
  if (!d) return '';
  const s = (Date.now() - new Date(d).getTime()) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 7 * 86400) return `${Math.floor(s / 86400)}d ago`;
  return fmtDate(d);
};

export const shareUrlFor = (token) => (token ? `${window.location.origin}/script/${token}` : '');
