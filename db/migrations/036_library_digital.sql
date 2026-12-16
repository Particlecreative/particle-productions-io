-- 036_library_digital.sql — The Library ↔ digital versions (16 Dec 2026). Additive.
-- The API also creates this on first use (backend/src/lib/libraryDigital.js ensure()); kept here as the record.
-- Each "Digital Versions" ticket on the Monday Video Projects board: its Dropbox / Frame.io links and the commercial(s) it belongs to.
-- Its videos are library_items rows (category 'digital', source 'monday', specs.ticket = the Monday item id, specs.for_groups = the commercials).
CREATE TABLE IF NOT EXISTS library_digital (
  monday_item_id    TEXT PRIMARY KEY,
  brand_id          TEXT NOT NULL,
  name              TEXT NOT NULL,
  product           TEXT,
  status            TEXT,
  sizes             TEXT,
  monday_url        TEXT,
  folder_url        TEXT,
  frame_url         TEXT,
  ticket_created_at TIMESTAMPTZ,
  ticket_updated_at TIMESTAMPTZ,
  match             JSONB NOT NULL DEFAULT '{}',   -- { groups: [commercial keys], production_id, why, suggestions }
  locked            BOOLEAN NOT NULL DEFAULT FALSE, -- linked by hand: the sync never moves it
  locked_by         TEXT,
  listed_at         TIMESTAMPTZ,
  files             INTEGER,
  error             TEXT,
  seen_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE library_items DROP CONSTRAINT IF EXISTS library_items_source_check;
ALTER TABLE library_items ADD CONSTRAINT library_items_source_check CHECK (source IN ('cp', 'sheet', 'monday'));
