/**
 * SWIPE 🃏 — its Postgres tables (swipe_*), created on first use (additive only, like the HR tables): no migration step
 * at deploy. Spec §7, plus swipe_crawls (one row per learner run) and swipe_jobs (its own queue, so the swipe-worker
 * never picks up the Captain's jobs).
 */
const db = require('../../db');

const SQL = `
CREATE TABLE IF NOT EXISTS swipe_settings (
  id          INT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  config      JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by  TEXT
);
CREATE TABLE IF NOT EXISTS swipe_files (
  file_key          TEXT PRIMARY KEY,
  name              TEXT,
  role              TEXT NOT NULL,                 -- products | holidays
  year              INT,
  active_from       DATE,
  active_to         DATE,
  rehearsal_target  BOOLEAN NOT NULL DEFAULT false, -- a full editable duplicate registered for dress rehearsals
  last_modified     TEXT,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE swipe_files ADD COLUMN IF NOT EXISTS lane TEXT NOT NULL DEFAULT 'Particle';  -- Particle | GT | SFY | WAC
CREATE TABLE IF NOT EXISTS swipe_crawls (
  version      SERIAL PRIMARY KEY,
  status       TEXT NOT NULL DEFAULT 'running',     -- running | done | failed
  started_by   TEXT,
  started_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  finished_at  TIMESTAMPTZ,
  files        JSONB,                               -- per file: name, lastModified, pages, sections
  diff         JSONB,                               -- vs the previous good crawl
  unparsed     JSONB,                               -- section names that don't fit the grammar
  error        TEXT
);
CREATE TABLE IF NOT EXISTS swipe_structure (
  id          SERIAL PRIMARY KEY,
  version     INT NOT NULL,
  file_key    TEXT NOT NULL,
  page_id     TEXT NOT NULL,
  page_name   TEXT,
  label       TEXT,                                 -- "Face Cream" (the page name without the ↪ indent)
  grp         TEXT,                                 -- "🧴 Single Products"
  position    INT,
  grid        JSONB,                                -- measured: padding, pitch, rows, gap, header gap, sizes
  grammar     JSONB,                                -- habits: channel case, frame creator, separator, V digits, shapes
  nodes       JSONB,                                -- top-level nodes: id, type, name, x, y, w, h (the mini-map)
  sections    INT NOT NULL DEFAULT 0,
  crawled_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (version, file_key, page_id)
);
CREATE INDEX IF NOT EXISTS swipe_structure_v ON swipe_structure (version, file_key);
CREATE TABLE IF NOT EXISTS swipe_aliases (
  alias       TEXT PRIMARY KEY,                     -- as written in Monday or Figma
  canonical   TEXT NOT NULL,                        -- the page label it means
  file_key    TEXT,
  page_id     TEXT,
  source      TEXT,                                 -- learned | monday | admin
  locked      BOOLEAN NOT NULL DEFAULT false,       -- an admin's edit: the learner never overwrites it
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS swipe_creators (
  figma_name        TEXT PRIMARY KEY,               -- DAN, Kerry — how that person's sections are signed
  monday_person_id  TEXT,
  person_name       TEXT,
  seen              INT NOT NULL DEFAULT 0,
  locked            BOOLEAN NOT NULL DEFAULT false,
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS swipe_rules (
  id           SERIAL PRIMARY KEY,
  priority     INT NOT NULL DEFAULT 100,
  match        JSONB NOT NULL,                      -- { product } | { campaign } | { text } | { item_id }
  target_file  TEXT NOT NULL,
  target_page  TEXT NOT NULL,
  target_label TEXT,
  pinned       BOOLEAN NOT NULL DEFAULT true,
  note         TEXT,
  created_by   TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS swipe_runs (
  id              SERIAL PRIMARY KEY,
  monday_item_id  TEXT NOT NULL,
  mode            TEXT NOT NULL,                    -- rehearsal | on_air
  started_by      TEXT,
  status          TEXT NOT NULL DEFAULT 'QUEUED',   -- QUEUED READING DEALING BUILDING CHECKING DONE SENT FAILED PAUSED
  ticket          JSONB,
  target          JSONB,
  steps           JSONB NOT NULL DEFAULT '[]'::jsonb,
  credits         JSONB NOT NULL DEFAULT '{}'::jsonb,
  result          JSONB,
  error           TEXT,
  pause_requested BOOLEAN NOT NULL DEFAULT false,
  started_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ended_at        TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS swipe_runs_item ON swipe_runs (monday_item_id, started_at DESC);
CREATE TABLE IF NOT EXISTS swipe_concepts (
  id           SERIAL PRIMARY KEY,
  run_id       INT NOT NULL REFERENCES swipe_runs(id) ON DELETE CASCADE,
  position     INT NOT NULL DEFAULT 0,
  archetype    TEXT,
  headline     TEXT,
  card         JSONB,
  decision     TEXT,                                -- ship | kill | remix (null = still in the deck)
  kill_reason  TEXT,
  decided_by   TEXT,
  decided_at   TIMESTAMPTZ
);
CREATE TABLE IF NOT EXISTS swipe_placements (
  id               SERIAL PRIMARY KEY,
  run_id           INT,
  monday_item_id   TEXT NOT NULL,
  mode             TEXT NOT NULL,
  file_key         TEXT NOT NULL,
  page_id          TEXT NOT NULL,
  section_node_id  TEXT,
  frame_node_ids   TEXT[],
  bounds           JSONB,
  name             TEXT,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (monday_item_id, mode, file_key)
);
CREATE TABLE IF NOT EXISTS swipe_corrections (
  id              SERIAL PRIMARY KEY,
  placement_id    INT,
  monday_item_id  TEXT,
  kind            TEXT NOT NULL,                    -- move | rename | page
  before          JSONB,
  after           JSONB,
  source          TEXT,                             -- admin (Swipe screen) | figma (seen by the crawl)
  seen_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  by_user         TEXT
);
CREATE TABLE IF NOT EXISTS swipe_switch_log (
  id          SERIAL PRIMARY KEY,
  from_mode   TEXT,
  to_mode     TEXT NOT NULL,
  admin_id    TEXT,
  admin_name  TEXT,
  reason      TEXT,
  at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS swipe_snapshots (
  id                    SERIAL PRIMARY KEY,
  source_file_key       TEXT NOT NULL,
  source_page_id        TEXT NOT NULL,
  test_page_id          TEXT,
  source_last_modified  TEXT,
  section_map           JSONB,
  copied_at             TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (source_file_key, source_page_id)
);
CREATE TABLE IF NOT EXISTS swipe_images (
  id          SERIAL PRIMARY KEY,
  run_id      INT,
  concept_id  INT,
  prompt      TEXT,
  mime        TEXT NOT NULL DEFAULT 'image/jpeg',
  bytes       BYTEA NOT NULL,
  source      TEXT NOT NULL DEFAULT 'higgsfield',
  created_by  TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS swipe_images_run ON swipe_images (run_id);
CREATE TABLE IF NOT EXISTS swipe_refs (
  id              SERIAL PRIMARY KEY,
  monday_item_id  TEXT NOT NULL,
  kind            TEXT NOT NULL,                    -- upload | upspring | url
  name            TEXT,
  mime            TEXT,
  bytes           BYTEA,
  url             TEXT,
  upspring_id     TEXT,
  created_by      TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS swipe_refs_item ON swipe_refs (monday_item_id);
CREATE TABLE IF NOT EXISTS swipe_jobs (
  id            SERIAL PRIMARY KEY,
  kind          TEXT NOT NULL,
  payload       JSONB NOT NULL DEFAULT '{}'::jsonb,
  status        TEXT NOT NULL DEFAULT 'queued',     -- queued | running | done | failed
  dedupe_key    TEXT,
  attempts      INT NOT NULL DEFAULT 0,
  max_attempts  INT NOT NULL DEFAULT 2,
  run_after     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  locked_at     TIMESTAMPTZ,
  locked_by     TEXT,
  result        JSONB,
  last_error    TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  finished_at   TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS swipe_jobs_dedupe ON swipe_jobs (dedupe_key) WHERE status IN ('queued', 'running') AND dedupe_key IS NOT NULL;
-- the picture engines Higgsfield offers (refreshed daily from its catalog, with each one's price per 9:16 picture)
CREATE TABLE IF NOT EXISTS swipe_engines (
  id          TEXT PRIMARY KEY,                    -- Higgsfield model id (nano_banana_pro, gpt_image_2_6 …)
  name        TEXT NOT NULL,
  provider    TEXT,
  info        JSONB NOT NULL DEFAULT '{}'::jsonb,  -- description, tags, purpose, params, ref role/max, aspect ratios
  credits     NUMERIC,                             -- per 9:16 picture at its default settings
  available   BOOLEAN NOT NULL DEFAULT TRUE,
  first_seen  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
-- how each product really looks: its product sheet (Dropbox) + Higgsfield product elements (Tomer, 1 Dec 2026)
CREATE TABLE IF NOT EXISTS swipe_products (
  key         TEXT PRIMARY KEY,                    -- normalised product name (facecream)
  label       TEXT NOT NULL,
  sheet       JSONB,                               -- { path, rev, name, size } in the product-sheets folder
  sheet_jpeg  BYTEA,                               -- the sheet, ≤2048 px JPEG (what the engines get)
  elements    JSONB NOT NULL DEFAULT '[]'::jsonb,  -- Higgsfield prop elements that look like this product
  element_id  TEXT,                                -- the one Swipe uses ('' = none, NULL = automatic)
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
-- the new Swipe (13 Dec 2026): drafts runs (photo + measured layout) and one cut-out per product
ALTER TABLE swipe_runs ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'deal';   -- deal (the old cards) | drafts
ALTER TABLE swipe_products ADD COLUMN IF NOT EXISTS cutout_id INT;                  -- swipe_images id (source 'cutout', a PNG)
ALTER TABLE swipe_products ADD COLUMN IF NOT EXISTS cutout_meta JSONB;              -- { status, w, h, at, by, error }
CREATE TABLE IF NOT EXISTS swipe_element_thumbs (
  id     TEXT PRIMARY KEY,
  mime   TEXT NOT NULL,
  bytes  BYTEA NOT NULL
);
`;

// The two 2026 MEDIA files the audit read (30 Nov 2026). More are registered in the backpanel (Files & routing).
// The lane files (Tomer, 30 Nov 2026) share one layout: 🧴 PRODUCTS › ↪ product pages; seasonal ads sit on the product page.
const SEED_FILES = [
  { file_key: 'LKvGdgYJ7LT5UHqa69i6Uy', name: 'MEDIA-Products-2026', role: 'products', year: 2026, lane: 'Particle' },
  { file_key: 'yr9hN9LC0enNvAYEktPk2L', name: 'MEDIA-Holidays-2026', role: 'holidays', year: 2026, lane: 'Particle' },
  { file_key: 'gUM75a0bdBgJDc76oSbevm', name: 'MEDIA-GT-2026', role: 'products', year: 2026, lane: 'GT' },
  { file_key: 'REyFvzgAK3tEAtFnD1tjWH', name: 'SCIENCE4U-2026', role: 'products', year: 2026, lane: 'SFY' },
  { file_key: 'ccS9qNHa6I7pJ8ep3FEZGU', name: 'WE-ARE-COLOGNES-2026', role: 'products', year: 2026, lane: 'WAC' },
];

let ready = null;
function ensure() {
  if (!ready) {
    ready = (async () => {
      await db.query(SQL);
      for (const f of SEED_FILES) {
        await db.query('INSERT INTO swipe_files (file_key, name, role, year, lane) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (file_key) DO NOTHING', [f.file_key, f.name, f.role, f.year, f.lane]);
      }
      await db.query(`INSERT INTO swipe_settings (id, config) VALUES (1, '{}'::jsonb) ON CONFLICT (id) DO NOTHING`);
    })().catch((e) => { ready = null; throw e; });
  }
  return ready;
}

module.exports = { ensure, SEED_FILES };
