/**
 * What AI costs: the one price list (31 Dec 2026). USD per 1M tokens, read on 31 Dec 2026 from the official pages:
 *   Claude      https://platform.claude.com/docs/en/about-claude/pricing
 *   Gemini      https://ai.google.dev/gemini-api/docs/pricing
 *   ElevenLabs  https://elevenlabs.io/pricing/api (USD per 1,000 characters)
 * Higgsfield runs on credits; Tomer's price per credit is in lib/finance/aiCredits.js.
 * cache: [read, kept 5 minutes, kept an hour]. A price that changes on a date has several entries, newest last.
 */
const { DEFAULT_PRICE: CREDIT_USD } = require('../finance/aiCredits');

const opus55 = { in: 4, out: 20, cache: [0.2, 5, 8] };
const sonnet55 = { in: 2, out: 10, cache: [0.1, 2.5, 4] };
const CLAUDE = {
  'claude-opus-5-6': opus55, 'claude-opus-5-5': opus55,
  'claude-opus-5': { in: 5, out: 25, cache: [0.5, 6.25, 10] },
  'claude-sonnet-5-6': sonnet55, 'claude-sonnet-5-5': sonnet55,
  'claude-sonnet-4-6': { in: 3, out: 15, cache: [0.3, 3.75, 6] },
  // a prompt over 100,000 tokens costs more, all of it
  'claude-haiku-5-5': { in: 0.1, out: 0.5, cache: [0.01, 0.125, 0.2], long: { over: 100000, in: 0.5, out: 2.5, cache: [0.05, 0.625, 1] } },
};
const GEMINI = {
  'gemini-3.8-flash': [{ from: '2000-01-01', in: 0.75, out: 3.75, cache: 0.075 }, { from: '2027-01-01', in: 1.5, out: 7.5, cache: 0.15 }],
  'gemini-3.1-pro-preview': [{ from: '2000-01-01', in: 2, out: 12, cache: 0.2, long: { over: 200000, in: 4, out: 18, cache: 0.4 } }],
  'gemini-3-flash-preview': [{ from: '2000-01-01', in: 0.5, out: 3, cache: 0.05 }],
  // no longer on Google's price page (31 Dec 2026) but still answers: counted at today's price of its successor
  'gemini-2.5-flash': [{ from: '2000-01-01', in: 0.75, out: 3.75, cache: 0.075 }, { from: '2027-01-01', in: 1.5, out: 7.5, cache: 0.15 }],
};
const VOICE_PER_1K = { eleven_turbo_v2_5: 0.04, eleven_flash_v2_5: 0.04, eleven_multilingual_v2: 0.08, eleven_v3: 0.08 };

const num = (v) => Number(v) || 0;
const day = (at) => new Date(at || Date.now()).toISOString().slice(0, 10);

/** A model we have no price for yet counts as the dearest of its family, so a new one is never free. */
function claudePrice(model) {
  const id = String(model || '').replace(/-20\d{6}$/, '');
  return CLAUDE[id] || (/haiku/.test(id) ? CLAUDE['claude-haiku-5-5'].long : /sonnet/.test(id) ? CLAUDE['claude-sonnet-4-6'] : CLAUDE['claude-opus-5']);
}

/** One attempt's tokens → USD. */
function claudeAttempt(u, model, batch) {
  let p = claudePrice(model);
  const read = num(u.cache_read_input_tokens), wrote = num(u.cache_creation_input_tokens), hour = Math.min(wrote, num(u.cache_creation?.ephemeral_1h_input_tokens));
  if (p.long && num(u.input_tokens) + read + wrote > p.long.over) p = p.long;
  const usd = (num(u.input_tokens) * p.in + read * p.cache[0] + (wrote - hour) * p.cache[1] + hour * p.cache[2] + num(u.output_tokens) * p.out) / 1e6;
  return batch ? usd / 2 : usd;
}

/** A Claude answer's usage → USD. When a backup model finished the answer, every attempt is in usage.iterations and is paid. (pure) */
function claudeUsd(usage, model, { batch = false, servedBy = null } = {}) {
  const u = usage || {};
  const tries = Array.isArray(u.iterations) ? u.iterations.filter(i => i && (i.input_tokens != null || i.output_tokens != null)) : [];
  if (tries.length < 2) return claudeAttempt(u, servedBy || model, batch);
  return tries.reduce((sum, i) => sum + claudeAttempt(i, i.model || (i.type === 'fallback_message' ? servedBy : model) || model, batch), 0);
}

/** Gemini's usageMetadata → USD at the price of that day (thinking is paid as output). (pure) */
function geminiUsd(usage, model, at) {
  const u = usage || {};
  const list = GEMINI[model] || GEMINI['gemini-3.1-pro-preview'];
  let p = list.filter(x => x.from <= day(at)).pop() || list[0];
  if (p.long && num(u.promptTokenCount) > p.long.over) p = p.long;
  const cached = Math.min(num(u.cachedContentTokenCount), num(u.promptTokenCount));
  return ((num(u.promptTokenCount) - cached) * p.in + cached * p.cache + (num(u.candidatesTokenCount) + num(u.thoughtsTokenCount)) * p.out) / 1e6;
}

const voiceUsd = (characters, model) => (num(characters) / 1000) * (VOICE_PER_1K[model] ?? 0.08);
const creditsUsd = (credits) => num(credits) * CREDIT_USD;

module.exports = { claudeUsd, geminiUsd, voiceUsd, creditsUsd, CREDIT_USD, CLAUDE, GEMINI };
