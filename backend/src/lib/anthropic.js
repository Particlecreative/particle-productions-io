/**
 * The one door to Claude. getAnthropic('medium.brief') gives a client that checks CP's monthly AI limit before every call and counts
 * what the call cost after it (lib/ai/meter.js; the names are in lib/ai/features.js).
 * nginx cuts requests at 120s, so the SDK's own timeout stays below that.
 */
const meter = require('./ai/meter');

const clients = new Map();
function sdk({ timeout = 105000, maxRetries = 1 } = {}) {
  if (!process.env.ANTHROPIC_API_KEY) throw new Error('ANTHROPIC_API_KEY not configured');
  const key = `${timeout}/${maxRetries}`;
  if (!clients.has(key)) {
    const Anthropic = require('@anthropic-ai/sdk');
    clients.set(key, new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, timeout, maxRetries }));
  }
  return clients.get(key);
}

/** The same calls, counted. stream() starts when finalMessage() is asked for, after the limit check. */
function counted(messages, feature) {
  return {
    async create(body, options) {
      await meter.gate(feature);
      const msg = await messages.create(body, options);
      await meter.claude(msg, { feature, asked: body.model });
      return msg;
    },
    stream: (body, options) => ({
      async finalMessage() {
        await meter.gate(feature);
        const stream = messages.stream(body, options);
        try {
          const msg = await stream.finalMessage();
          await meter.claude(msg, { feature, asked: body.model });
          return msg;
        } catch (e) {
          await meter.claude(stream.currentMessage, { feature, asked: body.model, ok: false });   // cut off half way: what was read is still paid
          throw e;
        }
      },
    }),
  };
}

function getAnthropic(feature, options) {
  const c = sdk(options);
  const { batches } = c.messages;
  return {
    messages: { ...counted(c.messages, feature), batches: {
      create: async (body) => { await meter.gate(feature); return batches.create(body); },
      retrieve: (id) => batches.retrieve(id),
      results: (id) => batches.results(id),   // whoever collects a batch counts it: meter.claude(msg, { batch: true, ref })
    } },
    beta: { messages: counted(c.beta.messages, feature) },
  };
}

module.exports = { getAnthropic, counted };
