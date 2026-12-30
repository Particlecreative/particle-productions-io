// Saving a script (30 Dec 2026): one save at a time, a failed save says so and tries again, and a save never goes over
// someone else's changes without asking. Used by the script editor and by the shared link's page.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

const newId = () => (globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`).replace(/[^A-Za-z0-9-]/g, '');
/** This browser tab. The server uses it to tell "me" from "someone else, or my other tab". */
export const TAB = newId();

const inflight = new Map();   // script → the save on its way, so opening it again waits for it
export const waitForSaves = (key) => (inflight.get(key) || Promise.resolve()).catch(() => {});

export function saveProblem(status, data = {}) {
  if (status === 409 && data.code === 'conflict') return { kind: 'conflict', by: data.by, at: data.at, rev: data.rev };
  if (status === 413) return { kind: 'too_big', text: 'This script is too big to save (over 50 MB). Remove some of its pictures, and it saves again.' };
  if (status === 401) return { kind: 'signed_out', text: 'You’re signed out. Sign in to CP in another tab, then press Try again.' };
  if (status === 403 || status === 404) return { kind: 'gone', text: 'You can’t save to this script any more. It may have been deleted, or the link changed.' };
  if (!status) return { kind: 'offline', text: 'No connection to CP.', retry: true };
  return { kind: 'server', text: 'CP couldn’t save this.', retry: true };
}

/** The engine without React, so it can be tested. send(payload, meta) → Response; emit(state) on every change. */
export function createSaver({ send, emit = () => {}, delay = 1500, retryIn = [10000, 20000, 40000, 60000], key = null }) {
  const s = { rev: null, pending: null, timer: null, running: null, problem: null, refused: null, tries: 0, savedAt: null };
  const state = () => ({
    status: s.problem ? (s.problem.kind === 'conflict' ? 'conflict' : 'failed') : s.running ? 'saving' : s.pending ? 'unsaved' : 'saved',
    problem: s.problem, savedAt: s.savedAt,
  });
  const tell = () => emit(state());
  const later = (ms) => { clearTimeout(s.timer); s.timer = setTimeout(() => { run(); }, ms); };

  async function run({ replace = false, again = false } = {}) {
    clearTimeout(s.timer); s.timer = null;
    while (s.running) await s.running;
    if (!s.pending) return !s.problem;
    if (s.problem?.kind === 'conflict' && !replace && !again) return false;
    const payload = s.pending;
    s.pending = null;
    const meta = { tab: TAB, brief: true };
    const over = replace && s.problem?.kind === 'conflict';
    const base = over ? s.problem.rev : s.rev;
    if (over) meta.replace = true;                       // the server puts the text it replaces in Versions first
    if (Number.isInteger(base)) meta.base_rev = base;
    let ok = false;
    const job = (async () => {
      let status = 0; let data = {};
      try { const res = await send(payload, meta); status = res.status; data = await res.json().catch(() => ({})); ok = res.ok; } catch { ok = false; status = 0; }
      if (ok) {
        if (Number.isInteger(data.scenes_rev)) s.rev = data.scenes_rev;
        s.problem = null; s.refused = null; s.tries = 0; s.savedAt = new Date();
      } else {
        s.pending = s.pending || payload;              // newer typing wins, otherwise keep what wasn't saved
        s.problem = saveProblem(status, data);
        if (s.problem.kind === 'conflict') s.refused = payload;      // the server put this text in Versions
        if (s.problem.retry) { later(retryIn[Math.min(s.tries, retryIn.length - 1)]); s.tries += 1; }
      }
    })();
    s.running = job;
    if (key) inflight.set(key, job);
    tell();
    await job;
    s.running = null;
    if (key && inflight.get(key) === job) inflight.delete(key);
    tell();
    return ok;
  }

  return {
    state,
    /** Something changed: save it in a moment. */
    queue(payload) { s.pending = payload; if (s.problem?.kind !== 'conflict') later(delay); tell(); },
    /** Save what's waiting now. → true when everything is on the server. */
    async flush() { for (let i = 0; i < 3 && (s.pending || s.running); i++) { if (!(await run())) return false; } return !s.pending && !s.problem; },
    retry: () => run(),
    /** After a conflict: save mine over theirs (the server keeps theirs in Versions). */
    useMine: () => run({ replace: true }),
    /** Before opening the newest: what was typed after the refusal goes to Versions too. → false when that didn't work. */
    async keepMine() {
      while (s.running) await s.running;
      if (s.problem?.kind === 'conflict' && s.pending && s.pending !== s.refused) await run({ again: true });
      return !s.problem || s.problem.kind === 'conflict';
    },
    /** The page now shows exactly what the server has: nothing is waiting. */
    reset(rev) { clearTimeout(s.timer); s.timer = null; s.pending = null; s.problem = null; s.refused = null; s.tries = 0; s.rev = Number.isInteger(rev) ? rev : null; tell(); },
    waiting: () => !!(s.pending || s.running),
    stop() { clearTimeout(s.timer); s.timer = null; if (s.pending && s.pending !== s.refused) run({ again: true }); },   // leaving: send what's left
  };
}

/** For a page: { status, problem, savedAt, queue, flush, retry, useMine, reset }. */
export function useScriptSaver({ key, send, delay }) {
  const sendRef = useRef(send);
  sendRef.current = send;
  const [state, setState] = useState({ status: 'saved', problem: null, savedAt: null });
  const alive = useRef(true);
  const saver = useMemo(() => createSaver({ key, delay, send: (...a) => sendRef.current(...a), emit: (x) => queueMicrotask(() => { if (alive.current) setState((p) => (p.status === x.status && p.problem === x.problem && p.savedAt === x.savedAt ? p : x)); }) }), [key, delay]);
  useEffect(() => {
    alive.current = true;
    const warn = (e) => { if (saver.waiting()) { e.preventDefault(); e.returnValue = ''; } };
    window.addEventListener('beforeunload', warn);
    return () => { alive.current = false; window.removeEventListener('beforeunload', warn); saver.stop(); };
  }, [saver]);
  const queue = useCallback((p) => saver.queue(p), [saver]);
  return { ...state, queue, flush: saver.flush, retry: saver.retry, useMine: saver.useMine, keepMine: saver.keepMine, reset: saver.reset };
}
