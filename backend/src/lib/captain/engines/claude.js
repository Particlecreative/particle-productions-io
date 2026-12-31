/**
 * Claude design QC — frame renders (images) + the exact text layers, structured JSON out.
 * Same call shape CP's Creative Weekly narrative uses in production (beta stream + output_config json_schema).
 */
const { getAnthropic } = require('../../anthropic');
const { claudeUsd } = require('../../ai/prices');

const ISSUE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['issues'],
  properties: {
    issues: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['node_id', 'frame_id', 'found', 'fix', 'type', 'severity', 'note'],
        properties: {
          node_id: { type: 'string' },
          frame_id: { type: 'string' },
          found: { type: 'string' },
          fix: { type: 'string' },
          type: { type: 'string', enum: ['spelling', 'wrong_word', 'inconsistent', 'brand_name', 'placeholder', 'overflow', 'size_mismatch', 'baked_text', 'script_mismatch'] },
          severity: { type: 'string', enum: ['must_fix', 'check'] },
          note: { type: 'string' },
        },
      },
    },
  },
};

const configured = () => !!process.env.ANTHROPIC_API_KEY;

/**
 * One structured Claude call: content blocks in, JSON matching `schema` out (output_config json_schema).
 * feature: what it's for, as named in lib/ai/features.js. Returns { json, model, usage, ms, cost_usd }.
 */
async function ask({ content, schema, model = 'claude-sonnet-5-5', effort = 'medium', maxTokens = 16000, feature, what = 'check' }) {
  const client = getAnthropic(feature);
  const t0 = Date.now();
  const req = {
    model,
    max_tokens: maxTokens,
    output_config: { effort, format: { type: 'json_schema', schema } },
    messages: [{ role: 'user', content }],
  };
  let msg;
  try {
    msg = await client.beta.messages.stream({ ...req, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' }).finalMessage();
  } catch (e) {
    if (e?.status !== 400) throw e;
    msg = await client.beta.messages.stream(req).finalMessage();   // model without fallback support
  }
  if (msg.stop_reason === 'refusal') throw new Error(`Claude declined the ${what}`);
  if (msg.stop_reason === 'max_tokens') throw new Error(`The ${what} was cut off — try again`);
  const text = (msg.content || []).filter(b => b.type === 'text').map(b => b.text).join('');
  let json;
  try { json = JSON.parse(text); } catch { throw new Error('Claude returned an unreadable answer'); }
  return { json, model: msg.model || model, usage: msg.usage || {}, ms: Date.now() - t0, cost_usd: Number(claudeUsd(msg.usage, model, { servedBy: msg.model }).toFixed(5)) };
}

/**
 * images: [{ label, mime, data (base64) }] — one per frame, in the same order as the layer list.
 * Returns { issues, model, usage, ms, cost_usd }.
 */
async function checkDesign({ images, prompt, model = 'claude-sonnet-5-5' }) {
  const content = [];
  for (const img of images) {
    content.push({ type: 'text', text: img.label });
    content.push({ type: 'image', source: { type: 'base64', media_type: img.mime || 'image/jpeg', data: img.data } });
  }
  content.push({ type: 'text', text: prompt });
  const { json, ...r } = await ask({ content, schema: ISSUE_SCHEMA, model, feature: 'captain.design', what: 'design check' });
  return { issues: Array.isArray(json.issues) ? json.issues : [], ...r };
}

// Brief pre-flight: text only — issues on lines, plus every claim the brief makes (checked against the claims sheet)
const BRIEF_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['issues', 'claims'],
  properties: {
    issues: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['line_id', 'found', 'fix', 'type', 'severity', 'rule'],
        properties: {
          line_id: { type: 'string' },
          found: { type: 'string' },
          fix: { type: 'string' },
          type: { type: 'string', enum: ['spelling', 'wrong_word', 'grammar', 'inconsistent', 'brand_name', 'rule', 'placeholder', 'translation', 'lane'] },
          severity: { type: 'string', enum: ['must_fix', 'should_fix', 'info'] },
          rule: { type: 'string' },
        },
      },
    },
    claims: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['line_id', 'claim', 'in_sheet', 'on_site', 'in_article', 'note'],
        properties: {
          line_id: { type: 'string' },
          claim: { type: 'string' },
          in_sheet: { type: 'string', enum: ['yes', 'no', 'no_sheet'] },
          on_site: { type: 'string', enum: ['yes', 'no', 'no_site'] },
          in_article: { type: 'string', enum: ['yes', 'no', 'n/a'] },
          note: { type: 'string' },
        },
      },
    },
  },
};

async function checkBrief({ prompt, model = 'claude-sonnet-5-5' }) {
  const { json, ...r } = await ask({ content: [{ type: 'text', text: prompt }], schema: BRIEF_SCHEMA, model, effort: 'medium', maxTokens: 12000, feature: 'captain.brief', what: 'brief check' });
  return { issues: Array.isArray(json.issues) ? json.issues : [], claims: Array.isArray(json.claims) ? json.claims : [], ...r };
}

module.exports = { configured, ask, checkDesign, checkBrief, ISSUE_SCHEMA, BRIEF_SCHEMA };
