-- Date moves log (16 Dec 2026): every change to a production's start / end / delivery / on-air date or our deadline,
-- with who, from → to, how many days and why (Timeline → Plan mode). The API also creates it on first use
-- (backend/src/lib/tracker/planMoves.js ensure()), so this file is the record.
CREATE TABLE IF NOT EXISTS plan_moves (
  id              BIGSERIAL PRIMARY KEY,
  brand_id        TEXT,
  production_id   TEXT NOT NULL,
  production_name TEXT,
  field           TEXT NOT NULL,          -- start | end | delivery | air | deadline
  old_date        DATE,
  new_date        DATE,
  days            INTEGER,                -- new − old (null when one side is empty)
  source          TEXT NOT NULL DEFAULT 'edit',   -- plan | edit | shift
  batch           TEXT,                   -- one Plan mode "Save all"
  note            TEXT,                   -- why (Plan mode)
  user_id         TEXT,
  user_name       TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS plan_moves_brand_idx ON plan_moves (brand_id, created_at DESC);
CREATE INDEX IF NOT EXISTS plan_moves_prod_idx ON plan_moves (production_id, created_at DESC);
