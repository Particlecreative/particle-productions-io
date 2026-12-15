/**
 * CP as an MCP server for Particle Brain (15 Dec 2026) — Streamable HTTP, stateless: every POST /api/brain/mcp carries one
 * JSON-RPC message (or a batch) and gets JSON back; no server-sent stream, no session. Tools are lib/brain/data.TOOLS, all
 * read-only. The key comes in the Authorization header (routes/brain.js checks it before this runs).
 *   initialize · notifications/* (202, no body) · ping · tools/list · tools/call
 */
const { TOOLS, countOf } = require('./data');

const VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05'];
const SERVER = { name: 'particle-cp', title: 'Particle CP (productions, TV commercials, brand kit, product images)', version: '1.0.0' };
const INSTRUCTIONS = [
  'Read-only access to Particle\'s Creative Production panel (CP): productions, the TV Library\'s commercials and their files, the brand kit (palette, typefaces, logos, fonts, copy rules) and product pictures.',
  'Start with `search` for plain questions ("fc commercials", "latest logo", "what are our fonts"); product short names work (fc = Face Cream, ags = Anti-Gray Serum). `list_products` lists the names.',
  'TV file links are the team\'s own Dropbox / Google Drive / Box links (people need access to them). Brand-kit and product-picture links open for anyone with the link, never expire and always open the file as it is now — they can be kept and shared. CP links (cp_url) need a CP login.',
  'There is no money here: no budgets, payments, suppliers or contracts.',
].join('\n');

const TITLES = {
  search: 'Search CP', list_products: 'List products', list_tv_commercials: 'TV commercials', list_productions: 'Productions',
  get_production: 'One production', get_brand_kit: 'Brand kit', find_brand_files: 'Brand kit files', get_product_images: 'Product images',
};

function toolList() {
  return Object.entries(TOOLS).map(([name, t]) => ({
    name, title: TITLES[name] || name, description: t.description, inputSchema: t.input,
    annotations: { title: TITLES[name] || name, readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  }));
}

const ok = (id, result) => ({ jsonrpc: '2.0', id, result });
const fail = (id, code, message) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });

/** Keep only the arguments the tool declares (types are coerced by the tool itself). Pure. */
function cleanArgs(name, args) {
  const props = TOOLS[name]?.input?.properties || {};
  const out = {};
  for (const [k, v] of Object.entries(args && typeof args === 'object' && !Array.isArray(args) ? args : {})) {
    if (k in props && (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean')) out[k] = typeof v === 'string' ? v.slice(0, 300) : v;
  }
  return out;
}

/**
 * One JSON-RPC message → the reply object, or null for a notification. ctx: { brandId, keyId, onCall({ tool, args, status, results, ms }) }.
 */
async function handle(msg, ctx) {
  if (!msg || typeof msg !== 'object' || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') return fail(msg?.id, -32600, 'Invalid Request');
  const { id, method, params = {} } = msg;
  const isNote = id === undefined || id === null;
  if (isNote) return null;   // notifications/initialized, notifications/cancelled… — nothing to answer
  switch (method) {
    case 'initialize': {
      const asked = String(params?.protocolVersion || '');
      return ok(id, {
        protocolVersion: VERSIONS.includes(asked) ? asked : VERSIONS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: SERVER,
        instructions: INSTRUCTIONS,
      });
    }
    case 'ping': return ok(id, {});
    case 'tools/list': return ok(id, { tools: toolList() });
    case 'tools/call': {
      const name = params?.name;
      if (!TOOLS[name]) return fail(id, -32602, `Unknown tool: ${String(name).slice(0, 60)}`);
      const args = cleanArgs(name, params.arguments);
      const t0 = Date.now();
      try {
        const result = await TOOLS[name].run(ctx.brandId, args, { keyId: ctx.keyId });
        ctx.onCall?.({ tool: name, args, status: 200, results: countOf(result), ms: Date.now() - t0 });
        return ok(id, { content: [{ type: 'text', text: JSON.stringify(result) }], structuredContent: result, isError: false });
      } catch (e) {
        console.warn('[brain mcp]', name, e.message);
        ctx.onCall?.({ tool: name, args, status: 500, results: null, ms: Date.now() - t0 });
        return ok(id, { content: [{ type: 'text', text: `CP couldn't answer that just now (${String(e.message).slice(0, 160)}). Try again in a minute.` }], isError: true });
      }
    }
    // Not offered: resources, prompts, completion, logging
    case 'resources/list': return ok(id, { resources: [] });
    case 'prompts/list': return ok(id, { prompts: [] });
    default: return fail(id, -32601, `Method not found: ${method.slice(0, 60)}`);
  }
}

/** The request body (one message or a batch) → { status, body } for the HTTP answer. */
async function respond(body, ctx) {
  if (Array.isArray(body)) {
    if (!body.length) return { status: 400, body: fail(null, -32600, 'Empty batch') };
    const replies = (await Promise.all(body.map(m => handle(m, ctx)))).filter(Boolean);
    return replies.length ? { status: 200, body: replies } : { status: 202, body: null };
  }
  const reply = await handle(body, ctx);
  return reply ? { status: 200, body: reply } : { status: 202, body: null };
}

module.exports = { handle, respond, toolList, cleanArgs, VERSIONS, INSTRUCTIONS };
