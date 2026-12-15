# Particle CP for Particle Brain: read-only API and MCP server

Particle Brain can read Particle's Creative Production panel (CP) to answer questions like:
- "What are our fonts?"
- "Link to the latest logo"
- "Give me all Face Cream commercial files"

It covers productions, TV commercials and their files, the brand kit, and product pictures.

It **only reads**. It never sees budgets, payments, suppliers, contracts, invoices or notes.

## Key

A CP super admin makes a key in **CP → Settings → Integrations → Particle Brain**.
- The key starts with `pcp_` and is shown only once; CP keeps only a hash of it.
- Revoke it there at any time.
- Send it in a header on every request:

```
Authorization: Bearer pcp_…
```

`X-API-Key: pcp_…` also works. Keys are never accepted in the URL.

**Limits:** 120 requests a minute per key. Every request is logged, and the log is visible in the same Settings card.

## MCP (recommended)

| | |
|---|---|
| Address | `https://<cp host>/api/brain/mcp` |
| Transport | Streamable HTTP: POST JSON-RPC messages and get JSON back. There is no event stream and no session. |
| Auth | The `Authorization: Bearer pcp_…` header |
| Protocol versions | 2025-06-18, 2025-03-26, 2024-11-05 |

All tools are read-only (`readOnlyHint: true`):

| Tool | What it gives |
|---|---|
| `search` `{query, limit?}` | One search across everything. Understands plain questions and product short names (fc = Face Cream, ags = Anti-Gray Serum, a year like 2026, "latest"). Start here. |
| `list_products` | Product names, their short names, and how many productions, TV files and pictures each has |
| `list_tv_commercials` `{product?, query?, market?, on_air?, year?, limit?}` | TV Library commercials, newest first. Each has its files (Dropbox / Drive / Box links), markets, codes and on-air status. |
| `list_productions` `{product?, query?, stage?, year?, limit?}` | Productions (PRD ids): stage, type, producer, dates, links, and how many scripts and TV commercials. `stage` can be `active`. |
| `get_production` `{id}` | One production by PRD id or name, with its scripts and TV commercials |
| `get_brand_kit` `{product?, logos?}` | Palette (hex, Pantone, CMYK), typefaces and font files, logo rules, taglines, brand book, per-product fonts / colours / links, the latest logos, and copy rules |
| `find_brand_files` `{query?, product?, kind?, section?, include_working?, limit?}` | Brand-kit Dropbox files (logos, fonts, packshots, motion…), newest first. `kind=logo` returns the logos. |
| `get_product_images` `{product?, photos?}` | For each product: the transparent cut-out from the real photo, the product sheet, and brand-kit packshots / photos |

Example (curl):

```bash
curl -s https://<cp host>/api/brain/mcp \
  -H "Authorization: Bearer $CP_KEY" -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"search","arguments":{"query":"fc commercials"}}}'
```

## REST (same data)

`GET https://<cp host>/api/brain/v1` lists the endpoints.

| Endpoint | Tool |
|---|---|
| `/v1/search?q=` | search |
| `/v1/products` | list_products |
| `/v1/commercials?product=&q=&market=&on_air=&year=&limit=` | list_tv_commercials |
| `/v1/productions?product=&q=&stage=&year=&limit=` | list_productions |
| `/v1/productions/:id` | get_production |
| `/v1/brand-kit?product=` | get_brand_kit |
| `/v1/brand-files?q=&product=&kind=&section=&limit=` | find_brand_files |
| `/v1/product-images?product=` | get_product_images |

## Links in the answers

- **TV commercial files and production links** are the team's own Dropbox, Google Drive, Box or Frame.io links. Only people with access to those can open them.
- **Brand-kit files and product pictures** open for anyone who has the link. They **never expire** and always open the file **as it is now**: replace a logo in its Dropbox folder, or make a new product cut-out, and the same link shows the new one. The same file always gets the same link, so Brain can keep links and share them.
- Each of those links belongs to the key that asked for it. **Revoking the key** in CP stops all of its links at once.
- **`cp_url`** links point into CP (a production, a script) and need a CP login.
