// The public script page (/script/:token). 2 Dec 2026 (Tomer: "do all"): a calm modern header (brand, title, status,
// version, approval stamp), tabs for exactly the views the link allows (Script · VO · Storyboard · Shoot board · Shot
// list), Approve / Request changes for comment / suggest / edit links, Suggest-a-change for suggest links, the branded
// PDF pack, a password screen and an expired / turned-off screen. Old links keep working (their role = share_mode).
import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useParams } from 'react-router-dom';
import {
  Table2, Volume2, LayoutGrid, X, Loader2, MessageSquare, Check, Play, Pause, Download, Copy, ChevronDown,
  Image as ImageIcon, FileText, FileDown, Clapperboard, ListChecks, PenLine, UserRound, Headphones,
} from 'lucide-react';
import DOMPurify from 'dompurify';
import clsx from 'clsx';
import { CommentSidebar, NameModal } from '../components/scripts/CommentPanel';
import { StoryboardGrid, ScenePresenter, ImageLightbox, SceneText, sceneImageItems, itemIndex, useFrameRatio } from '../components/scripts/ScriptViews';
import { ShootBoard, ShotList, shotFrameItems } from '../components/scripts/share/ShootViews';
import { shown } from '../lib/archived';
import { GateScreen, ApprovalBar, DecisionModal, SuggestModal, StatusPill } from '../components/scripts/share/ShareParts';
import { shareFetch, saveShareKey, unlockShare, logOpen, sendDecision, sendSuggestion, visitId } from '../components/scripts/share/shareApi';
import { printScriptPack } from '../components/scripts/share/printPack';
import { withShotFrames } from '../lib/boardFrames';
import { useScriptSaver } from '../lib/scriptSaver';
import SaveProblem from '../components/scripts/SaveProblem';
import { fmtDate, roleMeta } from '../components/scripts/share/shareMeta';

// Sanitize and render rich text (muted spans, bold, italic, colors)
const PURIFY_CONFIG = {
  ALLOWED_TAGS: ['b', 'i', 'u', 'strong', 'em', 'span', 'br', 'font', 'div', 'p'],
  ALLOWED_ATTR: ['style', 'class', 'data-muted', 'color'],
};
function RichTextDisplay({ html, className }) {
  if (!html) return <span className={className}>—</span>;
  const clean = DOMPurify.sanitize(html, PURIFY_CONFIG);
  return <span className={className} dangerouslySetInnerHTML={{ __html: clean }} />;
}

// Editable rich text cell for share page edit mode — renders HTML instead of showing raw tags
function EditableRichText({ html, onChange, className, placeholder, autoFocus = false }) {
  const ref = useRef(null);
  const lastHtml = useRef(html);

  useEffect(() => {   // opened by a click on the clean text: caret at the end, ready to type
    if (!autoFocus || !ref.current) return;
    ref.current.focus();
    try { const r = document.createRange(); r.selectNodeContents(ref.current); r.collapse(false); const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(r); } catch { /* old browser */ }
  }, [autoFocus]);

  useEffect(() => {
    if (ref.current && html !== lastHtml.current) {
      ref.current.innerHTML = DOMPurify.sanitize(html || '', PURIFY_CONFIG);
      lastHtml.current = html;
    }
  }, [html]);

  useEffect(() => {
    if (ref.current) ref.current.innerHTML = DOMPurify.sanitize(html || '', PURIFY_CONFIG);
  }, []); // eslint-disable-line

  function handleInput() {
    const newHtml = ref.current?.innerHTML || '';
    lastHtml.current = newHtml;
    onChange(newHtml);
  }

  return (
    <div ref={ref} contentEditable suppressContentEditableWarning onInput={handleInput}
      className={`${className} outline-none min-h-[60px] whitespace-pre-wrap`} data-placeholder={placeholder} />
  );
}

// Edit-enabled links (30 Nov 2026): the text reads clean (reflowed, no stray <br>, no "WE SEE:") like everywhere else,
// and turns into the editor on click; selecting text to comment on it doesn't open the editor.
function ClickToEdit({ html, onChange, field, className, placeholder, clamp }) {
  const [editing, setEditing] = useState(false);
  if (editing) {
    return (
      <div onBlur={() => setEditing(false)}>
        <EditableRichText html={html || ''} onChange={onChange} className={`${className} rounded-lg -mx-1 px-1 bg-white ring-2 ring-indigo-200`} placeholder={placeholder} autoFocus />
      </div>
    );
  }
  const open = () => { if (!String(window.getSelection?.() || '').trim()) setEditing(true); };
  return (
    <div role="button" tabIndex={0} title="Click to edit" onClick={open} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); setEditing(true); } }}
      className="cursor-text rounded-lg -mx-1 px-1 transition-colors hover:bg-gray-50 hover:ring-1 hover:ring-gray-200">
      <SceneText html={html} field={field} clamp={clamp} className={`${className} select-text`} empty={<span className="text-gray-300 italic">{placeholder}</span>} />
    </div>
  );
}

// Script · VO · Storyboard — the Storyboard tab has Scenes | Shots (Shots = the Shoot Mode board + shot list), 2 Dec 2026
const TABS = [
  { key: 'table', views: ['table'], label: 'Script', icon: Table2 },
  { key: 'vo', views: ['table'], label: 'VO', icon: Volume2 },
  { key: 'storyboard', views: ['storyboard', 'shoot'], label: 'Storyboard', icon: LayoutGrid },
];
/** The tabs a link shows: a tab appears when the link allows one of its views ('shoot' only counts with shots). */
const tabsFor = (allowed, hasShots) => TABS.filter((t) => t.views.some((v) => allowed.includes(v) && (v !== 'shoot' || hasShots)));

const GATE_CODES = { password_required: 'password', expired: 'expired', revoked: 'revoked', not_found: 'not_found' };

export default function ScriptSharePage() {
  const { token } = useParams();
  const [script, setScript] = useState(null);
  const [scenes, setScenes] = useState([]);
  const [gate, setGate] = useState(null);             // { kind, message } — password / expired / revoked / not found
  const [loading, setLoading] = useState(true);
  const [copiedKey, setCopiedKey] = useState(null);
  const [dlOpen, setDlOpen] = useState(false);
  const [zipLoading, setZipLoading] = useState(false);
  const [view, setView] = useState('table');
  const [presentMode, setPresentMode] = useState(false);
  const [presentIndex, setPresentIndex] = useState(0);
  const [playingSceneId, setPlayingSceneId] = useState(null);
  const [downloadingVO, setDownloadingVO] = useState(false);
  const [lightbox, setLightbox] = useState(null);     // { items, index } — scene frames or shot frames
  const [fullVOUrl, setFullVOUrl] = useState(null);
  const [fullVOPlaying, setFullVOPlaying] = useState(false);
  const [fullVOProgress, setFullVOProgress] = useState(0);
  const [fullVODuration, setFullVODuration] = useState(0);
  const [decision, setDecision] = useState(null);     // 'approve' | 'changes'
  const [suggestFor, setSuggestFor] = useState(null); // { scene, index, cell }
  const [toast, setToast] = useState(null);
  const fullVORef = useRef(null);
  const audioRef = useRef(null);
  const prevScenesRef = useRef(null);
  const printedRef = useRef(false);

  // ── Voice picker state ─────────────────────────────────────────────────────
  const [voiceId, setVoiceId] = useState(null);
  const [voiceSpeed, setVoiceSpeed] = useState(1.0);
  const [voiceStability, setVoiceStability] = useState(0.5);
  const [showVoicePicker, setShowVoicePicker] = useState(false);
  const [accountVoices, setAccountVoices] = useState([]);
  const [loadingVoices, setLoadingVoices] = useState(false);
  const [voiceSearch, setVoiceSearch] = useState('');
  const [genderFilter, setGenderFilter] = useState('');
  const [previewingVoice, setPreviewingVoice] = useState(null);
  const previewAudioRef = useRef(null);

  // ── Comments state ────────────────────────────────────────────────────────
  const [comments, setComments] = useState([]);
  const [showComments, setShowComments] = useState(false);
  const [pendingComment, setPendingComment] = useState(null);
  const [commenterName, setCommenterName] = useState(() => { try { return localStorage.getItem('cp_commenter_name') || ''; } catch { return ''; } });
  const [showNameModal, setShowNameModal] = useState(false);
  const [selectionBtn, setSelectionBtn] = useState(null);

  const role = script?.share?.role || script?.share_mode || 'view';
  const allowed = script?.share?.views || ['table', 'storyboard', 'shoot', 'play'];
  const readOnly = role !== 'edit';
  const canComment = ['comment', 'suggest', 'edit'].includes(role);
  const canSuggest = ['suggest', 'edit'].includes(role);
  const canPlay = allowed.includes('play');
  const shoot = script?.shoot || null;
  const tabs = useMemo(() => tabsFor(allowed, !!shoot?.shots?.length), [allowed, shoot]);
  // inside Storyboard: Scenes (if the link shows the storyboard) · Shots → Frames / Shot list (if it shows Shoot Mode)
  const boardModes = useMemo(() => [
    ...(allowed.includes('storyboard') ? ['scenes'] : []),
    ...(allowed.includes('shoot') && shoot?.shots?.length ? ['shots'] : []),
  ], [allowed, shoot]);
  const [boardPick, setBoardPick] = useState(null);
  const [shotsSub, setShotsSub] = useState('board');
  const boardMode = boardModes.includes(boardPick) ? boardPick : (boardModes[0] || 'scenes');
  // a scene without pictures of its own shows its drawn shots — Script view, Storyboard, Play, PDF (the server sends scene_frames)
  const boardScenes = useMemo(() => withShotFrames(scenes, script?.scene_frames), [scenes, script?.scene_frames]);
  const frameRatio = useFrameRatio(scenes);

  const flash = (msg) => { setToast(msg); setTimeout(() => setToast((t) => (t === msg ? null : t)), 3200); };
  const api = useCallback((path, opts) => shareFetch(token, path, opts), [token]);

  // one save at a time, never over someone else's changes, and a failed save says so (30 Dec 2026)
  const saver = useScriptSaver({
    key: `share:${token}`, delay: 1200,
    send: async (payload, meta) => {
      const change_summary = prevScenesRef.current ? buildChangeSummary(prevScenesRef.current, payload.scenes) : 'Edit saved';
      const res = await api(`/api/scripts/share/${token}`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...payload, ...meta, editor_name: commenterName.trim() || 'Anonymous', change_summary }),
      });
      if (res.ok) { prevScenesRef.current = [...payload.scenes]; if (canComment) loadComments().catch(() => {}); }
      return res;
    },
  });

  const loadComments = useCallback(async () => {
    const res = await api(`/api/scripts/share/${token}/comments`);
    if (res.ok) setComments(await res.json());
  }, [api, token]);

  // ── Load (and reload after a decision) ──
  const load = useCallback(async ({ quiet = false } = {}) => {
    if (!quiet) setLoading(true);
    try {
      const res = await api(`/api/scripts/share/${token}`);
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        if (body.code === 'password_required') saveShareKey(token, '');
        setGate({ kind: GATE_CODES[body.code] || (res.status === 404 ? 'not_found' : 'error'), message: body.error });
        setLoading(false);
        return null;
      }
      const data = await res.json();
      setGate(null);
      setScript(data);
      if (!quiet) {
        saver.reset(data.scenes_rev);
        setScenes(Array.isArray(data.scenes) ? data.scenes : []);
        prevScenesRef.current = Array.isArray(data.scenes) ? [...data.scenes] : [];
        if (data.voice_settings) {
          if (data.voice_settings.voice_id) setVoiceId(data.voice_settings.voice_id);
          if (data.voice_settings.speed) setVoiceSpeed(data.voice_settings.speed);
          if (data.voice_settings.stability) setVoiceStability(data.voice_settings.stability);
        }
        const r = data.share?.role || data.share_mode;
        const okTabs = tabsFor(data.share?.views || ['table', 'storyboard', 'shoot', 'play'], !!data.shoot?.shots?.length).map((t) => t.key);
        let savedView = null;
        try { savedView = localStorage.getItem(`script_view_${data.id}`); } catch { /* private window */ }
        if (savedView === 'shoot' || savedView === 'shots') { setBoardPick('shots'); if (savedView === 'shots') setShotsSub('list'); savedView = 'storyboard'; }   // the old tabs
        setView(okTabs.includes(savedView) ? savedView : (okTabs[0] || 'none'));
        if (['comment', 'suggest', 'edit'].includes(r)) {
          const cr = await api(`/api/scripts/share/${token}/comments`);
          if (cr.ok) setComments(await cr.json());
          let known = '';
          try { known = localStorage.getItem('cp_commenter_name') || ''; } catch { /* nothing */ }
          if (!known) setShowNameModal(true);
        }
      }
      setLoading(false);
      return data;
    } catch {
      setGate({ kind: 'error' });
      setLoading(false);
      return null;
    }
  }, [api, token]);

  useEffect(() => { load(); }, [load]);

  // "Seen by": once per visit, and again when they tell us their name
  useEffect(() => {
    if (!script?.id) return;
    logOpen(token, commenterName, visitId(token));
  }, [script?.id, commenterName, token]);

  const handleUnlock = async (pw) => {
    const r = await unlockShare(token, pw);
    if (r.key) saveShareKey(token, r.key);
    await load();
  };

  function stripHtml(html) {
    return (html || '').replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
  }

  function buildChangeSummary(prevScenes, nextScenes) {
    const fieldLabels = { what_we_see: 'Picture', what_we_hear: 'VO', location: 'Location' };
    const changes = [];
    nextScenes.forEach((next, i) => {
      const prev = prevScenes.find(p => p.id === next.id) || prevScenes[i] || {};
      Object.keys(fieldLabels).forEach(field => {
        if (stripHtml(next[field]) !== stripHtml(prev[field])) changes.push(`Scene ${i + 1} · ${fieldLabels[field]}`);
      });
    });
    if (nextScenes.length > prevScenes.length) changes.push(`${nextScenes.length - prevScenes.length} scene(s) added`);
    if (nextScenes.length < prevScenes.length) changes.push(`${prevScenes.length - nextScenes.length} scene(s) removed`);
    return changes.length > 0 ? changes.slice(0, 4).join(' · ') + (changes.length > 4 ? ` · +${changes.length - 4} more` : '') : 'Minor edit';
  }

  // Auto-save for edit links
  const debounceSave = useCallback((updatedScenes) => {
    if (readOnly) return;
    saver.queue({ scenes: updatedScenes });
  }, [readOnly, saver.queue]);

  function handleCellChange(sceneId, field, value) {
    if (readOnly) return;
    const updated = scenes.map(s => s.id === sceneId ? { ...s, [field]: value } : s);
    setScenes(updated);
    debounceSave(updated);
  }

  // ── Voice functions ──
  async function loadVoices() {
    if (accountVoices.length > 0) return;
    setLoadingVoices(true);
    try {
      const res = await api(`/api/scripts/share/${token}/voices`);
      const data = await res.json();
      if (data.voices) setAccountVoices(data.voices);
    } catch (e) { console.error('Failed to load voices:', e); }
    setLoadingVoices(false);
  }

  async function saveVoiceSettings(vid, spd, stab) {
    try {
      await api(`/api/scripts/share/${token}`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ voice_settings: { voice_id: vid, speed: spd, stability: stab } }),
      });
    } catch (e) { console.error('Failed to save voice settings:', e); }
  }

  async function ttsScene(sceneId, vid) {
    const res = await api(`/api/scripts/share/${token}/tts`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scene_id: sceneId, voice_id: vid || undefined, speed: voiceSpeed, stability: voiceStability }),
    });
    const data = await res.json();
    if (res.status === 429) flash(data.error);   // this link's voice limit (31 Dec 2026)
    return data;
  }

  async function handlePreviewVoice(vid) {
    if (previewAudioRef.current) { previewAudioRef.current.pause(); previewAudioRef.current = null; }
    if (previewingVoice === vid) { setPreviewingVoice(null); return; }
    setPreviewingVoice(vid);
    try {
      const data = await ttsScene(scenes[0]?.id, vid);
      if (data.audio_base64) {
        const audio = new Audio(`data:${data.mime_type};base64,${data.audio_base64}`);
        previewAudioRef.current = audio;
        audio.onended = () => { setPreviewingVoice(null); previewAudioRef.current = null; };
        audio.play();
      } else { setPreviewingVoice(null); }
    } catch { setPreviewingVoice(null); }
  }

  async function handlePlayScene(sceneId) {
    if (audioRef.current) { audioRef.current.pause(); audioRef.current = null; }
    if (playingSceneId === sceneId) { setPlayingSceneId(null); return; }
    setPlayingSceneId(sceneId);
    try {
      const data = await ttsScene(sceneId, voiceId);
      if (!data.audio_base64) { setPlayingSceneId(null); return; }
      const audio = new Audio(`data:${data.mime_type};base64,${data.audio_base64}`);
      audioRef.current = audio;
      audio.onended = () => { setPlayingSceneId(null); audioRef.current = null; };
      audio.onerror = () => { setPlayingSceneId(null); audioRef.current = null; };
      audio.play();
    } catch { setPlayingSceneId(null); }
  }

  async function handlePlayFullVO() {
    if (fullVORef.current && fullVOUrl) {
      if (fullVOPlaying) { fullVORef.current.pause(); setFullVOPlaying(false); }
      else { fullVORef.current.play(); setFullVOPlaying(true); }
      return;
    }
    if (downloadingVO) return;
    setDownloadingVO(true);
    try {
      const res = await api(`/api/scripts/share/${token}/tts-full`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ voice_id: voiceId || undefined, speed: voiceSpeed, stability: voiceStability }),
      });
      if (!res.ok) { if (res.status === 429) flash((await res.json().catch(() => ({}))).error || 'Please try again later'); setDownloadingVO(false); return; }
      const url = URL.createObjectURL(await res.blob());
      setFullVOUrl(url);
      const audio = new Audio(url);
      fullVORef.current = audio;
      audio.onloadedmetadata = () => setFullVODuration(audio.duration);
      audio.ontimeupdate = () => setFullVOProgress(audio.currentTime);
      audio.onended = () => { setFullVOPlaying(false); setFullVOProgress(0); };
      audio.play();
      setFullVOPlaying(true);
    } catch { /* no audio */ }
    setDownloadingVO(false);
  }

  function handleStopFullVO() {
    if (fullVORef.current) { fullVORef.current.pause(); fullVORef.current.currentTime = 0; fullVORef.current = null; }
    setFullVOPlaying(false); setFullVOProgress(0); setFullVOUrl(null);
  }

  function handleSeekFullVO(e) {
    if (fullVORef.current && fullVODuration > 0) {
      const rect = e.currentTarget.getBoundingClientRect();
      fullVORef.current.currentTime = ((e.clientX - rect.left) / rect.width) * fullVODuration;
    }
  }

  function handleSetView(v) {
    setView(v);
    if (script) { try { localStorage.setItem(`script_view_${script.id}`, v); } catch { /* private window */ } }
  }

  // Text selection → floating comment button
  function handleTextMouseUp(sceneId, cell) {
    if (!canComment) return;
    const sel = window.getSelection();
    if (!sel || sel.toString().trim() === '') { setSelectionBtn(null); return; }
    const rect = sel.getRangeAt(0).getBoundingClientRect();
    setSelectionBtn({ scene_id: sceneId, cell, selected_text: sel.toString().trim(), rect });
  }

  function openCommentPanel(info) {
    setPendingComment(info);
    setShowComments(true);
    if (!commenterName.trim()) setShowNameModal(true);
  }

  async function postComment(body) {
    await api(`/api/scripts/share/${token}/comments`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
  }

  async function handleSubmitComment(data) {
    if (!data.text?.trim()) return;
    if (!commenterName.trim()) { setShowNameModal(true); return; }
    try {
      await postComment({ ...data, author_name: commenterName.trim() });
      setPendingComment(null);
      await loadComments();
    } catch (e) { console.error(e); }
  }

  // the studio people on this script — guests can @mention them (2 Dec 2026)
  const [staff, setStaff] = useState([]);
  useEffect(() => {
    if (!canComment || !script?.id) return undefined;
    let alive = true;
    api(`/api/scripts/share/${token}/people`).then(r => (r.ok ? r.json() : [])).then(list => { if (alive && Array.isArray(list)) setStaff(list); }).catch(() => {});
    return () => { alive = false; };
  }, [canComment, script?.id, api, token]);

  // notes pinned on frames (Storyboard, Play, Shoot board) — only on links that allow comments (2 Dec 2026)
  const [focusPin, setFocusPin] = useState(null);
  const framePins = useMemo(() => (canComment ? {
    comments, focusId: focusPin, canComment: true, people: staff,
    onCreate: async ({ text, mentions, anchor }) => {
      if (!commenterName.trim()) { setShowNameModal(true); throw new Error('Add your name first, then pin the note'); }
      const res = await api(`/api/scripts/share/${token}/comments`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, mentions, anchor, scene_id: anchor?.scene_id, author_name: commenterName.trim() }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Could not save the note');
      await loadComments();
    },
    onOpenThread: (c) => { setFocusPin(c.id); setShowComments(true); },
  } : null), [canComment, comments, focusPin, staff, commenterName, api, token, loadComments]);

  async function handleReplyComment(parentId, text) {
    if (!text.trim() || !commenterName.trim()) return;
    const parent = comments.find(c => c.id === parentId);
    try {
      await postComment({ scene_id: parent?.scene_id, text, author_name: commenterName.trim(), parent_comment_id: parentId });
      await loadComments();
    } catch (e) { console.error(e); }
  }

  async function handleResolveComment(commentId, status) {
    try {
      await api(`/api/scripts/share/${token}/comments/${commentId}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status, resolved_by_name: commenterName.trim() || 'Anonymous' }),
      });
      await loadComments();
    } catch (e) { console.error(e); }
  }

  const saveName = (name) => {
    try { localStorage.setItem('cp_commenter_name', name); } catch { /* private window */ }
    setCommenterName(name);
    setShowNameModal(false);
  };

  // ── Approve / Request changes / Suggest ──
  async function submitDecision({ name, note }) {
    const out = await sendDecision(token, { decision, name, note });
    if (name && name !== commenterName) saveName(name);
    setDecision(null);
    await load({ quiet: true });
    if (canComment) await loadComments();
    flash(out.status === 'approved' ? 'Approved — the team has been told' : 'Sent — the team has your notes');
  }
  async function submitSuggestion({ cell, text, note, name }) {
    await sendSuggestion(token, { scene_id: suggestFor.scene.id, cell, text, note, name });
    if (name && name !== commenterName) saveName(name);
    setSuggestFor(null);
    await loadComments();
    flash('Suggestion sent');
  }

  function getSceneCommentCount(sceneId) {
    return comments.filter(c => c.scene_id === sceneId && !c.parent_comment_id && c.status !== 'resolved').length;
  }

  // ── The PDF pack: only what this link shows ──
  const printPack = useCallback(() => {
    if (!script) return;
    setDlOpen(false);
    printScriptPack({
      script, scenes: boardScenes, shoot,
      sections: { table: allowed.includes('table'), storyboard: allowed.includes('storyboard') || allowed.includes('play'), shoot: allowed.includes('shoot') },
      version: script.version, approval: script.approval, frameRatio,
    });
  }, [script, boardScenes, shoot, allowed, frameRatio]);

  // ?print=1 (the editor's old "Export PDF") → the branded pack
  useEffect(() => {
    if (!script || printedRef.current) return;
    if (new URLSearchParams(window.location.search).get('print') === '1') {
      printedRef.current = true;
      setTimeout(printPack, 500);
    }
  }, [script, printPack]);

  if (loading) return (
    <div className="flex min-h-screen items-center justify-center bg-gray-50">
      <Loader2 size={28} className="animate-spin text-gray-400" />
    </div>
  );
  if (gate) return <GateScreen kind={gate.kind} message={gate.message} onUnlock={handleUnlock} />;
  if (!script) return <GateScreen kind="not_found" />;

  // Every frame of the script — the full-screen viewer steps through all of them (← →)
  const imageItems = sceneImageItems(boardScenes);
  const openSceneImage = (img) => setLightbox({ items: imageItems, index: Math.max(0, imageItems.findIndex(x => (img?.id && x.id === img.id) || x.url === img?.url)) });
  const shotItems = shotFrameItems(shoot);
  const openShot = (shotId) => setLightbox({ items: shotItems, index: Math.max(0, shotItems.findIndex((x) => x.id === shotId)) });
  const startPlay = (i = 0) => { if (!canPlay) return; setPresentIndex(i); setPresentMode(true); };

  const voButton = (scene, dark) => (
    <button onClick={(e) => { e.stopPropagation(); handlePlayScene(scene.id); }}
      className={clsx('flex items-center gap-1.5 rounded-full font-semibold transition-colors',
        dark ? 'px-3.5 py-1.5 text-xs' : 'px-2 py-0.5 text-[11px]',
        playingSceneId === scene.id ? 'bg-indigo-500 text-white' : dark ? 'bg-white/10 text-indigo-100 hover:bg-white/20' : 'text-indigo-500 hover:bg-indigo-100')}>
      {playingSceneId === scene.id ? <><Loader2 size={dark ? 12 : 10} className="animate-spin" /> Playing…</> : <><Play size={dark ? 12 : 10} className="fill-current" /> {dark ? 'Play VO' : 'VO'}</>}
    </button>
  );

  const sceneActions = (scene, idx, { compact = false } = {}) => {
    const n = getSceneCommentCount(scene.id);
    return (
      <div className="flex items-center gap-1">
        {canSuggest && readOnly && (
          <button onClick={() => setSuggestFor({ scene, index: idx, cell: 'what_we_see' })} title="Suggest a change to this scene"
            className={clsx('flex items-center gap-1 rounded-full px-2 py-1 text-[11px] font-semibold text-indigo-600 ring-1 ring-indigo-100 transition-colors hover:bg-indigo-50')}>
            <PenLine size={11} />{compact ? '' : ' Suggest'}
          </button>
        )}
        {canComment && (
          <button onClick={() => openCommentPanel({ scene_id: scene.id, cell: null, selected_text: null })} title="Comment on this scene"
            className={clsx('flex items-center gap-1 rounded-full px-2 py-1 text-[11px] font-semibold ring-1 transition-colors',
              n > 0 ? 'bg-amber-50 text-amber-700 ring-amber-200' : 'text-amber-500 ring-amber-100 hover:bg-amber-50')}>
            <MessageSquare size={11} />{n > 0 ? n : ''}
          </button>
        )}
      </div>
    );
  };

  // ── Image prompts (copy all / download / copy one) ──
  const imagePromptBlocks = scenes.map((s, i) => {
    const prompts = [...new Set((s.images || []).map(im => (im.prompt || '').trim()).filter(Boolean))];
    const text = prompts.length ? prompts.join('\n\n') : (s.what_we_see || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    if (!text) return null;
    return { label: `Scene ${i + 1}${s.location ? ' · ' + s.location : ''}`, text };
  }).filter(Boolean);
  const allPromptsText = `${script.title || 'Script'} — Image prompts\n\n${imagePromptBlocks.map(b => `${b.label}\n${b.text}`).join('\n\n')}`;

  const copyToClipboard = (text, key) => {
    if (!text) return;
    const ok = () => { setCopiedKey(key); setTimeout(() => setCopiedKey(k => (k === key ? null : k)), 1800); };
    try {
      navigator.clipboard.writeText(text).then(ok).catch(() => {
        const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select();
        try { document.execCommand('copy'); ok(); } catch { /* nothing */ }
        document.body.removeChild(ta);
      });
    } catch { /* no clipboard */ }
  };
  const safeTitle = (script.title || 'script').replace(/[^a-z0-9]+/gi, '_').replace(/^_+|_+$/g, '') || 'script';
  const imgCount = scenes.reduce((n, s) => n + ((s.images || []).length), 0);

  const saveBlob = (blob, filename) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const downloadImagesZip = async () => {
    setDlOpen(false);
    setZipLoading(true);
    try {
      const res = await api(`/api/scripts/share/${token}/download.zip`);
      if (!res.ok) throw new Error('zip failed');
      saveBlob(await res.blob(), `${safeTitle}_storyboard.zip`);
    } catch {
      flash('Couldn’t prepare the images zip — try again');
    }
    setZipLoading(false);
  };

  const csv = (rows) => '﻿' + rows.map(r => r.map((v) => `"${String(v ?? '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().replace(/"/g, '""')}"`).join(',')).join('\r\n');
  const downloadSceneList = () => {
    setDlOpen(false);
    const rows = [['#', 'Location', 'What we see', 'VO (what we hear)', 'Image prompt']];
    scenes.forEach((s, i) => rows.push([i + 1, s.location, s.what_we_see, s.what_we_hear, (s.images || []).map(im => im.prompt).filter(Boolean)[0] || '']));
    saveBlob(new Blob([csv(rows)], { type: 'text/csv;charset=utf-8' }), `${safeTitle}_scenes.csv`);
  };
  const downloadShotList = () => {
    setDlOpen(false);
    const rows = [['Shot', 'Set-up', 'Size', 'Angle', 'Move', 'Lens', 'Action', 'Audio', 'Super', 'Seconds', 'Cast', 'Props', 'Wardrobe', 'Notes']];
    [...(shoot?.shots || [])].sort((a, b) => (a.order ?? 0) - (b.order ?? 0)).forEach((s) => rows.push([
      s.code, s.setup, s.size, s.angle, s.move, s.lens, s.action, s.audio, s.super, s.duration, (s.cast || []).join(', '), (s.props || []).join(', '), s.wardrobe, s.notes,
    ]));
    saveBlob(new Blob([csv(rows)], { type: 'text/csv;charset=utf-8' }), `${safeTitle}_shot_list.csv`);
  };

  const openComments = comments.filter(c => c.status !== 'resolved').length;
  const meta = [script.project_name, script.version?.number ? `v${script.version.number}` : null, script.updated_at ? `Updated ${fmtDate(script.updated_at)}` : null].filter(Boolean);
  const showDecide = canComment && shown('script-approvals');   // Approve / Request changes: archived 31 Dec 2026
  const RoleIcon = roleMeta(role).icon;

  return (
    <>
      {/* Play — the frame dominates, readable notes beside it, filmstrip + animatic (ScriptViews.jsx) */}
      {presentMode && scenes.length > 0 && (
        <ScenePresenter
          scenes={boardScenes}
          index={Math.min(presentIndex, scenes.length - 1)}
          onIndex={setPresentIndex}
          onClose={() => setPresentMode(false)}
          title={script.title}
          subtitle={[script.brand_name, script.project_name].filter(Boolean).join(' · ')}
          renderHearActions={(sc) => voButton(sc, true)}
          pins={framePins}
        />
      )}

      <div className="min-h-screen bg-gray-50 scripts-share-page">
        {lightbox && lightbox.items.length > 0 && (
          <ImageLightbox items={lightbox.items} index={Math.min(lightbox.index, lightbox.items.length - 1)}
            onIndex={(v) => setLightbox((cur) => (cur ? { ...cur, index: typeof v === 'function' ? v(cur.index) : v } : cur))}
            onClose={() => setLightbox(null)} />
        )}

        {/* ── Header ── */}
        <header className="sticky top-0 z-30 border-b border-gray-200/70 bg-white/90 backdrop-blur-md scripts-no-print">
          <div className="mx-auto max-w-7xl px-4 pt-3 sm:px-6 sm:pt-4">
            <div className="flex flex-wrap items-start gap-x-4 gap-y-3">
              <div className="flex min-w-0 flex-1 items-start gap-3">
                <span className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gray-900 font-particle-title text-xl font-extrabold text-white shadow-sm">
                  {(script.brand_name || script.title || 'S').trim()[0]?.toUpperCase()}
                </span>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    {script.brand_name && <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-gray-400">{script.brand_name}</span>}
                    <StatusPill status={script.status} />
                    {role !== 'view' && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-gray-100 px-2.5 py-0.5 text-xs font-medium text-gray-600"><RoleIcon size={11} /> {roleMeta(role).label}</span>
                    )}
                  </div>
                  <h1 className="mt-0.5 truncate font-particle-title text-[26px] font-bold leading-tight tracking-[0.01em] text-gray-900 sm:text-[30px]">{script.title}</h1>
                  {meta.length > 0 && <p className="truncate text-xs text-gray-500">{meta.join(' · ')}</p>}
                </div>
              </div>

              <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:justify-end [&_button]:whitespace-nowrap">
                {!readOnly && (
                  <>
                    <span className="min-w-[44px] text-xs text-gray-400">{saver.status === 'saving' ? 'Saving…' : saver.problem ? <b className="text-red-600">Not saved</b> : saver.status === 'saved' && saver.savedAt ? '✓ Saved' : ''}</span>
                    <button onClick={() => { setShowVoicePicker(true); loadVoices(); }} title="Voice settings"
                      className="flex items-center gap-1 rounded-xl border border-gray-200 bg-white px-2.5 py-2 text-xs font-medium text-gray-600 transition-colors hover:bg-gray-50">
                      <Volume2 size={13} /> {accountVoices.find(v => v.voice_id === voiceId)?.name || 'Voice'}
                    </button>
                  </>
                )}
                <button onClick={() => setShowNameModal(true)} title={commenterName ? 'Change your name' : 'Tell the team who you are'}
                  className={clsx('flex items-center gap-1.5 rounded-xl border px-2.5 py-2 text-xs transition-colors',
                    commenterName ? 'border-gray-200 bg-white text-gray-600 hover:bg-gray-50' : 'border-amber-200 bg-amber-50 font-medium text-amber-700')}>
                  {commenterName ? (
                    <span className="flex h-5 w-5 items-center justify-center rounded-full text-[9px] font-bold text-white" style={{ background: `hsl(${(commenterName.charCodeAt(0) * 37) % 360}, 50%, 55%)` }}>{commenterName[0].toUpperCase()}</span>
                  ) : <UserRound size={13} />}
                  <span className="max-w-[110px] truncate">{commenterName || 'Your name'}</span>
                </button>

                {canComment && (
                  <button onClick={() => { setShowComments(true); setPendingComment(null); }}
                    className={clsx('flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium transition-colors',
                      showComments ? 'border-amber-500 bg-amber-500 text-white' : 'border-gray-200 bg-white text-gray-700 hover:bg-gray-50')}>
                    <MessageSquare size={13} /> <span className="hidden sm:inline">Comments</span>
                    {openComments > 0 && <span className="rounded-full bg-amber-500 px-1.5 text-[10px] font-bold text-white">{openComments}</span>}
                  </button>
                )}

                {fullVOUrl ? (
                  <div className="flex items-center gap-1.5 rounded-xl bg-indigo-50 px-2.5 py-1.5 ring-1 ring-inset ring-indigo-100">
                    <button onClick={handlePlayFullVO} className="text-indigo-600 hover:text-indigo-800" aria-label={fullVOPlaying ? 'Pause' : 'Play'}>{fullVOPlaying ? <Pause size={14} /> : <Play size={14} />}</button>
                    <div className="relative h-1.5 w-20 cursor-pointer rounded-full bg-indigo-200" onClick={handleSeekFullVO}>
                      <div className="h-full rounded-full bg-indigo-600" style={{ width: `${fullVODuration > 0 ? (fullVOProgress / fullVODuration) * 100 : 0}%` }} />
                    </div>
                    <span className="font-mono text-[10px] text-indigo-600">{Math.floor(fullVOProgress)}s/{Math.floor(fullVODuration)}s</span>
                    <button onClick={handleStopFullVO} className="text-indigo-400 hover:text-red-500" aria-label="Stop"><X size={12} /></button>
                  </div>
                ) : (
                  <button onClick={handlePlayFullVO} disabled={downloadingVO} title="Listen to the whole VO"
                    className="flex items-center gap-1.5 rounded-xl border border-gray-200 bg-white px-3 py-2 text-xs font-medium text-gray-700 transition-colors hover:bg-gray-50 disabled:opacity-50">
                    {downloadingVO ? <Loader2 size={13} className="animate-spin" /> : <Headphones size={13} />}
                    <span className="hidden sm:inline">{downloadingVO ? 'Generating…' : 'Listen'}</span>
                  </button>
                )}

                {scenes.length > 0 && (
                  <div className="relative">
                    <button onClick={() => setDlOpen(v => !v)} disabled={zipLoading}
                      className="flex items-center gap-1.5 rounded-xl border border-gray-200 bg-white px-3 py-2 text-xs font-medium text-gray-700 transition-colors hover:bg-gray-50 disabled:opacity-60">
                      {zipLoading ? <Loader2 size={13} className="animate-spin" /> : <Download size={13} />}
                      <span className="hidden sm:inline">{zipLoading ? 'Preparing…' : 'Download'}</span>
                      {!zipLoading && <ChevronDown size={12} className="text-gray-400" />}
                    </button>
                    {dlOpen && (
                      <>
                        <div className="fixed inset-0 z-40" onClick={() => setDlOpen(false)} />
                        <div className="absolute right-0 z-50 mt-1.5 w-72 rounded-2xl border border-gray-200/70 bg-white p-1.5 shadow-xl animate-fade-in">
                          <DlItem icon={FileDown} tone="text-indigo-600" title="PDF pack" sub={`Cover, script, storyboard${shoot?.shots?.length && allowed.includes('shoot') ? ', shot board & list' : ''}`} onClick={printPack} />
                          {imgCount > 0 && <DlItem icon={ImageIcon} tone="text-violet-500" title="Storyboard images" sub={`${imgCount} visual${imgCount > 1 ? 's' : ''}, named by shot · .zip`} onClick={downloadImagesZip} />}
                          {allowed.includes('table') && <DlItem icon={Table2} tone="text-emerald-500" title="Scene list" sub="Scenes, VO & prompts · .csv" onClick={downloadSceneList} />}
                          {shoot?.shots?.length > 0 && allowed.includes('shoot') && <DlItem icon={ListChecks} tone="text-amber-500" title="Shot list" sub={`${shoot.shots.length} shots with camera, cast, props · .csv`} onClick={downloadShotList} />}
                          {imagePromptBlocks.length > 0 && <DlItem icon={FileText} tone="text-gray-500" title="Image prompts" sub="All prompts, per scene · .txt"
                            onClick={() => { saveBlob(new Blob([allPromptsText], { type: 'text/plain;charset=utf-8' }), `${safeTitle}_image_prompts.txt`); setDlOpen(false); }} />}
                          {imagePromptBlocks.length > 0 && <DlItem icon={copiedKey === 'all' ? Check : Copy} tone="text-gray-500" title={copiedKey === 'all' ? 'Copied' : 'Copy all prompts'} sub={`${imagePromptBlocks.length} scenes`} onClick={() => copyToClipboard(allPromptsText, 'all')} />}
                        </div>
                      </>
                    )}
                  </div>
                )}

                {canPlay && (
                  <button onClick={() => startPlay(0)} disabled={!scenes.length} title="Play the storyboard full screen"
                    className="flex items-center gap-1.5 rounded-xl bg-gray-900 px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-black disabled:opacity-40">
                    <Play size={13} className="fill-current" /> Play
                  </button>
                )}
              </div>
            </div>

            {/* tabs */}
            {tabs.length > 0 && (
              <nav className="-mb-px mt-3 flex gap-1 overflow-x-auto [scrollbar-width:none]" aria-label="Views">
                {tabs.map(({ key, label, icon: Icon }) => (
                  <button key={key} onClick={() => handleSetView(key)} aria-current={view === key ? 'page' : undefined}
                    className={clsx('flex shrink-0 items-center gap-1.5 border-b-2 px-3 pb-2.5 pt-1.5 text-[13px] font-medium transition-colors',
                      view === key ? 'border-indigo-600 text-indigo-700' : 'border-transparent text-gray-500 hover:text-gray-800')}>
                    <Icon size={14} /> {label}
                  </button>
                ))}
              </nav>
            )}
            {!tabs.length && <div className="h-3" />}
          </div>
        </header>

        {/* ── Content ── */}
        <main className="mx-auto max-w-7xl space-y-4 px-4 py-5 sm:px-6">
          <SaveProblem problem={saver.problem} versions={false} floating onRetry={saver.retry} onUseMine={saver.useMine} onOpenNewest={async () => { if (await saver.keepMine()) await load(); }} />
          <div className="scripts-no-print">
            <ApprovalBar status={script.status} approval={script.approval} version={script.version} canDecide={showDecide}
              onApprove={() => setDecision('approve')} onRequestChanges={() => setDecision('changes')} />
          </div>

          {canComment && (
            <p className="flex items-center gap-2 text-xs text-gray-500 scripts-no-print">
              <MessageSquare size={13} className="shrink-0 text-amber-500" />
              <span>Select any text to comment on it{canSuggest && readOnly ? ', or use Suggest to propose new wording' : ''}.</span>
            </p>
          )}

          {/* ── SCRIPT TABLE ── */}
          {view === 'table' && (
            <div className="overflow-hidden rounded-2xl border border-gray-200/70 bg-white shadow-sm">
              {/* phone: one card per scene */}
              <ul className="divide-y divide-gray-100 md:hidden">
                {boardScenes.map((scene, idx) => {
                  const img = (scene.images || []).find((i) => i?.url);
                  return (
                    <li key={scene.id} className="space-y-2 px-4 py-4" style={scene.highlight_color ? { boxShadow: `inset 3px 0 0 ${scene.highlight_color}` } : undefined}>
                      <div className="flex items-center gap-2">
                        <span className="font-particle-title text-xl font-extrabold text-gray-900">{String(idx + 1).padStart(2, '0')}</span>
                        <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-gray-500">{scene.location}</span>
                        {sceneActions(scene, idx, { compact: true })}
                      </div>
                      {img && <button onClick={() => openSceneImage(img)} className="block w-full overflow-hidden rounded-xl ring-1 ring-black/5"><img src={img.url} alt="" loading="lazy" className="w-full object-cover" style={{ aspectRatio: frameRatio }} /></button>}
                      <div onMouseUp={() => handleTextMouseUp(scene.id, 'what_we_see')}>
                        {readOnly
                          ? <SceneText html={scene.what_we_see} field="see" className="text-[14px] leading-relaxed text-gray-800 select-text" empty={<span className="text-gray-300">—</span>} />
                          : <ClickToEdit html={scene.what_we_see} field="see" onChange={v => handleCellChange(scene.id, 'what_we_see', v)} className="w-full text-[14px] leading-relaxed text-gray-800" placeholder="What we see…" />}
                      </div>
                      {(scene.what_we_hear || !readOnly) && (
                        <div className="rounded-xl bg-indigo-50/60 px-3 py-2 ring-1 ring-inset ring-indigo-100/70" onMouseUp={() => handleTextMouseUp(scene.id, 'what_we_hear')}>
                          {readOnly
                            ? <SceneText html={scene.what_we_hear} field="hear" className="text-[13.5px] leading-relaxed text-indigo-900/80 select-text" />
                            : <ClickToEdit html={scene.what_we_hear} field="hear" onChange={v => handleCellChange(scene.id, 'what_we_hear', v)} className="w-full text-[13.5px] leading-relaxed text-indigo-900/80" placeholder="What we hear…" />}
                          {scene.what_we_hear?.trim() && <div className="mt-1">{voButton(scene, false)}</div>}
                        </div>
                      )}
                    </li>
                  );
                })}
                {scenes.length === 0 && <li className="py-12 text-center text-sm text-gray-400">No scenes</li>}
              </ul>

              {/* wide: the table */}
              <div className="hidden overflow-x-auto md:block">
                <table className="scripts-table w-full min-w-[760px]">
                  <thead className="bg-gray-50/80 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-gray-400">
                    <tr>
                      <th className="w-12 px-3 py-3 text-center">#</th>
                      <th className="w-40 px-3 py-3 text-left">Location</th>
                      <th className="px-3 py-3 text-left">What we see</th>
                      <th className="px-3 py-3 text-left">What we hear</th>
                      <th className="w-[19.5rem] px-3 py-3 text-left">Visuals</th>
                      {(canComment || canSuggest) && <th className="w-24 px-2 py-3" />}
                    </tr>
                  </thead>
                  <tbody>
                    {boardScenes.map((scene, idx) => {
                      const hlBg = scene.highlight_color ? `${scene.highlight_color}1A` : null;
                      return (
                        <tr key={scene.id} className={clsx('group border-t border-gray-100 align-top', !scene.highlight_color && 'hover:bg-gray-50/50')} style={hlBg ? { backgroundColor: hlBg } : {}}>
                          <td className="px-3 py-3 text-center">
                            <span className={clsx('rounded-md px-1.5 py-0.5 text-xs font-bold', scene.highlight_color ? 'text-white' : 'text-gray-400')}
                              style={scene.highlight_color ? { backgroundColor: scene.highlight_color } : {}}>{idx + 1}</span>
                          </td>
                          <td className="w-40 px-3 py-3" onMouseUp={() => handleTextMouseUp(scene.id, 'location')}>
                            {readOnly ? (
                              <span className="select-text font-mono text-xs text-gray-600">{scene.location || '—'}</span>
                            ) : (
                              <textarea value={scene.location || ''} onChange={e => handleCellChange(scene.id, 'location', e.target.value)}
                                className="min-h-[60px] w-full resize-none border-0 bg-transparent font-mono text-xs text-gray-600 outline-none" rows={2} />
                            )}
                          </td>
                          <td className="px-3 py-3" onMouseUp={() => handleTextMouseUp(scene.id, 'what_we_see')}>
                            {readOnly
                              ? <SceneText html={scene.what_we_see} field="see" className="select-text text-[14px] leading-relaxed text-gray-800" empty={<span className="text-gray-300">—</span>} />
                              : <ClickToEdit html={scene.what_we_see} field="see" onChange={v => handleCellChange(scene.id, 'what_we_see', v)} className="w-full text-[14px] leading-relaxed text-gray-800" placeholder="What we see…" />}
                          </td>
                          <td className="px-3 py-3" onMouseUp={() => handleTextMouseUp(scene.id, 'what_we_hear')}>
                            {readOnly
                              ? <SceneText html={scene.what_we_hear} field="hear" className="select-text text-[14px] leading-relaxed text-indigo-900/80" empty={<span className="text-gray-300">—</span>} />
                              : <ClickToEdit html={scene.what_we_hear} field="hear" onChange={v => handleCellChange(scene.id, 'what_we_hear', v)} className="w-full text-[14px] leading-relaxed text-indigo-900/80" placeholder="What we hear…" />}
                            {scene.what_we_hear?.trim() && <div className="mt-1">{voButton(scene, false)}</div>}
                          </td>
                          <td className="px-3 py-3">
                            <div className="flex flex-wrap gap-1.5">
                              {(scene.images || []).map(img => (
                                <div key={img.id || img.url} className="group/img relative">
                                  <img src={img.url} alt="" loading="lazy" onClick={(e) => { e.stopPropagation(); openSceneImage(img); }} title={img.from_shot ? `${img.name} — from the storyboard` : undefined}
                                    className="scripts-visuals h-20 w-36 cursor-zoom-in rounded-lg object-cover ring-1 ring-black/5 transition-all hover:ring-2 hover:ring-indigo-300" />
                                  {img.from_shot_code && (
                                    <span className="pointer-events-none absolute bottom-1 left-1 rounded bg-black/55 px-1 py-px text-[9.5px] font-semibold leading-tight text-white">{img.from_shot_code}</span>
                                  )}
                                  {img.prompt && (
                                    <button onClick={(e) => { e.stopPropagation(); copyToClipboard(img.prompt, img.id); }} title="Copy this image's prompt"
                                      className="scripts-no-print absolute right-0.5 top-0.5 rounded-md bg-black/55 p-1 text-white opacity-0 transition-opacity hover:bg-black/80 group-hover/img:opacity-100">
                                      {copiedKey === img.id ? <Check size={11} /> : <Copy size={11} />}
                                    </button>
                                  )}
                                </div>
                              ))}
                            </div>
                          </td>
                          {(canComment || canSuggest) && <td className="px-2 py-3">{sceneActions(scene, idx, { compact: true })}</td>}
                        </tr>
                      );
                    })}
                    {scenes.length === 0 && (
                      <tr><td colSpan={6} className="py-12 text-center text-sm text-gray-400">No scenes</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* ── VO ── */}
          {view === 'vo' && (
            <div className="overflow-hidden rounded-2xl border border-gray-200/70 bg-white shadow-sm">
              <ul className="divide-y divide-gray-100">
                {scenes.map((scene, idx) => (
                  <li key={scene.id} className="flex gap-4 px-4 py-4 sm:px-6" style={scene.highlight_color ? { boxShadow: `inset 3px 0 0 ${scene.highlight_color}` } : undefined}>
                    <span className="w-8 shrink-0 font-particle-title text-xl font-extrabold text-gray-300">{String(idx + 1).padStart(2, '0')}</span>
                    <div className="min-w-0 flex-1" onMouseUp={() => handleTextMouseUp(scene.id, 'what_we_hear')}>
                      <p className="mb-1 font-mono text-[11px] text-gray-400">{scene.location || '—'}</p>
                      {readOnly
                        ? <RichTextDisplay html={scene.what_we_hear} className="block select-text whitespace-pre-wrap text-base italic leading-relaxed text-indigo-800" />
                        : <EditableRichText html={scene.what_we_hear || ''} onChange={v => handleCellChange(scene.id, 'what_we_hear', v)} className="w-full text-base italic leading-relaxed text-indigo-800" placeholder="What we hear…" />}
                      {scene.what_we_hear?.trim() && <div className="mt-2">{voButton(scene, false)}</div>}
                    </div>
                    {(canComment || canSuggest) && <div className="shrink-0">{sceneActions(scene, idx, { compact: true })}</div>}
                  </li>
                ))}
                {scenes.length === 0 && <li className="py-12 text-center text-sm text-gray-400">No scenes</li>}
              </ul>
            </div>
          )}

          {/* ── STORYBOARD: Scenes | Shots ── */}
          {view === 'storyboard' && boardModes.length > 1 && (
            <div className="mb-4 flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-0.5 rounded-xl bg-gray-100 p-0.5" role="tablist" aria-label="Storyboard">
                {boardModes.map((k) => (
                  <button key={k} type="button" role="tab" aria-selected={boardMode === k} onClick={() => setBoardPick(k)}
                    className={clsx('flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors', boardMode === k ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-800')}>
                    {k === 'scenes' ? <><LayoutGrid size={13} /> Scenes</> : <><Clapperboard size={13} /> Shots <span className="tabular-nums text-gray-400">{shoot?.shots?.length}</span></>}
                  </button>
                ))}
              </div>
              <span className="hidden text-xs text-gray-400 sm:inline">{boardMode === 'scenes' ? 'One frame per scene.' : 'Every camera shot, and the shot list for the shoot day.'}</span>
            </div>
          )}
          {view === 'storyboard' && boardMode === 'shots' && shoot && (
            <div className="mb-3 flex items-center gap-0.5 self-start rounded-xl bg-gray-100 p-0.5 w-max" role="tablist" aria-label="Shots">
              {[['board', 'Frames', Clapperboard], ['list', 'Shot list', ListChecks]].map(([k, l, Icon]) => (
                <button key={k} type="button" role="tab" aria-selected={shotsSub === k} onClick={() => setShotsSub(k)}
                  className={clsx('flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-medium', shotsSub === k ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-800')}>
                  <Icon size={12} /> {l}
                </button>
              ))}
            </div>
          )}
          {view === 'storyboard' && boardMode === 'scenes' && (
            <StoryboardGrid
              scenes={boardScenes}
              pins={framePins}
              emptyText="No scenes"
              onPlay={canPlay ? () => startPlay(0) : undefined}
              onOpenScene={canPlay ? (i) => startPlay(i) : undefined}
              onOpenImage={(si, ii) => setLightbox({ items: imageItems, index: itemIndex(imageItems, si, ii) })}
              renderSee={readOnly ? undefined : (scene) => (
                <ClickToEdit html={scene.what_we_see} field="see" clamp={6} onChange={v => handleCellChange(scene.id, 'what_we_see', v)}
                  className="text-[14px] leading-[1.6] text-gray-700" placeholder="What we see…" />
              )}
              renderHear={readOnly ? undefined : (scene) => (
                <ClickToEdit html={scene.what_we_hear} field="hear" clamp={4} onChange={v => handleCellChange(scene.id, 'what_we_hear', v)}
                  className="text-[13.5px] leading-[1.55] text-gray-700" placeholder="What we hear…" />
              )}
              renderActions={(canComment || canSuggest) ? (scene, idx) => sceneActions(scene, idx, { compact: true }) : undefined}
              renderHearActions={(scene) => (scene.what_we_hear || '').trim() ? voButton(scene, false) : null}
            />
          )}

          {/* ── SHOTS (Shoot Mode) ── */}
          {view === 'storyboard' && boardMode === 'shots' && shoot && shotsSub === 'board' && <ShootBoard shoot={shoot} onOpenFrame={openShot} pins={framePins} />}
          {view === 'storyboard' && boardMode === 'shots' && shoot && shotsSub === 'list' && <ShotList shoot={shoot} />}

          {/* a link that only plays */}
          {view === 'none' && (
            <div className="rounded-2xl border border-gray-200/70 bg-white px-6 py-16 text-center shadow-sm">
              <Play size={30} className="mx-auto mb-3 text-gray-300" />
              <p className="text-sm text-gray-500">{canPlay ? 'Watch the storyboard as an animatic.' : 'Nothing to show on this link.'}</p>
              {canPlay && <button onClick={() => startPlay(0)} className="mt-4 inline-flex items-center gap-2 rounded-xl bg-gray-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-black"><Play size={14} className="fill-current" /> Play</button>}
            </div>
          )}
        </main>

        <footer className="mt-6 border-t border-gray-200/70 bg-white px-4 py-4 scripts-no-print sm:px-6">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 text-xs text-gray-400">
            <span>Shared from CP Panel{script.share?.expires_at ? ` · link works until ${fmtDate(script.share.expires_at)}` : ''}</span>
            {script.updated_at && <span>Last updated {fmtDate(script.updated_at)}</span>}
          </div>
        </footer>
      </div>

      {/* Floating "comment on this" for selected text */}
      {selectionBtn && canComment && (
        <div className="fixed z-50 -translate-x-1/2" style={{ top: selectionBtn.rect.top - 44, left: selectionBtn.rect.left + selectionBtn.rect.width / 2 }}>
          <button onMouseDown={e => { e.preventDefault(); openCommentPanel(selectionBtn); setSelectionBtn(null); }}
            className="flex items-center gap-1.5 rounded-full bg-gray-900 px-4 py-2 text-sm font-semibold text-white shadow-2xl transition-colors hover:bg-black">
            <MessageSquare size={13} /> Comment on this
          </button>
        </div>
      )}

      <CommentSidebar
        isOpen={showComments && canComment}
        comments={comments}
        scenes={scenes}
        pendingComment={pendingComment}
        commenterName={commenterName}
        onSubmitComment={handleSubmitComment}
        onResolve={handleResolveComment}
        onReply={handleReplyComment}
        onClose={() => { setShowComments(false); setPendingComment(null); }}
        onChangeName={() => setShowNameModal(true)}
        shareToken={token}
        onRefresh={loadComments}
        focusCommentId={focusPin}
        shots={shoot?.shots}
        people={staff}
      />

      <NameModal isOpen={showNameModal} initialName={commenterName} onSave={saveName} />

      {decision && (
        <DecisionModal mode={decision} title={script.title} version={script.version} initialName={commenterName}
          onClose={() => setDecision(null)} onSubmit={submitDecision} />
      )}
      {suggestFor && (
        <SuggestModal scene={suggestFor.scene} index={suggestFor.index} initialCell={suggestFor.cell} initialName={commenterName}
          onClose={() => setSuggestFor(null)} onSubmit={submitSuggestion} />
      )}

      {toast && (
        <div className="fixed bottom-5 left-1/2 z-[80] -translate-x-1/2 animate-fade-in rounded-full bg-gray-900 px-4 py-2.5 text-sm font-medium text-white shadow-2xl">
          <span className="flex items-center gap-2"><Check size={14} className="text-emerald-400" /> {toast}</span>
        </div>
      )}

      {/* ── Voice Picker (edit links) ── */}
      {showVoicePicker && (
        <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/50 animate-fade-in sm:items-center" onClick={() => setShowVoicePicker(false)}>
          <div className="flex max-h-[85vh] w-full max-w-sm flex-col rounded-t-2xl bg-white shadow-2xl sm:rounded-2xl" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between px-4 pb-2 pt-4">
              <h3 className="text-sm font-semibold text-gray-900">Voice settings</h3>
              <button onClick={() => setShowVoicePicker(false)} aria-label="Close"><X size={16} className="text-gray-400" /></button>
            </div>
            <div className="flex gap-2 px-4 pb-2">
              <input autoFocus value={voiceSearch} onChange={e => setVoiceSearch(e.target.value)}
                placeholder="Search voices…" className="flex-1 rounded-lg border border-gray-200 px-2.5 py-1.5 text-xs outline-none focus:border-indigo-300" />
              <select value={genderFilter} onChange={e => setGenderFilter(e.target.value)} className="rounded-lg border border-gray-200 px-2 py-1.5 text-xs outline-none">
                <option value="">All</option><option value="male">Male</option><option value="female">Female</option>
              </select>
            </div>
            <div className="flex-1 space-y-1.5 overflow-y-auto px-4 pb-2" style={{ maxHeight: '40vh' }}>
              {loadingVoices ? (
                <div className="flex items-center justify-center gap-2 py-8 text-sm text-gray-400"><Loader2 size={16} className="animate-spin" /> Loading voices…</div>
              ) : accountVoices
                .filter(v => (!voiceSearch || v.name.toLowerCase().includes(voiceSearch.toLowerCase())))
                .filter(v => (!genderFilter || v.gender === genderFilter))
                .map(v => (
                  <div key={v.voice_id} onClick={() => setVoiceId(v.voice_id)}
                    className={clsx('flex cursor-pointer items-center gap-3 rounded-xl border-2 p-2.5 transition-all', voiceId === v.voice_id ? 'border-indigo-400 bg-indigo-50' : 'border-gray-100 hover:border-gray-200')}>
                    <div className={clsx('flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold',
                      voiceId === v.voice_id ? 'bg-indigo-600 text-white' : v.gender === 'male' ? 'bg-blue-100 text-blue-700' : v.gender === 'female' ? 'bg-pink-100 text-pink-700' : 'bg-gray-100 text-gray-600')}>
                      {v.name?.[0]?.toUpperCase() || '?'}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className={clsx('truncate text-sm font-semibold', voiceId === v.voice_id ? 'text-indigo-800' : 'text-gray-800')}>{v.name}</p>
                      <p className="text-[10px] text-gray-400">{[v.gender, v.accent].filter(Boolean).join(' · ')}</p>
                    </div>
                    <button onClick={e => { e.stopPropagation(); handlePreviewVoice(v.voice_id); }} aria-label="Preview"
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-gray-100 transition-colors hover:bg-indigo-100">
                      {previewingVoice === v.voice_id ? <Loader2 size={12} className="animate-spin text-indigo-500" /> : <Play size={11} className="text-gray-500" />}
                    </button>
                  </div>
                ))}
            </div>
            <div className="space-y-3 border-t border-gray-100 px-4 py-3">
              <div>
                <div className="mb-1 flex justify-between text-[10px] text-gray-500"><span>Speed</span><span className="font-mono font-bold">{voiceSpeed.toFixed(1)}x</span></div>
                <input type="range" min={0.5} max={2.0} step={0.1} value={voiceSpeed} onChange={e => setVoiceSpeed(parseFloat(e.target.value))} className="h-1.5 w-full accent-indigo-600" />
              </div>
              <div>
                <div className="mb-1 flex justify-between text-[10px] text-gray-500"><span>Stability</span><span className="font-mono font-bold">{voiceStability.toFixed(1)}</span></div>
                <input type="range" min={0} max={1} step={0.1} value={voiceStability} onChange={e => setVoiceStability(parseFloat(e.target.value))} className="h-1.5 w-full accent-indigo-600" />
              </div>
            </div>
            <div className="px-4 pb-4 pt-1">
              <button onClick={() => { saveVoiceSettings(voiceId, voiceSpeed, voiceStability); setShowVoicePicker(false); }}
                className="w-full rounded-xl bg-indigo-600 py-3 text-sm font-semibold text-white transition-colors hover:bg-indigo-700">
                Save — {accountVoices.find(v => v.voice_id === voiceId)?.name || 'this voice'}
              </button>
            </div>
          </div>
        </div>
      )}

      <style>{`
        @media print {
          .scripts-no-print { display: none !important; }
          .scripts-table { width: 100%; border-collapse: collapse; }
          .scripts-table tr { page-break-inside: avoid; }
          .scripts-table td, .scripts-table th { border: 1px solid #ccc; padding: 8px; vertical-align: top; font-size: 11px; }
          .scripts-visuals { max-width: 90px; max-height: 70px; object-fit: cover; }
        }
      `}</style>
    </>
  );
}

function DlItem({ icon: Icon, tone, title, sub, onClick }) {
  return (
    <button onClick={onClick} className="flex w-full items-start gap-2.5 rounded-xl px-3 py-2 text-left transition-colors hover:bg-gray-50">
      <Icon size={15} className={clsx('mt-0.5 shrink-0', tone)} />
      <div><p className="text-sm font-semibold text-gray-800">{title}</p><p className="text-[11px] text-gray-400">{sub}</p></div>
    </button>
  );
}
