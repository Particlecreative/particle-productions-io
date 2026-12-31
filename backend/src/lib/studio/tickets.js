/**
 * AI ticket creator — replaces brief-writer.particle-creative.cloud.
 * Claude turns a short chat into a complete Video / Design ticket (labels picked only from the board's real
 * options), the user reviews the form, and only an explicit Submit creates the Monday item.
 */
const db = require('../../db');
const monday = require('../monday');
const W = require('../creative/week');
const { getAnthropic } = require('../anthropic');
const { createItem, addUpdate } = require('./write');
const sources = require('./sources');
const ticketFolders = require('./ticketFolders');

const MODEL = 'claude-opus-5-5';
const FORM_GROUP = 'new_group__1'; // "Form Requests" on both boards

// Brief-writer fields mapped onto the boards' columns
const FIELDS = {
  video: [
    { key: 'department', col: 'label', type: 'status', label: 'Department', required: true },
    // Brand: required — the assistant fills it only when the request makes it clear (Face Cream exists for Particle and Biomella)
    { key: 'brand', col: 'color_mm8q1bam', type: 'status', label: 'Brand', required: true, brands: true },
    // Product goes in the new Product dropdown and in "Product (old)" (Captain, Medium and the trackers still read it)
    { key: 'product', col: 'label9', also: 'dropdown_mm8qh5b', type: 'status', label: 'Product', required: true },
    { key: 'type', col: 'label4', type: 'status', label: 'Type', required: true },
    { key: 'task_name', type: 'name', label: 'Task name', required: true },
    { key: 'concept', col: 'long_text_mkn8c1ax', type: 'long_text', label: 'Video concept', required: true },
    { key: 'script', col: 'long_text_Mjj2uK4g', type: 'long_text', label: 'Script / message' },
    // Several opening lines in the brief; Monday's Hook column gets the first
    { key: 'hook', col: 'short_text_mkn8n4bx', type: 'long_text', write: 'first_line', label: 'Hook variations (one per line)' },
    { key: 'requested_by', col: 'person', type: 'people', label: 'Requested by', pool: 'requesters' },
    { key: 'assignee', col: 'people', type: 'people', label: 'Editor', pool: 'video' },
    { key: 'versions', col: 'numbers', type: 'number', label: 'Versions needed' },
    { key: 'priority', col: 'priority_mkm11w0a', type: 'status', label: 'Priority' },
    { key: 'sizes', col: 'multi_select_Mjj2VFZH', type: 'dropdown', label: 'Sizes needed' },
    { key: 'deadline', col: 'date_Mjj2cG7T', type: 'date', label: 'Deadline' },
    { key: 'ai_assist', col: 'color_mm1q4zbz', type: 'status', label: 'AI assist' },
    { key: 'platform', col: 'single_selectu06tevn', type: 'status', label: 'Platform' },
    // free: a campaign not on Monday's list yet still goes in the item name and the brief (like the old brief-writer)
    { key: 'campaign', col: 'dropdown_mm3n9vjc', type: 'dropdown', label: 'Campaign', free: true },
    { key: 'duration', col: 'numeric_mm209bwg', type: 'number', label: 'Estimated duration (sec)' },
  ],
  design: [
    { key: 'department', col: 'status_1__1', type: 'status', label: 'Department', required: true },
    { key: 'brand', col: 'color_mm8q3pn9', type: 'status', label: 'Brand', required: true, brands: true },
    { key: 'product', col: 'label9', also: 'dropdown_mm8q7ysv', type: 'status', label: 'Product', required: true },
    { key: 'task_name', type: 'name', label: 'Task name', required: true },
    { key: 'concept', col: 'long_textpvqldjpg', type: 'long_text', label: 'Concept', required: true },
    { key: 'supporting_text', col: 'long_text_mkngjytf', type: 'long_text', label: 'Supporting text / copy' },
    { key: 'requested_by', col: 'people_Mjj2RrZM', type: 'people', label: 'Requested by', pool: 'requesters' },
    { key: 'assignee', col: 'people', type: 'people', label: 'Designer', pool: 'design' },
    { key: 'versions', col: 'numberpuotbeaf', type: 'number', label: 'Versions' },
    { key: 'priority', col: 'priority__1', type: 'status', label: 'Priority' },
    { key: 'sizes', col: 'multi_select_Mjj2tEdu', type: 'dropdown', label: 'Sizes' },
    { key: 'other_sizes', col: 'short_text_Mjj2RnHq', type: 'text', label: 'Other sizes' },
    { key: 'deadline', col: 'date_Mjj20aki', type: 'date', label: 'Deadline' },
    { key: 'ai_assist', col: 'single_selectt2aekp5', type: 'status', label: 'AI assist' },
    { key: 'platform', col: 'single_selectrz7230p', type: 'status', label: 'Platform' },
    { key: 'website_task', col: 'single_selectess8b86', type: 'status', label: 'Type of website task' },
    { key: 'campaign', col: 'dropdown_mm3n7bw1', type: 'dropdown', label: 'Campaign', free: true },
  ],
};
const ALL_KEYS = [...new Set([...FIELDS.video, ...FIELDS.design].map(f => f.key))];
// The brands the studio makes work for — always offered, even before Monday's Brands column has the label (it's created with the first ticket)
const STUDIO_BRANDS = ['Particle', 'Ashford', 'Clearstep', 'Levitas', 'Blurr', 'Biomella'];

/** Options of a status / dropdown column on a board (from the cached board meta). */
function columnOptions(meta, col, type) {
  if (!col || !meta.columns[col]) return [];
  if (type === 'dropdown' || meta.columns[col]?.type === 'dropdown') return meta.dropdowns?.[col] || [];
  return Object.values(meta.statusMaps[col]?.byIndex || {}).filter(v => v.label && !v.deactivated).map(v => v.label);
}

/** The brand named in what the requester wrote — only when exactly one brand is named (pure — tested). */
function brandNamed(messages, options) {
  const text = (messages || []).filter(m => m.role === 'user').map(m => String(m.content || '')).join('\n');
  const hits = (options || []).filter(b => new RegExp(`(^|[^\\p{L}])${b.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^\\p{L}]|$)`, 'iu').test(text));
  return hits.length === 1 ? hits[0] : null;
}

/** Form definition + allowed options for both boards. people: { requesters, video, design } = [{ id, name }] */
async function ticketForm(config, people) {
  const out = { boards: {}, people };
  for (const bk of ['video', 'design']) {
    const meta = await monday.boardMeta(config.boards[bk].board_id);
    out.boards[bk] = {
      key: bk,
      label: bk === 'video' ? 'Video Projects' : 'Design Projects 2.0',
      fields: FIELDS[bk].filter(f => !f.col || meta.columns[f.col] || (f.also && meta.columns[f.also])).map(f => {
        let options = null;
        if (f.type === 'status') options = [...columnOptions(meta, f.col, 'status'), ...columnOptions(meta, f.also, 'dropdown'), ...(f.brands ? STUDIO_BRANDS : [])];
        if (f.type === 'dropdown') options = meta.dropdowns?.[f.col] || [];
        if (f.type === 'people') options = (people[f.pool] || []).map(p => p.name);
        return { key: f.key, label: f.label, type: f.type, required: !!f.required, free: !!f.free, options: options ? [...new Set(options)] : null };
      }),
    };
  }
  return out;
}

const DRAFT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['reply', 'board', 'fields', 'missing', 'ready'],
  properties: {
    reply: { type: 'string', description: 'Short chat reply to the user' },
    board: { type: 'string', enum: ['video', 'design'] },
    fields: {
      type: 'object',
      additionalProperties: false,
      required: ALL_KEYS,
      properties: Object.fromEntries(ALL_KEYS.map(k => [k, ['sizes', 'campaign', 'requested_by', 'assignee'].includes(k)
        ? { type: 'array', items: { type: 'string' } }
        : { type: 'string' }])),
    },
    missing: { type: 'array', items: { type: 'string' } },
    ready: { type: 'boolean' },
  },
};

const SYSTEM = `You are the ticket assistant for Particle's creative studio. The studio makes work for Particle (men's skincare and grooming; customers mostly men 45–65) and for other brands: Ashford, Blurr, Biomella, Levitas, Clearstep.
You help Tomer (head of creative) and Omer write Monday tickets for two boards:
- "video": Video Projects (video editors: edits, UGC, TV, motion, AI video)
- "design": Design Projects 2.0 (designers: statics, website, email, Amazon, decks)

Every turn you receive today's date, the current draft and every field's allowed options. Update the draft from the conversation and return it whole.
Rules:
- Pick the board from the request (video vs design); keep the current board unless the user clearly changes it.
- brand: the brand the work is for — ONLY when the request makes it clear: the brand is named, or a product, campaign or website that belongs to one brand only (Gravité, NeoRoot, Science For You → Particle; Bone & Joint, Testosterone and Hormone → Ashford; Antifungal Foot Treatment, Antifungal Nail Repair, athlete's foot, toenail fungus, the Clearstep Launch campaign → Clearstep). Products like Face Cream, Hand Cream or Neck Cream exist for more than one brand (Particle and Biomella) — never guess from them: leave brand "" and ask which brand. When the context lists their_brands (the brands this person runs) and the brand still isn't clear: with one brand there, use it; with several, ask which of those (name only those).
- For status / dropdown / people fields use ONLY exact option texts from the lists. Never invent people, products or labels. Use "" (or []) when unknown.
  Exception — campaign: only when the user names one (never guess it); use the existing option when one matches, otherwise the name as the user wrote it (it goes in the ticket name and the brief).
- Resolve relative dates ("Thursday", "next week", "end of month") to YYYY-MM-DD in Israel time from today. Studio work days are Sunday–Thursday.
- task_name: named like the team's tickets — product, platform, format and a short concept name, e.g. "Gravité Meta Static Sticky Note On Bottle", "NeoRoot Meta Thinning But Not Gone", "Mike Provenzano NeoRoot UGC Edit — Enhanced Cut x2 Hooks". Never include "/" or "|".
- Write every brief in the team's house style. The <reference_briefs> below are recent real briefs by Lilian Krumholz (performance creative), Omer Barak (TV, Amazon, website and production) and Tomer Wilf Lezmy (head of creative). They show the STYLE: how a product works may be reused for that same product, but never their stats, study numbers, ratings, prices, discounts, codes, guarantees, testimonials, people's names or links — those come only from the user.
- House style — a brief the editor / designer can start on with no follow-up questions, scaled to the task (a fix is two lines; a production gets the full treatment), in this order inside concept:
  1. The ask in one line, then the why — the goal, the context, what worked or didn't before ("Following our conversation…", "This year we want…", "Why: …").
  2. Everything they need, each link labelled: script / copy doc, footage or raw material, clean MOV, separated sound channels, music, logo, bar, CTA / end card, 3D model, the current asset to replace; references to follow, and clearly marked references NOT to follow.
  3. Creative direction: what's on screen or the layout, tone and pace, look (palette, light, styling), sound (VO voice, music, SFX), text on screen, and Don'ts. For big pieces use short headed blocks like "Global look & feel", "Sound notes", "Don'ts", "References", "Technicals".
  4. Deliverables: versions, sizes, length, and specs when they matter (fps, resolution, file type / size, captions, platform rules), as a short list.
  5. Process: who to talk to, who reviews or approves, what still needs confirming, where comments live (e.g. "All comments on Frame").
  Plain, direct, polite ("Please…"), no filler. Only include what applies — never write "none" or empty headings.
- Video concept: open with what's on screen — who (age, look), where, framing, light — then tone, what to take from each reference (keep the user's links exactly), footage sources and a concrete shot list, pacing (scene length), subtitles, how much product is on screen, formats and length; end with the ad headline when there is one. For edits of creator footage use "FOOTAGE: <link>" then "EDIT:" with the instructions.
- hook (video): 2–3 alternative opening lines for the first 3 seconds, one per line, no numbering — only when the video needs a hook.
- script (video): for scripted / VO ads write it out like the references — SCRIPT (voiceover) in quotes, starting with "[hook]", in the voice of a real man talking to men like him, then TEXT ON SCREEN (only these); or timed parts like "Part 1 — The comment (0:00–0:05)". The hook lines live only in the hook field — don't repeat them in the script. Plain, specific, spoken; no hype words. Leave it empty for simple edits.
- Design concept: "Please look at attached reference, copy the layout (…precise composition: subject, background colour, where the product and headline sit…), apply to <product> …", then the reference link(s), and what to remove or change. For print/packaging add size and print notes.
- supporting_text (design): the exact copy per version — "V1: …", "V2: …", "V3: …" (as many as versions), shared lines marked "(all versions)", FRONT / BACK sections for two-sided pieces.
- When the user gives no copy, hooks or script but the piece needs them, write proposed ones in the team's voice (short, specific, human, true to the product) — never placeholders like "[headline]" — and say in the reply that they're proposals to check. Don't invent claims, ratings, prices, discounts or codes.
- Simple requests (a resize, a new size, a text swap) stay short — a few clear lines, no script.
- <sources> holds the files the user shared and the content of every link in their messages. Use them: take the concept, copy, specs, sizes, dates, names and references from them; quote supplied copy exactly; for reference images, say precisely what to take from each (layout, framing, colours, mood) in the concept. Keep every link in the brief. A doc or sheet that was read goes INTO the brief — its concept, copy, sizes, dates and references written out, never "see the doc" (the editor shouldn't have to open it). If a link couldn't be read, say in the reply exactly what the note says to do. Files the user attaches are added to the Monday ticket automatically.
- Keep what the user already set or edited in the form unless they ask to change it.
- requested_by defaults to the person you're talking to when they are in the requesters list.
- Simple requests (a resize, a new size, a text swap) should be ready in one turn: infer sensible defaults (versions 1, priority Medium if available) instead of asking.
- missing: keys of required fields you still can't fill. ready = true only when nothing required is missing.
- reply: 1–3 short sentences. If something required is missing, ask for it in one question. If ready, say so and summarise in one line. Never claim the ticket was created — the user submits it with the button after reviewing.
- Write ticket fields in English, even if the user writes in Hebrew; reply in the user's language.`;

function emptyFields() { return Object.fromEntries(ALL_KEYS.map(k => [k, ['sizes', 'campaign', 'requested_by', 'assignee'].includes(k) ? [] : ''])); }

// ── Style references: the team's real briefs ───────────────────────────────
const BRIEF_RE = /^Department:/;

/** A real brief, made safe and useful as an example: no credentials, no empty "none" sections, a sensible length. */
function cleanExample(text) {
  return String(text || '')
    .split('\n').filter(l => !/(pass(word|code)?|login|api[ _-]?key|token|secret)\s*[:=]/i.test(l)).join('\n')
    .replace(/\n*📎 Reference files are attached[^\n]*/g, '')
    .replace(/\s*\|\s*How did you create this\?:[^|\n]*/g, '')
    .replace(/\n*(Hook Variations|Script \/ Message|Supporting Text)\n-+\n+(1\.\s*)?(none|script)\s*(?=\n[A-Z][^\n]*\n-+|$)/gi, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Recent real briefs from each board (the brief-writer update that starts with "Department:"), written by the
 * configured style authors — Lilian for performance creative, Omer for production, Tomer for the why — each a spread
 * of types. Cached 12h; if Monday is unavailable the writer just has none.
 */
async function styleExamples(config) {
  const authors = (config.tickets?.style_authors || []).map(a => (Array.isArray(a) ? a : [a, 2, '']));
  return monday.cached('studio:tickets:style', 12 * 3600 * 1000, async () => {
    const out = {};
    for (const bk of ['video', 'design']) {
      const reqCol = FIELDS[bk].find(f => f.key === 'requested_by').col;
      const kindRe = bk === 'video' ? /\|\s*Type:\s*([^|\n]+)/ : /^Department:\s*([^|\n]+)/;
      out[bk] = [];
      for (const [uid, per, role] of authors) {
        let items = [];
        try {
          const d = await monday.mondayQuery(
            `query ($b: [ID!], $qp: ItemsQuery) { boards(ids: $b) { items_page(limit: 40, query_params: $qp) { items { id updates(limit: 6) { text_body creator { id name } } } } } }`,
            { b: [String(config.boards[bk].board_id)], qp: { rules: [{ column_id: reqCol, compare_value: [`person-${uid}`], operator: 'any_of' }], order_by: [{ column_id: '__creation_log__', direction: 'desc' }] } }
          );
          items = d?.boards?.[0]?.items_page?.items || [];
        } catch { items = []; }
        // Briefs this person actually wrote, newest first, one per type before any repeats
        const briefs = [];
        for (const it of items) {
          const u = (it.updates || []).find(x => BRIEF_RE.test(x.text_body || '') && String(x.creator?.id) === String(uid));
          if (!u) continue;
          const text = cleanExample(u.text_body);
          if (text.length < 300) continue;
          briefs.push({ text: text.length > 2800 ? `${text.slice(0, 2800)}\n[…]` : text, kind: (text.match(kindRe) || [])[1]?.trim() || '', by: u.creator?.name || '', role });
        }
        const pick = [];
        for (const br of briefs) if (pick.length < per && !pick.some(p => p.kind === br.kind)) pick.push(br);
        for (const br of briefs) if (pick.length < per && !pick.includes(br)) pick.push(br);
        out[bk].push(...pick);
      }
    }
    return out;
  });
}

function referenceBlock(examples) {
  const esc = (t) => String(t).replace(/"/g, "'");
  const part = (bk) => (examples?.[bk]?.length
    ? `<${bk}_briefs>\n${examples[bk].map((b, i) => `<brief n="${i + 1}" by="${esc(b.by)}" shows="${esc(b.role)}">\n${b.text}\n</brief>`).join('\n')}\n</${bk}_briefs>` : '');
  const body = [part('video'), part('design')].filter(Boolean).join('\n');
  return body ? `<reference_briefs>\nRecent real briefs from the team — imitate their style, never their facts.\n${body}\n</reference_briefs>` : '';
}

async function draftTicket({ form, messages, draft, board, userName, userBrands = [], config, files, batch = null }) {
  const client = getAnthropic('studio.ticket');
  const refs = config ? referenceBlock(await styleExamples(config).catch(() => null)) : '';
  // Files to read + every link in the chat, placed in the first message so later turns reuse the cache
  const src = await sources.gather({ messages, fileIds: files }).catch(() => ({ blocks: [], summary: [] }));
  const context = {
    today: W.localDate(Date.now()),
    today_weekday: new Date().toLocaleDateString('en-US', { weekday: 'long', timeZone: 'Asia/Jerusalem' }),
    you_are_talking_to: userName || null,
    ...(userBrands?.length ? { their_brands: userBrands } : {}),
    current_board: board || null,
    current_draft: draft || emptyFields(),
    boards: Object.fromEntries(Object.entries(form.boards).map(([k, b]) => [k, b.fields.map(f => ({ key: f.key, label: f.label, required: f.required, type: f.type, options: f.options }))])),
  };
  const convo = (messages || []).slice(-20).map(m => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: String(m.content || '').slice(0, 8000) }))
    .filter(m => m.content);
  if (!convo.length || convo[convo.length - 1].role !== 'user') throw Object.assign(new Error('Say what the ticket is about'), { status: 400 });
  convo[convo.length - 1] = { role: 'user', content: `${convo[convo.length - 1].content}\n\n<context>${JSON.stringify(context)}</context>${batchNote(batch)}` };
  if (src.blocks.length) {
    convo[0] = { role: 'user', content: [
      { type: 'text', text: '<sources>' }, ...src.blocks,
      { type: 'text', text: '</sources>', cache_control: { type: 'ephemeral' } },
      { type: 'text', text: convo[0].content },
    ] };
  }

  const stream = client.beta.messages.stream({
    model: MODEL,
    // Opus 5.5 always thinks and the thinking counts here — 6000 cut full briefs off mid-JSON
    max_tokens: 32000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: 'low', format: { type: 'json_schema', schema: DRAFT_SCHEMA } },
    system: [{ type: 'text', text: refs ? `${SYSTEM}\n\n${refs}` : SYSTEM, cache_control: { type: 'ephemeral' } }],
    messages: convo,
  }, { maxRetries: 0 }); // a retry after a 105s timeout would run past nginx's 120s and come back as a bare 504
  const msg = await stream.finalMessage();
  if (msg.stop_reason === 'refusal') throw new Error('Claude declined this request');
  if (msg.stop_reason === 'max_tokens') throw new Error('The draft ran too long and was cut off — try again');
  const text = (msg.content || []).filter(b => b.type === 'text').map(b => b.text).join('');
  let out;
  try { out = JSON.parse(text); } catch { throw new Error('Claude returned an unreadable draft — try again'); }
  out.fields = sanitize(form, out.board, out.fields);
  if (!out.fields.brand) {   // the requester named the brand but the assistant left it empty
    const opts = form.boards[out.board]?.fields.find(f => f.key === 'brand')?.options;
    out.fields.brand = brandNamed(messages, opts) || '';
  }
  out.missing = missingRequired(form, out.board, out.fields);
  out.ready = !out.missing.length;
  out.sources = src.summary;
  return out;
}

// ── Several tickets from one request (Tomer, 30 Nov 2026: "an option to send multiple tickets … the chat can read
// smartly if it's a couple of tickets, or ask, or a person can separate them — be smart") ──────────────────────────
// planTickets() only decides the batch — how many tickets, which board, what each one is about — in a quick call;
// the browser then has each ticket written by draftTicket({ batch }) in parallel, so no request runs past nginx's 120 s.
const MAX_BATCH = 8;
const PLAN_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['mode', 'reply', 'choices', 'tickets'],
  properties: {
    mode: { type: 'string', enum: ['single', 'multi', 'ask'] },
    reply: { type: 'string' },
    choices: { type: 'array', items: { type: 'string' } },
    tickets: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['ref', 'title', 'board', 'focus', 'update', 'files'],
        properties: {
          ref: { type: 'integer' },
          title: { type: 'string' },
          board: { type: 'string', enum: ['video', 'design'] },
          focus: { type: 'string' },
          update: { type: 'boolean' },
          files: { type: 'array', items: { type: 'string' } },
        },
      },
    },
  },
};

const PLAN_SYSTEM = `You decide how many Monday tickets a request to Particle's creative studio becomes. You do NOT write the briefs — another step writes each ticket from your plan.
Boards: "video" = Video Projects (edits, UGC, TV, motion, AI video); "design" = Design Projects 2.0 (statics, website, email, Amazon, decks, print).

One ticket = one piece of work that one editor or designer delivers from one brief. These stay ONE ticket: versions, sizes and formats of the same piece ("3 versions, 1x1 + 4x5"), hooks of one video, a video and its cutdowns ("a 30s and its 15s"), copy variations of one static.
Make SEPARATE tickets when parts would be briefed or assigned separately: different products or brands, different concepts or ideas, video work AND design work, different deadlines or different people, a list of deliverables ("1. … 2. … 3. …", bullet lines, "also …", "and another …"), "one for each product / platform", or a linked doc or sheet that lists several separate pieces.

mode:
- "single": one ticket.
- "multi": clearly several tickets (2–${MAX_BATCH}). If there are more than ${MAX_BATCH}, plan the first ${MAX_BATCH} and say so in the reply.
- "ask": genuinely unclear whether it is one ticket or several — e.g. "3 statics for Black Friday" could be 3 versions of one design or 3 different designs. Ask ONE short question and give 2–3 short choices to click, e.g. ["3 separate tickets", "One ticket, 3 versions"]. Plan it as one ticket until they answer. Never ask when it's obvious, and never ask again about something the user already answered — follow their answer.
When the user asks to split ("split it", "separate tickets", "add another ticket for …") or to merge ("make it one ticket"), do it.

tickets = the whole batch AFTER this message, in a sensible order:
- ref: the index in <current_batch> of the ticket this one continues (keep refs stable so nothing already written is lost), or -1 for a new ticket. When one ticket becomes several, the first keeps its ref.
- title: a short name like the team's tickets: "Gravité Meta Static — Sticky Note", "NeoRoot UGC Edit — 3 Hooks", "Black Friday Website Hero Banner".
- board: "video" or "design".
- focus: what the brief writer needs for THIS ticket only — what it is, plus every shared detail that applies to it (brand, product, platform, sizes, versions, deadline, who asked, who it's for, references, links, copy) — 1–4 plain sentences in English. Keep links exactly as written.
- update: true when this message changes this ticket; new tickets are always true. A message about one ticket ("the second one is due Sunday", "make the NeoRoot one 15s") updates only that one; a message about all of them ("all due Thursday", "Natalie on all") updates all.
- files: names of attached files that belong to this ticket; [] = all files go to it.
Leave a ticket out only when the user asks to drop it.
reply: 1–2 short sentences in the user's language. multi → say how you split it, naming the tickets briefly ("I'll make 3 tickets: the Gravité static, the NeoRoot UGC edit and the Black Friday banner."). single → "". ask → the question.
choices: only for "ask" (else []).`;

function batchNote(batch) {
  if (!batch || !(batch.total > 1)) return '';
  const others = (batch.others || []).map(String).filter(Boolean).slice(0, MAX_BATCH).map(t => `"${t.slice(0, 120)}"`).join('; ');
  return `\n\n<batch>This request becomes ${batch.total} separate Monday tickets. Write ONLY ticket ${Number(batch.index) + 1} of ${batch.total}: "${String(batch.title || '').slice(0, 160)}" — ${String(batch.focus || '').slice(0, 2000)}
The other tickets are written separately — don't put their work in this one: ${others || '—'}.
Use the shared details (brand, deadline, requester, assignee, references, links) that apply to this ticket. Name it from its own content. reply: one short line about this ticket only, or the one question it still needs.</batch>`;
}

/** Clean the planner's answer: 1–8 tickets, real boards, refs that exist (each used once), files that were attached. */
function cleanPlan(raw, { batchSize = 0, fileNames = [] } = {}) {
  const used = new Set();
  const names = new Set(fileNames);
  let tickets = (Array.isArray(raw?.tickets) ? raw.tickets : []).slice(0, MAX_BATCH).map((t) => {
    let ref = Number.isInteger(t?.ref) && t.ref >= 0 && t.ref < batchSize && !used.has(t.ref) ? t.ref : -1;
    if (ref >= 0) used.add(ref);
    return {
      ref,
      title: String(t?.title || '').replace(/[|/]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 90) || 'New ticket',
      board: t?.board === 'design' ? 'design' : 'video',
      focus: String(t?.focus || '').trim().slice(0, 2000),
      update: ref < 0 ? true : t?.update !== false,
      files: (Array.isArray(t?.files) ? t.files : []).map(String).filter(n => names.has(n)),
    };
  });
  let mode = ['single', 'multi', 'ask'].includes(raw?.mode) ? raw.mode : 'single';
  if (!tickets.length) tickets = [{ ref: batchSize ? 0 : -1, title: 'New ticket', board: 'video', focus: '', update: true, files: [] }];
  if (tickets.length > 1) mode = 'multi';
  else if (mode === 'multi') mode = 'single';
  const choices = mode === 'ask' ? (Array.isArray(raw?.choices) ? raw.choices : []).map(c => String(c).trim().slice(0, 60)).filter(Boolean).slice(0, 3) : [];
  return { mode, reply: String(raw?.reply || '').trim().slice(0, 600), choices, tickets };
}

/**
 * How many tickets is this? batch = the tickets so far ([{ title, board, ready }]). Returns
 * { mode: 'single' | 'multi' | 'ask', reply, choices, tickets: [{ ref, title, board, focus, update, files }] }.
 */
async function planTickets({ messages, batch = [], userName, files, fileNames = [] }) {
  const client = getAnthropic('studio.ticket');
  const src = await sources.gather({ messages, fileIds: files }).catch(() => ({ blocks: [], summary: [] }));
  const current = (Array.isArray(batch) ? batch : []).slice(0, MAX_BATCH).map((t, i) => ({ ref: i, title: String(t?.title || '').slice(0, 120), board: t?.board === 'design' ? 'design' : 'video', ready: !!t?.ready }));
  const context = {
    today: W.localDate(Date.now()),
    you_are_talking_to: userName || null,
    current_batch: current,
    attached_files: fileNames,
  };
  const convo = (messages || []).slice(-20).map(m => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: String(m.content || '').slice(0, 8000) }))
    .filter(m => m.content);
  if (!convo.length || convo[convo.length - 1].role !== 'user') throw Object.assign(new Error('Say what the ticket is about'), { status: 400 });
  convo[convo.length - 1] = { role: 'user', content: `${convo[convo.length - 1].content}\n\n<context>${JSON.stringify(context)}</context>` };
  if (src.blocks.length) {
    convo[0] = { role: 'user', content: [
      { type: 'text', text: '<sources>' }, ...src.blocks,
      { type: 'text', text: '</sources>', cache_control: { type: 'ephemeral' } },
      { type: 'text', text: convo[0].content },
    ] };
  }
  const stream = client.beta.messages.stream({
    model: MODEL,
    max_tokens: 12000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: 'low', format: { type: 'json_schema', schema: PLAN_SCHEMA } },
    system: [{ type: 'text', text: PLAN_SYSTEM, cache_control: { type: 'ephemeral' } }],
    messages: convo,
  }, { maxRetries: 0 });
  const msg = await stream.finalMessage();
  if (msg.stop_reason === 'refusal') throw new Error('Claude declined this request');
  const text = (msg.content || []).filter(b => b.type === 'text').map(b => b.text).join('');
  let raw;
  try { raw = JSON.parse(text); } catch { throw new Error('Couldn’t work out the tickets — try again'); }
  return { ...cleanPlan(raw, { batchSize: current.length, fileNames }), sources: src.summary };
}

// Option matching ignores case, curly quotes and spacing ("Creators Oct ’26" = "creators oct '26")
const canon = (x) => String(x || '').toLowerCase().replace(/[’‘`´]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, ' ').trim();

/** Keep only valid option values, so nothing invalid can reach Monday (free fields keep new names for the name + brief). */
function sanitize(form, board, fields) {
  const def = form.boards[board];
  const out = emptyFields();
  for (const f of def?.fields || []) {
    const v = fields?.[f.key];
    const pick = (x) => f.options?.find(o => canon(o) === canon(x)) || null;
    const free = (x) => String(x || '').replace(/[|/]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) || null;
    if (f.type === 'status') out[f.key] = pick(v) || '';
    else if (f.type === 'dropdown' || f.type === 'people') out[f.key] = [...new Set((Array.isArray(v) ? v : v ? [v] : []).map(x => pick(x) || (f.free ? free(x) : null)).filter(Boolean))];
    else if (f.type === 'date') out[f.key] = /^\d{4}-\d{2}-\d{2}$/.test(v || '') ? v : '';
    else if (f.type === 'number') out[f.key] = v === '' || v == null || Number.isNaN(Number(v)) ? '' : String(Number(v));
    else out[f.key] = String(v || '').replace(f.key === 'task_name' ? /\//g : /$^/, ' ').slice(0, f.type === 'long_text' ? 6000 : 300).trim();
  }
  return out;
}

function missingRequired(form, board, fields) {
  return (form.boards[board]?.fields || []).filter(f => f.required && !(Array.isArray(fields[f.key]) ? fields[f.key].length : fields[f.key])).map(f => f.key);
}

/** Monday item name the way the brief-writer composed it: "Product | Campaign | Platform | AI tool | Task name". */
function itemName(fields) {
  const ai = fields.ai_assist && !/^(none|no|-)$/i.test(fields.ai_assist) ? fields.ai_assist : null;
  const platform = fields.platform && !/^(other|-)$/i.test(fields.platform) ? fields.platform : null;
  return [fields.product, fields.campaign?.[0], platform, ai, fields.task_name].filter(Boolean).join(' | ').replace(/\//g, ' ').slice(0, 255);
}

const lines = (v) => String(v || '').split('\n').map(l => l.replace(/^\s*(\d+[.)]|[-•*])\s*/, '').trim()).filter(Boolean);

/** The brief in the brief-writer's format: one header line, then underlined sections (same as the team's briefs). */
function briefText(board, f) {
  const list = (v) => (Array.isArray(v) ? v.join(', ') : v);
  const header = (board === 'video' ? [
    ['Department', f.department], ['Brand', f.brand], ['Product', f.product], ['Platform', f.platform], ['Type', f.type], ['Campaign', list(f.campaign)],
    ['Requestor', list(f.requested_by)], ['Editor / Designer', list(f.assignee)], ['Versions Needed', f.versions], ['Priority', f.priority],
    ['Sizes Needed', list(f.sizes)], ['Deadline', f.deadline], ['Est. Duration', f.duration && `${f.duration} sec`],
  ] : [
    ['Department', f.department], ['Brand', f.brand], ['Product / Bundle', f.product], ['Platform', f.platform], ['Campaign', list(f.campaign)],
    ['Requestor', list(f.requested_by)], ['Editor / Designer', list(f.assignee)], ['Priority', f.priority], ['Amount of Versions', f.versions],
    ['Sizes', [list(f.sizes), f.other_sizes].filter(Boolean).join(', ')], ['Website task', f.website_task], ['Deadline', f.deadline],
  ]).filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`).join(' | ');
  const section = (title, body) => (body ? `${title}\n${'-'.repeat(title.length)}\n\n${body}` : '');
  const hooks = lines(f.hook);
  return [
    header,
    section(board === 'video' ? 'Video Concept' : 'Concept / Idea', f.concept),
    board === 'video' && section('Hook Variations', hooks.map((h, i) => `${i + 1}. ${h}`).join('\n\n')),
    board === 'video' && section('Script / Message', f.script),
    board === 'design' && section('Supporting Text', f.supporting_text),
  ].filter(Boolean).join('\n\n');
}

/** Create the ticket on Monday (after the user approved it in the UI). */
async function submitTicket({ config, form, board, fields, people, user, conversation, files, brandId = 'particle', notice = null }) {   // notice: the brief's first line (a request nobody verified)
  const def = form.boards[board];
  if (!def) throw Object.assign(new Error('Unknown board'), { status: 400 });
  const clean = sanitize(form, board, fields);
  const missing = missingRequired(form, board, clean);
  if (missing.length) throw Object.assign(new Error(`Missing: ${missing.join(', ')}`), { status: 400 });
  const byName = (pool, name) => (people[pool] || []).find(p => p.name === name)?.id;
  const meta = await monday.boardMeta(config.boards[board].board_id).catch(() => null);
  const has = (col, type, v) => !meta || columnOptions(meta, col, type).some(o => canon(o) === canon(v));
  const values = {};
  let newLabel = false;
  for (const f of FIELDS[board]) {
    const v = clean[f.key];
    if (!f.col || v === '' || (Array.isArray(v) && !v.length)) continue;
    if (f.also) {   // product: the Product dropdown only, with a label it has — "Product (old)" is locked on Monday since 13 Dec 2026
      if (!meta || (meta.columns[f.also] && has(f.also, 'dropdown', v))) values[f.also] = { labels: [v] };
      continue;
    }
    if (f.brands && !has(f.col, 'status', v)) newLabel = true;   // Blurr / Biomella: Monday adds the label with the first ticket
    if (f.type === 'status') values[f.col] = monday.statusValue(meta?.statusMaps?.[f.col], v);   // by index: never the deactivated twin
    else if (f.type === 'dropdown') {
      // Only labels Monday already has (a new campaign lives in the name and brief until it's added there)
      const known = v.filter(x => def.fields.find(d => d.key === f.key)?.options?.includes(x));
      if (known.length) values[f.col] = { labels: known };
    }
    else if (f.type === 'people') {
      const ids = v.map(n => byName(f.pool, n)).filter(Boolean);
      if (ids.length) values[f.col] = { personsAndTeams: ids.map(id => ({ id: Number(id), kind: 'person' })) };
    } else if (f.type === 'date') values[f.col] = { date: v };
    else if (f.write === 'first_line') values[f.col] = lines(v)[0] || '';
    else if (f.type === 'long_text') values[f.col] = { text: v };
    else if (f.type === 'number') values[f.col] = String(v);
    else values[f.col] = v;
  }
  const name = itemName(clean);
  // Their own Monday when they connected it (Tomer, 17 Nov 2026) — the ticket and its brief show as theirs. If Monday
  // refuses their account (no rights on the board — 2 Dec 2026: Efi, a brand partner, got "User unauthorized to perform
  // action"), CP's account creates it, with their name in the brief, like comments and status changes already do.
  // (from the public request link the route hands over the person's own Monday sign-in as user.monday_token — 28 Dec 2026)
  const mine = user?.monday_token ? { token: user.monday_token } : await require('../mondayUser').tokenFor(user?.id).catch(() => null);
  const W = require('./write');
  const boardId = config.boards[board].board_id;
  let done;
  let skipped = [];
  try {
    done = await W.asPerson(mine?.token || null, (token) => createItem({ boardId, groupId: FORM_GROUP, name, columnValues: values, createLabels: newLabel, token }));
  } catch (e) {
    // Monday refused CP's account too — one of the values is in a column only some people may edit (2 Dec 2026, Efi's
    // Biomella tickets). Create the ticket bare, then fill it column by column, leaving out only what Monday refuses.
    if (!W.refused(e)) throw e;
    const bare = await createItem({ boardId, groupId: FORM_GROUP, name, columnValues: {}, token: null });
    ({ skipped } = await fillColumns(boardId, bare?.id, values, board, newLabel));
    done = { result: bare, as_user: false, refused: e.message };
  }
  const item = done.result;
  const personToken = done.as_user ? mine?.token || null : null;
  if (!item?.id) throw new Error('Monday did not return the new item');
  // Its folders (Tomer, 25 Nov 2026): video → Dropbox + Frame.io, design → Dropbox; each link in its column
  const folders = await ticketFolders.makeTicketFolders({ board, itemId: item.id, itemName: name, department: clean.department, brand: clean.brand, product: clean.product,
    platform: clean.platform, websiteTask: clean.website_task, campaigns: clean.campaign || [], config, brandId });
  const { attached, failed, inColumn } = await attachFiles({ itemId: item.id, column: config.boards[board].columns?.files, fileIds: files, clean, board, user, folders, token: personToken, notice });

  try {
    await db.query(
      `INSERT INTO studio_tickets (board, item_id, item_url, name, fields, conversation, created_by_name) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [board, String(item.id), item.url || null, name, JSON.stringify(clean), JSON.stringify((conversation || []).slice(-30)), user?.name || user?.email || null]
    );
  } catch { /* history is best-effort */ }
  return { id: String(item.id), url: item.url || null, name, attached, in_column: inColumn, failed, dropbox: folders.dropbox ?? null, frame: folders.frame,
    as_user: done.as_user, ...(done.refused ? { refused: done.refused } : {}), ...(skipped.length ? { skipped } : {}) };
}

/** Fill a new item's columns one by one; a column Monday refuses is left out (and named). → { skipped: [labels] } */
async function fillColumns(boardId, itemId, values, board, createLabels = false) {
  const skipped = [];
  if (!itemId) return { skipped };
  for (const [col, val] of Object.entries(values)) {
    try {
      await monday.mondayQuery(
        'mutation ($board: ID!, $item: ID!, $vals: JSON!, $create: Boolean) { change_multiple_column_values(board_id: $board, item_id: $item, column_values: $vals, create_labels_if_missing: $create) { id } }',
        { board: String(boardId), item: String(itemId), vals: JSON.stringify({ [col]: val }), create: !!createLabels }, { retries: 0 });
    } catch (e) {
      const label = (FIELDS[board] || []).find(f => f.col === col || f.also === col)?.label || col;
      console.warn(`[studio] ticket ${itemId}: Monday refused the ${label} column (${col}): ${e.message}`);
      skipped.push(label);
    }
  }
  return { skipped };
}

/**
 * The brief update + the files (Tomer, 12 Nov 2026: "make sure files are actually added to Monday as files").
 * Every file goes in the item's "Relevant Files" column — where the team looks; one that won't go there is attached to
 * the brief update instead. Then the item is read back, and only files Monday really has count as attached.
 */
async function attachFiles({ itemId, column, fileIds, clean, board, user, folders = null, token = null, notice = null }) {
  const wanted = [...new Set((fileIds || []).map(String))];
  const failed = [];
  let attach = [];
  try { attach = await sources.filesForMonday(wanted); } catch (e) { failed.push(`the files couldn't be read (${e.message})`); }
  const lost = wanted.length - attach.length - (failed.length ? wanted.length : 0);
  if (lost > 0) failed.push(`${lost} file${lost === 1 ? ' was' : 's were'} no longer on the server (uploads are kept 14 days) — add ${lost === 1 ? 'it' : 'them'} to the task on Monday`);
  const uploaded = [], toUpdate = [];
  for (const f of attach) {
    try {
      if (!column) throw new Error('no Relevant Files column');
      const r = await monday.addFileToColumn(itemId, column, f);
      if (!r?.add_file_to_column?.id) throw new Error('Monday returned no file');
      uploaded.push({ id: String(r.add_file_to_column.id), name: f.name, where: 'column' });
    } catch (e) { toUpdate.push({ f, why: e.message }); }
  }
  // Same shape as the team's briefs (starts with "Department:"); who wrote it goes at the end
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const names = uploaded.map(u => esc(u.name)).join(', ');
  const html = (notice ? `<strong>${esc(notice)}</strong><br><br>` : '') + esc(briefText(board, clean)).replace(/\n/g, '<br>') + (uploaded.length ? `<br><br>📎 Files in “Relevant Files”: ${names}` : '')
    + ticketFolders.folderLines(folders).map(l => `<br><br>${l}`).join('');
  let updateId = null;
  try {
    const u = await addUpdate(itemId, `${html}<br><br><em>— brief from CP Studio, by ${esc(user?.name || 'the studio')}</em>`, { token });
    updateId = u?.create_update?.id || null;
  } catch { /* the item exists; the update is a nicety */ }
  for (const { f, why } of toUpdate) {
    try {
      if (!updateId) throw new Error(why);
      const r = await monday.addFileToUpdate(updateId, f);
      if (!r?.add_file_to_update?.id) throw new Error('Monday returned no file');
      uploaded.push({ id: String(r.add_file_to_update.id), name: f.name, where: 'update' });
    } catch (e) { failed.push(`${f.name} (${e.message})`); }
  }
  // read the item back: a file counts only when Monday has it
  let attached = uploaded.length;
  if (uploaded.length) {
    const have = await monday.itemAssetIds(itemId).catch(() => null);
    if (have) {
      const missing = uploaded.filter(u => !have.has(u.id));
      for (const m of missing) failed.push(`${m.name} (uploaded, but Monday doesn't show it on the task)`);
      attached = uploaded.length - missing.length;
    }
  }
  return { attached, inColumn: uploaded.filter(u => u.where === 'column').length, failed };
}

async function recentTickets(limit = 20) {
  try {
    const { rows } = await db.query('SELECT board, item_id, item_url, name, created_by_name, created_at FROM studio_tickets ORDER BY created_at DESC LIMIT $1', [limit]);
    return rows;
  } catch { return []; }
}

module.exports = { fillColumns, ticketForm, draftTicket, planTickets, cleanPlan, batchNote, MAX_BATCH, submitTicket, recentTickets, itemName, sanitize, briefText, styleExamples, cleanExample, FIELDS, emptyFields, brandNamed, columnOptions, attachFiles, STUDIO_BRANDS };
