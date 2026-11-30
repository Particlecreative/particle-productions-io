import { useState, useEffect, useRef, useCallback } from 'react';
import { useParams } from 'react-router-dom';
import {
  Table2, Volume2, Layout, X,
  Printer, Loader2, MessageSquare, Send, Check, Play, Pause, Download, Copy,
  ChevronDown, Image as ImageIcon, FileText,
} from 'lucide-react';
import DOMPurify from 'dompurify';
import clsx from 'clsx';
import { CommentSidebar, NameModal } from '../components/scripts/CommentPanel';
import { StoryboardGrid, ScenePresenter, ImageLightbox, SceneText, sceneImageItems, itemIndex } from '../components/scripts/ScriptViews';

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

  // Set initial HTML
  useEffect(() => {
    if (ref.current) {
      ref.current.innerHTML = DOMPurify.sanitize(html || '', PURIFY_CONFIG);
    }
  }, []); // eslint-disable-line

  function handleInput() {
    const newHtml = ref.current?.innerHTML || '';
    lastHtml.current = newHtml;
    onChange(newHtml);
  }

  return (
    <div
      ref={ref}
      contentEditable
      suppressContentEditableWarning
      onInput={handleInput}
      className={`${className} outline-none min-h-[60px] whitespace-pre-wrap`}
      data-placeholder={placeholder}
    />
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

const API = import.meta.env.VITE_API_URL || '';

const STATUS_COLORS = {
  draft: 'bg-gray-100 text-gray-500',
  review: 'bg-amber-100 text-amber-700',
  approved: 'bg-green-100 text-green-700',
  archived: 'bg-gray-100 text-gray-400',
};

const VIEWS = [
  { key: 'table', label: 'Table', icon: Table2 },
  { key: 'vo', label: 'VO / Audio', icon: Volume2 },
  { key: 'storyboard', label: 'Storyboard', icon: Layout },
];

export default function ScriptSharePage() {
  const { token } = useParams();
  const [script, setScript] = useState(null);
  const [scenes, setScenes] = useState([]);
  const [copiedKey, setCopiedKey] = useState(null); // which prompt/button was just copied
  const [dlOpen, setDlOpen] = useState(false);       // download menu
  const [zipLoading, setZipLoading] = useState(false);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);
  const [view, setView] = useState('table');
  const [presentMode, setPresentMode] = useState(false);
  const [presentIndex, setPresentIndex] = useState(0);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [expandedAudio, setExpandedAudio] = useState({});
  const [playingSceneId, setPlayingSceneId] = useState(null);
  const [downloadingVO, setDownloadingVO] = useState(false);
  const [lightbox, setLightbox] = useState(null); // index into imageItems (every frame of the script), or null
  const [fullVOUrl, setFullVOUrl] = useState(null);
  const [fullVOPlaying, setFullVOPlaying] = useState(false);
  const [fullVOProgress, setFullVOProgress] = useState(0);
  const [fullVODuration, setFullVODuration] = useState(0);
  const fullVORef = useRef(null);
  const audioRef = useRef(null);
  const saveTimer = useRef(null);
  const prevScenesRef = useRef(null);
  const editorChangeTimer = useRef(null);

  // ── Voice picker state ─────────────────────────────────────────────────────
  const [voiceId, setVoiceId] = useState(null); // loaded from script.voice_settings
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
  const [commenterName, setCommenterName] = useState(() => localStorage.getItem('cp_commenter_name') || '');
  const [showNameModal, setShowNameModal] = useState(false);
  const [selectionBtn, setSelectionBtn] = useState(null);

  const readOnly = script?.share_mode !== 'edit';
  const canComment = ['comment', 'edit'].includes(script?.share_mode);

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch(`${API}/api/scripts/share/${token}`);
        if (!res.ok) { setError('Script not found or link has expired.'); setLoading(false); return; }
        const data = await res.json();
        setScript(data);
        setScenes(Array.isArray(data.scenes) ? data.scenes : []);
        prevScenesRef.current = Array.isArray(data.scenes) ? [...data.scenes] : [];
        // Load voice settings from script
        if (data.voice_settings) {
          if (data.voice_settings.voice_id) setVoiceId(data.voice_settings.voice_id);
          if (data.voice_settings.speed) setVoiceSpeed(data.voice_settings.speed);
          if (data.voice_settings.stability) setVoiceStability(data.voice_settings.stability);
        }
        const savedView = localStorage.getItem(`script_view_${data.id}`);
        if (savedView) setView(savedView);
        // Load comments if mode allows
        if (['comment', 'edit'].includes(data.share_mode)) {
          const cr = await fetch(`${API}/api/scripts/share/${token}/comments`);
          if (cr.ok) setComments(await cr.json());
        }
        // Show "who are you?" immediately on load in edit/comment mode
        if (['edit', 'comment'].includes(data.share_mode) && !localStorage.getItem('cp_commenter_name')) {
          setShowNameModal(true);
        }
      } catch {
        setError('Failed to load script.');
      }
      setLoading(false);
      // Auto-print if ?print=1 query param
      const params = new URLSearchParams(window.location.search);
      if (params.get('print') === '1') {
        setTimeout(() => window.print(), 600);
      }
    })();
  }, [token]);

  const loadComments = useCallback(async () => {
    const res = await fetch(`${API}/api/scripts/share/${token}/comments`);
    if (res.ok) setComments(await res.json());
  }, [token]);

  function stripHtml(html) {
    return (html || '').replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
  }

  function buildChangeSummary(prevScenes, nextScenes) {
    const fieldLabels = { action: 'Action', what_we_hear: 'VO', notes: 'Notes', scene: 'Scene #', title: 'Title' };
    const changes = [];
    nextScenes.forEach((next, i) => {
      const prev = prevScenes.find(p => p.id === next.id) || prevScenes[i] || {};
      const sceneLabel = `Scene ${i + 1}`;
      Object.keys(fieldLabels).forEach(field => {
        if (stripHtml(next[field]) !== stripHtml(prev[field])) {
          changes.push(`${sceneLabel} · ${fieldLabels[field]}`);
        }
      });
    });
    // Added/removed scenes
    if (nextScenes.length > prevScenes.length) changes.push(`${nextScenes.length - prevScenes.length} scene(s) added`);
    if (nextScenes.length < prevScenes.length) changes.push(`${prevScenes.length - nextScenes.length} scene(s) removed`);
    return changes.length > 0 ? changes.slice(0, 4).join(' · ') + (changes.length > 4 ? ` · +${changes.length - 4} more` : '') : 'Minor edit';
  }

  // Auto-save for edit mode
  const debounceSave = useCallback((updatedScenes) => {
    if (readOnly) return;
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(async () => {
      setSaving(true);
      const changeSummary = prevScenesRef.current
        ? buildChangeSummary(prevScenesRef.current, updatedScenes)
        : 'Edit saved';
      const editorName = commenterName.trim() || 'Anonymous';
      try {
        await fetch(`${API}/api/scripts/share/${token}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            scenes: updatedScenes,
            editor_name: editorName,
            change_summary: changeSummary,
          }),
        });
        prevScenesRef.current = [...updatedScenes]; // update baseline
        setSaved(true);
        setTimeout(() => setSaved(false), 2000);
        // Reload comments to show the auto-comment that the backend posted
        if (canComment) await loadComments();
      } catch (e) { console.error(e); }
      setSaving(false);
    }, 1200);
  }, [token, readOnly, commenterName, canComment, loadComments]);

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
      const res = await fetch(`${API}/api/scripts/share/${token}/voices`);
      const data = await res.json();
      if (data.voices) setAccountVoices(data.voices);
    } catch (e) { console.error('Failed to load voices:', e); }
    setLoadingVoices(false);
  }

  async function saveVoiceSettings(vid, spd, stab) {
    try {
      await fetch(`${API}/api/scripts/share/${token}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scenes, voice_settings: { voice_id: vid, speed: spd, stability: stab } }),
      });
    } catch (e) { console.error('Failed to save voice settings:', e); }
  }

  async function handlePreviewVoice(vid) {
    if (previewAudioRef.current) { previewAudioRef.current.pause(); previewAudioRef.current = null; }
    if (previewingVoice === vid) { setPreviewingVoice(null); return; }
    setPreviewingVoice(vid);
    try {
      const res = await fetch(`${API}/api/scripts/share/${token}/tts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scene_id: scenes[0]?.id, voice_id: vid, speed: voiceSpeed, stability: voiceStability }),
      });
      const data = await res.json();
      if (data.audio_base64) {
        const audio = new Audio(`data:${data.mime_type};base64,${data.audio_base64}`);
        previewAudioRef.current = audio;
        audio.onended = () => { setPreviewingVoice(null); previewAudioRef.current = null; };
        audio.play();
      } else { setPreviewingVoice(null); }
    } catch { setPreviewingVoice(null); }
  }

  // ── TTS Playback (share page) ──
  async function handlePlayScene(sceneId) {
    if (audioRef.current) { audioRef.current.pause(); audioRef.current = null; }
    if (playingSceneId === sceneId) { setPlayingSceneId(null); return; }
    setPlayingSceneId(sceneId);
    try {
      const res = await fetch(`${API}/api/scripts/share/${token}/tts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scene_id: sceneId, voice_id: voiceId || undefined, speed: voiceSpeed, stability: voiceStability }),
      });
      const data = await res.json();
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
      const res = await fetch(`${API}/api/scripts/share/${token}/tts-full`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ voice_id: voiceId || undefined, speed: voiceSpeed, stability: voiceStability }),
      });
      if (!res.ok) { setDownloadingVO(false); return; }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      setFullVOUrl(url);
      const audio = new Audio(url);
      fullVORef.current = audio;
      audio.onloadedmetadata = () => setFullVODuration(audio.duration);
      audio.ontimeupdate = () => setFullVOProgress(audio.currentTime);
      audio.onended = () => { setFullVOPlaying(false); setFullVOProgress(0); };
      audio.play();
      setFullVOPlaying(true);
    } catch {}
    setDownloadingVO(false);
  }

  function handleStopFullVO() {
    if (fullVORef.current) { fullVORef.current.pause(); fullVORef.current.currentTime = 0; fullVORef.current = null; }
    setFullVOPlaying(false); setFullVOProgress(0); setFullVOUrl(null);
  }

  function handleSeekFullVO(e) {
    if (fullVORef.current && fullVODuration > 0) {
      const rect = e.currentTarget.getBoundingClientRect();
      const pct = (e.clientX - rect.left) / rect.width;
      fullVORef.current.currentTime = pct * fullVODuration;
    }
  }

  function handleSetView(v) {
    setView(v);
    if (script) localStorage.setItem(`script_view_${script.id}`, v);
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
    // Show name modal if no name set — don't steal focus
    if (!commenterName.trim()) setShowNameModal(true);
  }

  async function handleSubmitComment(data) {
    if (!data.text?.trim()) return;
    if (!commenterName.trim()) { setShowNameModal(true); return; }
    try {
      await fetch(`${API}/api/scripts/share/${token}/comments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...data, author_name: commenterName.trim() }),
      });
      setPendingComment(null);
      await loadComments();
    } catch (e) { console.error(e); }
  }

  async function handleReplyComment(parentId, text) {
    if (!text.trim() || !commenterName.trim()) return;
    const parent = comments.find(c => c.id === parentId);
    try {
      await fetch(`${API}/api/scripts/share/${token}/comments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scene_id: parent?.scene_id, text, author_name: commenterName.trim(), parent_comment_id: parentId }),
      });
      await loadComments();
    } catch (e) { console.error(e); }
  }

  async function handleResolveComment(commentId, status) {
    try {
      await fetch(`${API}/api/scripts/share/${token}/comments/${commentId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status, resolved_by_name: commenterName.trim() || 'Anonymous' }),
      });
      await loadComments();
    } catch (e) { console.error(e); }
  }

  function getSceneCommentCount(sceneId) {
    return comments.filter(c => c.scene_id === sceneId && !c.parent_comment_id && c.status !== 'resolved').length;
  }


  if (loading) return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50">
      <Loader2 size={32} className="animate-spin text-gray-400" />
    </div>
  );

  if (error || !script) return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50">
      <div className="text-center">
        <div className="text-5xl mb-4">📜</div>
        <h1 className="text-xl font-black text-gray-700 mb-2">Script Not Found</h1>
        <p className="text-sm text-gray-400">{error || 'This link is invalid or has expired.'}</p>
      </div>
    </div>
  );

  // Every frame of the script — the full-screen viewer steps through all of them (← →)
  const imageItems = sceneImageItems(scenes);
  const openImage = (img) => setLightbox(Math.max(0, imageItems.findIndex(x => (img?.id && x.id === img.id) || x.url === img?.url)));
  const voButton = (scene, dark) => (
    <button onClick={(e) => { e.stopPropagation(); handlePlayScene(scene.id); }}
      className={clsx('flex items-center gap-1.5 rounded-full font-semibold transition-colors',
        dark ? 'px-3.5 py-1.5 text-xs' : 'px-2 py-0.5 text-[11px]',
        playingSceneId === scene.id
          ? 'bg-indigo-500 text-white'
          : dark ? 'bg-white/10 text-indigo-100 hover:bg-white/20' : 'text-indigo-500 hover:bg-indigo-100')}>
      {playingSceneId === scene.id ? <><Loader2 size={dark ? 12 : 10} className="animate-spin" /> Playing…</> : <><Play size={dark ? 12 : 10} className="fill-current" /> {dark ? 'Play VO' : 'VO'}</>}
    </button>
  );

  // ── Image prompts (share-link viewers can copy all / download / copy one) ──
  const imagePromptBlocks = scenes.map((s, i) => {
    const prompts = [...new Set((s.images || []).map(im => (im.prompt || '').trim()).filter(Boolean))];
    const text = prompts.length
      ? prompts.join('\n\n')
      : (s.what_we_see || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    if (!text) return null;
    return { label: `Scene ${i + 1}${s.location ? ' · ' + s.location : ''}`, text };
  }).filter(Boolean);
  const allPromptsText = `${script.title || 'Script'} — Image prompts\n\n${imagePromptBlocks.map(b => `${b.label}\n${b.text}`).join('\n\n')}`;

  const flashCopied = (key) => { setCopiedKey(key); setTimeout(() => setCopiedKey(k => (k === key ? null : k)), 1800); };
  const copyToClipboard = (text, key) => {
    if (!text) return;
    const ok = () => flashCopied(key);
    try {
      navigator.clipboard.writeText(text).then(ok).catch(() => {
        const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select();
        try { document.execCommand('copy'); ok(); } catch {}
        document.body.removeChild(ta);
      });
    } catch {}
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

  const downloadAllPrompts = () => {
    saveBlob(new Blob([allPromptsText], { type: 'text/plain;charset=utf-8' }), `${safeTitle}_image_prompts.txt`);
  };

  // All storyboard images, named/ordered by shot — zipped server-side (Drive is CORS-blocked in the browser).
  const downloadImagesZip = async () => {
    setDlOpen(false);
    setZipLoading(true);
    try {
      const res = await fetch(`${API}/api/scripts/share/${token}/download.zip`);
      if (!res.ok) throw new Error('zip failed');
      saveBlob(await res.blob(), `${safeTitle}_storyboard.zip`);
    } catch {
      alert('Could not prepare the images zip — please try again.');
    }
    setZipLoading(false);
  };

  // Shot list for the edit (import to Premiere/Resolve/Sheets): #, location, what we see, VO, prompt.
  const downloadShotList = () => {
    setDlOpen(false);
    const clean = (v) => String(v || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    const esc = (v) => `"${clean(v).replace(/"/g, '""')}"`;
    const rows = [['#', 'Location', 'What we see', 'VO (what we hear)', 'Image prompt']];
    scenes.forEach((s, i) => {
      const prompt = (s.images || []).map(im => im.prompt).filter(Boolean)[0] || '';
      rows.push([i + 1, s.location, s.what_we_see, s.what_we_hear, prompt].map(esc));
    });
    const csv = '﻿' + rows.map(r => r.join(',')).join('\r\n');
    saveBlob(new Blob([csv], { type: 'text/csv;charset=utf-8' }), `${safeTitle}_shot_list.csv`);
  };

  return (
    <>
      {/* Play — the frame dominates, readable notes beside it, filmstrip + animatic (ScriptViews.jsx) */}
      {presentMode && scenes.length > 0 && (
        <ScenePresenter
          scenes={scenes}
          index={Math.min(presentIndex, scenes.length - 1)}
          onIndex={setPresentIndex}
          onClose={() => setPresentMode(false)}
          title={script.title}
          subtitle={[script.brand_name, script.project_name].filter(Boolean).join(' · ')}
          renderHearActions={(sc) => voButton(sc, true)}
        />
      )}

      {/* Main page */}
      <div className="min-h-screen bg-gray-50 scripts-share-page">
        {/* Image Lightbox — full screen, ← → through every frame */}
        {lightbox != null && imageItems.length > 0 && (
          <ImageLightbox items={imageItems} index={Math.min(lightbox, imageItems.length - 1)} onIndex={setLightbox} onClose={() => setLightbox(null)} />
        )}

        {/* Header — brand themed */}
        <div className="bg-white border-b border-gray-200 px-6 py-4 scripts-no-print">
          <div className="max-w-7xl mx-auto flex items-center justify-between gap-4">
            <div className="flex min-w-0 items-center gap-3 [&>span]:whitespace-nowrap">
              {script.brand_name && (
                <span className="text-[10px] font-bold uppercase tracking-widest text-gray-400 px-2 py-0.5 bg-gray-100 rounded">{script.brand_name}</span>
              )}
              <div className="flex flex-col">
                <h1 className="font-particle-title text-[26px] font-bold leading-none tracking-[0.01em] text-gray-900">{script.title}</h1>
                {script.project_name && (
                  <span className="text-xs text-gray-400">{script.project_name}</span>
                )}
              </div>
              <span className={clsx('text-xs font-semibold px-2.5 py-1 rounded-full', STATUS_COLORS[script.status])}>
                {script.status}
              </span>
              {!readOnly && (
                <span className="text-xs bg-blue-100 text-blue-700 px-2.5 py-1 rounded-full font-semibold">Edit enabled</span>
              )}
              {canComment && script.share_mode === 'comment' && (
                <span className="text-xs bg-amber-100 text-amber-700 px-2.5 py-1 rounded-full font-semibold">Comment enabled</span>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 [&_button]:whitespace-nowrap">
              {/* Voice picker — edit mode only */}
              {!readOnly && (
                <button onClick={() => { setShowVoicePicker(true); loadVoices(); }}
                  className="flex items-center gap-1 text-[10px] px-2.5 py-1.5 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-600 hover:bg-indigo-100 transition-colors font-semibold"
                  title="Voice settings">
                  <Volume2 size={11} />
                  {accountVoices.find(v => v.voice_id === voiceId)?.name || 'Voice'}
                </button>
              )}

              {/* Save indicator */}
              {!readOnly && (
                <span className="text-xs text-gray-400 min-w-[44px]">
                  {saving ? 'Saving...' : saved ? '✓ Saved' : ''}
                </span>
              )}

              {/* Editor identity */}
              {!readOnly && commenterName && (
                <button onClick={() => setShowNameModal(true)}
                  className="flex items-center gap-1.5 text-xs text-gray-500 hover:text-gray-700 border border-gray-200 rounded-lg px-2 py-1 bg-white"
                  title="Change your name">
                  <span className="w-5 h-5 rounded-full text-white text-[9px] font-bold flex items-center justify-center"
                    style={{ background: `hsl(${(commenterName.charCodeAt(0) * 37) % 360}, 50%, 55%)` }}>
                    {commenterName[0].toUpperCase()}
                  </span>
                  <span>{commenterName}</span>
                </button>
              )}
              {!readOnly && !commenterName && (
                <button onClick={() => setShowNameModal(true)}
                  className="text-xs text-amber-600 border border-amber-200 rounded-lg px-2 py-1 bg-amber-50 font-semibold">
                  ✏️ Who are you?
                </button>
              )}

              {/* View toggle */}
              <div className="flex bg-gray-100 rounded-lg p-0.5">
                {VIEWS.map(v => {
                  const Icon = v.icon;
                  return (
                    <button
                      key={v.key}
                      onClick={() => handleSetView(v.key)}
                      title={v.label}
                      className={clsx(
                        'flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-all',
                        view === v.key ? 'bg-white shadow text-indigo-700' : 'text-gray-500 hover:text-gray-700'
                      )}
                    >
                      <Icon size={13} />
                      <span className="hidden sm:inline">{v.label}</span>
                    </button>
                  );
                })}
              </div>

              {canComment && (
                <button
                  onClick={() => { setShowComments(true); setPendingComment(null); }}
                  className={clsx(
                    'flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors border',
                    showComments ? 'bg-amber-500 text-white border-amber-500' : 'border-amber-200 text-amber-700 hover:bg-amber-50'
                  )}
                >
                  <MessageSquare size={13} />
                  <span className="hidden sm:inline">Comments</span>
                  {comments.filter(c => c.status !== 'resolved').length > 0 && (
                    <span className="bg-amber-600 text-white text-[10px] rounded-full px-1.5 py-0.5 font-bold">
                      {comments.filter(c => c.status !== 'resolved').length}
                    </span>
                  )}
                </button>
              )}
              {/* Full VO Player */}
              {fullVOUrl ? (
                <div className="flex items-center gap-1.5 bg-indigo-100 rounded-lg px-2.5 py-1.5">
                  <button onClick={handlePlayFullVO} className="text-indigo-600 hover:text-indigo-800">
                    {fullVOPlaying ? <Pause size={14} /> : <Play size={14} />}
                  </button>
                  <div className="w-24 h-1.5 bg-indigo-200 rounded-full cursor-pointer relative" onClick={handleSeekFullVO}>
                    <div className="h-full bg-indigo-600 rounded-full transition-all" style={{ width: `${fullVODuration > 0 ? (fullVOProgress / fullVODuration) * 100 : 0}%` }} />
                  </div>
                  <span className="text-[10px] font-mono text-indigo-600">{Math.floor(fullVOProgress)}s/{Math.floor(fullVODuration)}s</span>
                  <button onClick={handleStopFullVO} className="text-indigo-400 hover:text-red-500"><X size={12} /></button>
                </div>
              ) : (
                <button
                  onClick={handlePlayFullVO}
                  disabled={downloadingVO}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium transition-colors disabled:opacity-50"
                >
                  {downloadingVO ? <Loader2 size={13} className="animate-spin" /> : <Play size={13} />}
                  {downloadingVO ? 'Generating...' : 'Play Full VO'}
                </button>
              )}
              {imagePromptBlocks.length > 0 && (
                <button
                  onClick={() => copyToClipboard(allPromptsText, 'all')}
                  title="Copy every scene's image prompt"
                  className={clsx('flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors border',
                    copiedKey === 'all'
                      ? 'bg-green-600 border-green-600 text-white'
                      : 'border-gray-200 text-gray-600 hover:bg-gray-100')}
                >
                  {copiedKey === 'all' ? <><Check size={13} /> Copied</> : <><Copy size={13} /> Copy prompts ({imagePromptBlocks.length})</>}
                </button>
              )}
              {scenes.length > 0 && (
                <div className="relative">
                  <button
                    onClick={() => setDlOpen(v => !v)}
                    disabled={zipLoading}
                    className="flex items-center gap-1.5 px-3 py-2 rounded-lg border border-gray-200 hover:bg-gray-100 text-gray-600 text-xs font-medium transition-colors disabled:opacity-60"
                  >
                    {zipLoading ? <Loader2 size={13} className="animate-spin" /> : <Download size={14} />}
                    {zipLoading ? 'Preparing zip…' : 'Download'}
                    {!zipLoading && <ChevronDown size={12} className="text-gray-400" />}
                  </button>
                  {dlOpen && (
                    <>
                      <div className="fixed inset-0 z-40" onClick={() => setDlOpen(false)} />
                      <div className="absolute right-0 mt-1 z-50 w-64 bg-white rounded-xl shadow-xl border border-gray-200 p-1">
                        {imgCount > 0 && (
                          <button onClick={downloadImagesZip} className="w-full flex items-start gap-2.5 px-3 py-2 rounded-lg hover:bg-indigo-50 text-left transition-colors">
                            <ImageIcon size={15} className="text-indigo-500 mt-0.5 shrink-0" />
                            <div><p className="text-sm font-semibold text-gray-800">Storyboard images</p><p className="text-[11px] text-gray-400">{imgCount} visual{imgCount > 1 ? 's' : ''}, named by shot · .zip</p></div>
                          </button>
                        )}
                        <button onClick={downloadShotList} className="w-full flex items-start gap-2.5 px-3 py-2 rounded-lg hover:bg-gray-50 text-left transition-colors">
                          <Table2 size={15} className="text-emerald-500 mt-0.5 shrink-0" />
                          <div><p className="text-sm font-semibold text-gray-800">Shot list</p><p className="text-[11px] text-gray-400">Scenes, VO & prompts · .csv</p></div>
                        </button>
                        {imagePromptBlocks.length > 0 && (
                          <button onClick={() => { downloadAllPrompts(); setDlOpen(false); }} className="w-full flex items-start gap-2.5 px-3 py-2 rounded-lg hover:bg-gray-50 text-left transition-colors">
                            <FileText size={15} className="text-gray-500 mt-0.5 shrink-0" />
                            <div><p className="text-sm font-semibold text-gray-800">Image prompts</p><p className="text-[11px] text-gray-400">All prompts, per scene · .txt</p></div>
                          </button>
                        )}
                      </div>
                    </>
                  )}
                </div>
              )}
              <button
                onClick={() => { setPresentIndex(0); setPresentMode(true); }}
                disabled={!scenes.length}
                title="Play the storyboard full screen"
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-gray-900 hover:bg-black text-white text-xs font-semibold transition-colors disabled:opacity-40"
              >
                <Play size={13} className="fill-current" /> Play
              </button>
              <button
                onClick={() => window.print()}
                className="p-2 rounded-lg border border-gray-200 hover:bg-gray-100 text-gray-500 transition-colors"
              >
                <Printer size={15} />
              </button>
            </div>
          </div>
        </div>

        {/* Content */}
        <div className="max-w-7xl mx-auto p-6">

          {canComment && (
            <div className="mb-4 p-3 bg-amber-50 border border-amber-200 rounded-xl flex items-center gap-3 text-sm scripts-no-print">
              <MessageSquare size={16} className="text-amber-500 shrink-0" />
              <span className="text-amber-800 text-xs">
                <strong>You can leave feedback.</strong> Select any text to comment on it, or click the <strong>💬</strong> button next to any scene row.
              </span>
              <button onClick={() => { setShowComments(true); setPendingComment(null); }}
                className="ml-auto shrink-0 text-xs font-bold text-amber-700 hover:text-amber-900 underline">
                View all ({comments.filter(c => c.status !== 'resolved').length})
              </button>
            </div>
          )}

          {/* ── TABLE VIEW ──────────────────────────────────── */}
          {view === 'table' && (
            <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
              <div className="overflow-x-auto" style={{ WebkitOverflowScrolling: 'touch' }}>
              <table className="w-full scripts-table min-w-[640px]">
                <thead className="bg-gray-50 text-[11px] uppercase tracking-widest text-gray-400 font-bold">
                  <tr>
                    <th className="w-12 px-3 py-3 text-center">#</th>
                    <th className="w-40 px-3 py-3 text-left">Location</th>
                    <th className="px-3 py-3 text-left">What We See</th>
                    <th className="px-3 py-3 text-left">What We Hear</th>
                    <th className="w-[19.5rem] px-3 py-3 text-left">Visuals</th>
                    {canComment && <th className="w-10 px-2 py-3" />}
                  </tr>
                </thead>
                <tbody>
                  {scenes.map((scene, idx) => {
                    const sceneComments = getSceneCommentCount(scene.id);
                    const hlBg = scene.highlight_color ? `${scene.highlight_color}1A` : null;
                    return (
                    <tr key={scene.id} className={`border-t border-gray-100 align-top group ${scene.highlight_color ? '' : 'hover:bg-gray-50/50'}`} style={hlBg ? { backgroundColor: hlBg } : {}}>
                      <td className="px-3 py-3 text-center">
                        <span className={`text-xs font-bold px-1.5 py-0.5 rounded-md ${scene.highlight_color ? 'text-white' : 'text-gray-400'}`}
                          style={scene.highlight_color ? { backgroundColor: scene.highlight_color } : {}}>{idx + 1}</span>
                      </td>
                      <td className="w-40 px-3 py-3" onMouseUp={() => handleTextMouseUp(scene.id, 'location')}>
                        {readOnly ? (
                          <span className="text-xs font-mono text-gray-600 select-text">{scene.location || '—'}</span>
                        ) : (
                          <textarea value={scene.location || ''} onChange={e => handleCellChange(scene.id, 'location', e.target.value)}
                            className="w-full resize-none border-0 outline-none bg-transparent text-xs font-mono text-gray-600 min-h-[60px]" rows={2} />
                        )}
                      </td>
                      <td className="px-3 py-3" onMouseUp={() => handleTextMouseUp(scene.id, 'what_we_see')}>
                        {readOnly ? (
                          <SceneText html={scene.what_we_see} field="see" className="text-[14px] leading-relaxed text-gray-800 select-text" empty={<span className="text-gray-300">—</span>} />
                        ) : (
                          <ClickToEdit html={scene.what_we_see} field="see" onChange={v => handleCellChange(scene.id, 'what_we_see', v)}
                            className="w-full text-[14px] leading-relaxed text-gray-800" placeholder="What we see…" />
                        )}
                      </td>
                      <td className="px-3 py-3" onMouseUp={() => handleTextMouseUp(scene.id, 'what_we_hear')}>
                        {readOnly ? (
                          <SceneText html={scene.what_we_hear} field="hear" className="text-[14px] leading-relaxed text-indigo-900/80 select-text" empty={<span className="text-gray-300">—</span>} />
                        ) : (
                          <ClickToEdit html={scene.what_we_hear} field="hear" onChange={v => handleCellChange(scene.id, 'what_we_hear', v)}
                            className="w-full text-[14px] leading-relaxed text-indigo-900/80" placeholder="What we hear…" />
                        )}
                        {scene.what_we_hear?.trim() && (
                          <button onClick={(e) => { e.stopPropagation(); handlePlayScene(scene.id); }}
                            className={clsx('mt-1 flex items-center gap-1 text-[9px] px-1.5 py-0.5 rounded-full transition-colors',
                              playingSceneId === scene.id ? 'bg-indigo-100 text-indigo-600' : 'text-indigo-300 hover:text-indigo-600 hover:bg-indigo-50')}>
                            {playingSceneId === scene.id ? <><Loader2 size={8} className="animate-spin" /> Playing</> : <><Play size={8} /> Play</>}
                          </button>
                        )}
                      </td>
                      <td className="px-3 py-3">
                        <div className="flex flex-wrap gap-1.5">
                          {(scene.images || []).map(img => (
                            <div key={img.id} className="relative group/img">
                              {/* Hover preview */}
                              <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 z-50 pointer-events-none opacity-0 group-hover/img:opacity-100 transition-opacity duration-200 delay-300">
                                <div className="bg-white rounded-xl shadow-2xl border border-gray-200 overflow-hidden" style={{width: 280}}>
                                  <img src={img.url} alt="" loading="lazy" className="w-full object-cover" style={{maxHeight: 200}} />
                                  {img.prompt && <p className="text-[10px] text-gray-500 px-2 py-1.5 leading-snug line-clamp-2">{img.prompt}</p>}
                                </div>
                                <div className="w-3 h-3 bg-white border-b border-r border-gray-200 rotate-45 mx-auto -mt-1.5 shadow-sm" />
                              </div>
                              <img src={img.url} alt=""
                                className="w-36 h-20 object-cover rounded-lg cursor-zoom-in ring-1 ring-black/5 hover:ring-2 hover:ring-indigo-300 transition-all scripts-visuals"
                                loading="lazy"
                                onClick={(e) => { e.stopPropagation(); openImage(img); }} />
                              {img.prompt && (
                                <button
                                  onClick={(e) => { e.stopPropagation(); copyToClipboard(img.prompt, img.id); }}
                                  title="Copy this image's prompt"
                                  className="absolute top-0.5 right-0.5 p-1 rounded-md bg-black/55 text-white opacity-0 group-hover/img:opacity-100 transition-opacity hover:bg-black/80 scripts-no-print"
                                >
                                  {copiedKey === img.id ? <Check size={11} /> : <Copy size={11} />}
                                </button>
                              )}
                            </div>
                          ))}
                        </div>
                      </td>
                      {canComment && (
                        <td className="px-2 py-3">
                          <button
                            onClick={() => openCommentPanel({ scene_id: scene.id, cell: null, selected_text: null })}
                            className={clsx('flex items-center gap-1.5 text-[11px] rounded-lg px-2 py-1.5 transition-colors border',
                              sceneComments > 0
                                ? 'text-amber-700 bg-amber-50 border-amber-200 font-bold'
                                : 'text-amber-400 border-amber-100 hover:bg-amber-50 hover:text-amber-600 hover:border-amber-200')}
                          >
                            <MessageSquare size={11} />
                            <span>{sceneComments > 0 ? sceneComments : ''}</span>
                          </button>
                        </td>
                      )}
                    </tr>
                    );
                  })}
                  {scenes.length === 0 && (
                    <tr>
                      <td colSpan={5} className="py-12 text-center text-sm text-gray-400">No scenes</td>
                    </tr>
                  )}
                </tbody>
              </table>
              </div>
            </div>
          )}

          {/* ── VO / AUDIO VIEW ────────────────────────────── */}
          {view === 'vo' && (
            <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
              <table className="w-full scripts-table">
                <thead className="bg-gray-50 text-[11px] uppercase tracking-widest text-gray-400 font-bold">
                  <tr>
                    <th className="w-12 px-4 py-3 text-center">#</th>
                    <th className="w-44 px-4 py-3 text-left">Location</th>
                    <th className="px-4 py-3 text-left">What We Hear</th>
                    {canComment && <th className="w-10 px-2 py-3" />}
                  </tr>
                </thead>
                <tbody>
                  {scenes.map((scene, idx) => {
                    const sceneComments = getSceneCommentCount(scene.id);
                    const hlBg2 = scene.highlight_color ? `${scene.highlight_color}1A` : null;
                    return (
                    <tr key={scene.id} className={`border-t border-gray-100 align-top group ${scene.highlight_color ? '' : 'hover:bg-gray-50/50'}`} style={hlBg2 ? { backgroundColor: hlBg2 } : {}}>
                      <td className="px-4 py-4 text-center">
                        <span className={`text-xs font-bold px-1.5 py-0.5 rounded-md ${scene.highlight_color ? 'text-white' : 'text-gray-400'}`}
                          style={scene.highlight_color ? { backgroundColor: scene.highlight_color } : {}}>{idx + 1}</span>
                      </td>
                      <td className="px-4 py-4">
                        <span className="text-xs font-mono text-gray-500">{scene.location || '—'}</span>
                      </td>
                      <td className="px-4 py-4" onMouseUp={() => handleTextMouseUp(scene.id, 'what_we_hear')}>
                        {readOnly ? (
                          <RichTextDisplay html={scene.what_we_hear} className="text-base text-indigo-800 italic leading-relaxed whitespace-pre-wrap select-text block" />
                        ) : (
                          <EditableRichText html={scene.what_we_hear || ''} onChange={v => handleCellChange(scene.id, 'what_we_hear', v)}
                            className="w-full text-base text-indigo-800 italic leading-relaxed" placeholder="What we hear…" />
                        )}
                        {scene.what_we_hear?.trim() && (
                          <button
                            onClick={(e) => { e.stopPropagation(); handlePlayScene(scene.id); }}
                            className={clsx('mt-2 flex items-center gap-1 text-[10px] px-2 py-1 rounded-full transition-colors',
                              playingSceneId === scene.id ? 'bg-indigo-100 text-indigo-600' : 'text-indigo-400 hover:text-indigo-600 hover:bg-indigo-50')}
                          >
                            {playingSceneId === scene.id ? <><Loader2 size={9} className="animate-spin" /> Playing...</> : <><Play size={9} /> Play</>}
                          </button>
                        )}
                      </td>
                      {canComment && (
                        <td className="px-2 py-4">
                          <button onClick={() => openCommentPanel({ scene_id: scene.id, cell: 'what_we_hear', selected_text: null })}
                            className={clsx('flex items-center gap-1.5 text-[11px] rounded-lg px-2 py-1.5 transition-colors border',
                              sceneComments > 0
                                ? 'text-amber-700 bg-amber-50 border-amber-200 font-bold'
                                : 'text-amber-400 border-amber-100 hover:bg-amber-50 hover:text-amber-600 hover:border-amber-200')}>
                            <MessageSquare size={11} /><span>{sceneComments > 0 ? sceneComments : ''}</span>
                          </button>
                        </td>
                      )}
                    </tr>
                    );
                  })}
                  {scenes.length === 0 && (
                    <tr><td colSpan={canComment ? 4 : 3} className="py-12 text-center text-sm text-gray-400">No scenes</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          )}

          {/* ── STORYBOARD VIEW — big frames, clean text, Play from any scene (ScriptViews.jsx) ── */}
          {view === 'storyboard' && (
            <StoryboardGrid
              scenes={scenes}
              emptyText="No scenes"
              onPlay={() => { setPresentIndex(0); setPresentMode(true); }}
              onOpenScene={(i) => { setPresentIndex(i); setPresentMode(true); }}
              onOpenImage={(si, ii) => setLightbox(itemIndex(imageItems, si, ii))}
              renderSee={readOnly ? undefined : (scene) => (
                <ClickToEdit html={scene.what_we_see} field="see" clamp={6} onChange={v => handleCellChange(scene.id, 'what_we_see', v)}
                  className="text-[14px] leading-[1.6] text-gray-700" placeholder="What we see…" />
              )}
              renderHear={readOnly ? undefined : (scene) => (
                <ClickToEdit html={scene.what_we_hear} field="hear" clamp={4} onChange={v => handleCellChange(scene.id, 'what_we_hear', v)}
                  className="text-[13.5px] leading-[1.55] text-gray-700" placeholder="What we hear…" />
              )}
              renderActions={canComment ? (scene) => {
                const n = getSceneCommentCount(scene.id);
                return (
                  <button onClick={() => openCommentPanel({ scene_id: scene.id, cell: null, selected_text: null })} title="Comment on this scene"
                    className={clsx('flex items-center gap-1 rounded-full px-2 py-1 text-[11px] font-semibold transition-colors ring-1',
                      n > 0 ? 'bg-amber-50 text-amber-700 ring-amber-200' : 'text-amber-500 ring-amber-100 hover:bg-amber-50')}>
                    <MessageSquare size={11} />{n > 0 ? n : ''}
                  </button>
                );
              } : undefined}
              renderHearActions={(scene) => (scene.what_we_hear || '').trim() ? voButton(scene, false) : null}
            />
          )}
        </div>

        {/* Footer */}
        <div className="border-t border-gray-200 bg-white px-6 py-4 mt-8 scripts-no-print">
          <div className="max-w-7xl mx-auto flex items-center justify-between text-xs text-gray-400">
            <span>Powered by CP Panel</span>
            {script.updated_at && <span>Last updated {new Date(script.updated_at).toLocaleDateString()}</span>}
          </div>
        </div>
      </div>

      {/* ── Floating text selection comment button ── */}
      {selectionBtn && canComment && (
        <div
          className="fixed z-50 transform -translate-x-1/2"
          style={{ top: selectionBtn.rect.top + window.scrollY - 40, left: selectionBtn.rect.left + selectionBtn.rect.width / 2 }}
        >
          <button
            onMouseDown={e => { e.preventDefault(); openCommentPanel(selectionBtn); setSelectionBtn(null); }}
            className="flex items-center gap-1.5 bg-amber-500 text-white text-sm font-bold px-4 py-2 rounded-full shadow-2xl hover:bg-amber-600 transition-colors"
          >
            <MessageSquare size={13} /> Leave feedback on this
          </button>
        </div>
      )}

      {/* ── Comments Sidebar (shared component) ── */}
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
      />

      {/* ── Name Modal ── */}
      <NameModal
        isOpen={showNameModal}
        initialName={commenterName}
        onSave={(name) => { localStorage.setItem('cp_commenter_name', name); setCommenterName(name); setShowNameModal(false); }}
      />

      {/* Print CSS */}
      {/* ── Voice Picker Modal ── */}
      {showVoicePicker && (
        <div className="fixed inset-0 z-[60] bg-black/50 flex items-end sm:items-center justify-center animate-fade-in" onClick={() => setShowVoicePicker(false)}>
          <div className="bg-white w-full max-w-sm rounded-t-2xl sm:rounded-2xl shadow-2xl max-h-[85vh] flex flex-col" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between px-4 pt-4 pb-2">
              <h3 className="font-black text-gray-900 text-sm">Voice Settings</h3>
              <button onClick={() => setShowVoicePicker(false)}><X size={16} className="text-gray-400" /></button>
            </div>
            {/* Search + filter */}
            <div className="px-4 pb-2 flex gap-2">
              <input autoFocus value={voiceSearch} onChange={e => setVoiceSearch(e.target.value)}
                placeholder="Search voices…" className="flex-1 text-xs border border-gray-200 rounded-lg px-2.5 py-1.5 outline-none focus:border-indigo-300" />
              <select value={genderFilter} onChange={e => setGenderFilter(e.target.value)}
                className="text-xs border border-gray-200 rounded-lg px-2 py-1.5 outline-none">
                <option value="">All</option>
                <option value="male">Male</option>
                <option value="female">Female</option>
              </select>
            </div>
            {/* Voice list */}
            <div className="flex-1 overflow-y-auto px-4 pb-2 space-y-1.5" style={{ maxHeight: '40vh' }}>
              {loadingVoices ? (
                <div className="py-8 text-center text-gray-400 text-sm flex items-center justify-center gap-2"><Loader2 size={16} className="animate-spin" /> Loading voices…</div>
              ) : accountVoices
                  .filter(v => (!voiceSearch || v.name.toLowerCase().includes(voiceSearch.toLowerCase())))
                  .filter(v => (!genderFilter || v.gender === genderFilter))
                  .map(v => (
                <div key={v.voice_id}
                  className={`flex items-center gap-3 p-2.5 rounded-xl border-2 transition-all cursor-pointer ${voiceId === v.voice_id ? 'border-indigo-400 bg-indigo-50' : 'border-gray-100 hover:border-gray-200'}`}
                  onClick={() => setVoiceId(v.voice_id)}>
                  <div className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${voiceId === v.voice_id ? 'bg-indigo-600 text-white' : v.gender === 'male' ? 'bg-blue-100 text-blue-700' : v.gender === 'female' ? 'bg-pink-100 text-pink-700' : 'bg-gray-100 text-gray-600'}`}>
                    {v.name?.[0]?.toUpperCase() || '?'}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className={`text-sm font-bold truncate ${voiceId === v.voice_id ? 'text-indigo-800' : 'text-gray-800'}`}>{v.name}</p>
                    <p className="text-[10px] text-gray-400">{[v.gender, v.accent].filter(Boolean).join(' · ')}</p>
                  </div>
                  <button onClick={e => { e.stopPropagation(); handlePreviewVoice(v.voice_id); }}
                    className="w-7 h-7 flex items-center justify-center rounded-full bg-gray-100 hover:bg-indigo-100 transition-colors shrink-0">
                    {previewingVoice === v.voice_id ? <Loader2 size={12} className="animate-spin text-indigo-500" /> : <Play size={11} className="text-gray-500" />}
                  </button>
                </div>
              ))}
            </div>
            {/* Speed + Stability */}
            <div className="px-4 py-3 border-t border-gray-100 space-y-3">
              <div>
                <div className="flex justify-between text-[10px] text-gray-500 mb-1">
                  <span>Speed</span><span className="font-mono font-bold">{voiceSpeed.toFixed(1)}x</span>
                </div>
                <input type="range" min={0.5} max={2.0} step={0.1} value={voiceSpeed} onChange={e => setVoiceSpeed(parseFloat(e.target.value))}
                  className="w-full accent-indigo-600 h-1.5" />
              </div>
              <div>
                <div className="flex justify-between text-[10px] text-gray-500 mb-1">
                  <span>Stability</span><span className="font-mono font-bold">{voiceStability.toFixed(1)}</span>
                </div>
                <input type="range" min={0} max={1} step={0.1} value={voiceStability} onChange={e => setVoiceStability(parseFloat(e.target.value))}
                  className="w-full accent-indigo-600 h-1.5" />
              </div>
            </div>
            <div className="px-4 pb-4 pt-1">
              <button
                onClick={() => {
                  saveVoiceSettings(voiceId, voiceSpeed, voiceStability);
                  setShowVoicePicker(false);
                }}
                className="w-full py-3 bg-indigo-600 text-white rounded-xl font-bold text-sm hover:bg-indigo-700 transition-colors">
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
