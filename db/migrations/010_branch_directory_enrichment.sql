-- =====================================================================
-- 010_branch_directory_enrichment — Sinkronisasi direktori cabang REI
-- Menyimpan detail alamat, jam operasional, koordinat peta, kontak WA,
-- dan metadata sinkronisasi dari API resmi Raja Emas Indonesia (REI).
-- =====================================================================

ALTER TABLE branches
  ADD COLUMN IF NOT EXISTS external_id        integer UNIQUE,
  ADD COLUMN IF NOT EXISTS branch_number      integer,
  ADD COLUMN IF NOT EXISTS address            text,
  ADD COLUMN IF NOT EXISTS phone              varchar(64),
  ADD COLUMN IF NOT EXISTS operational_hours  varchar(120),
  ADD COLUMN IF NOT EXISTS notes              varchar(200),
  ADD COLUMN IF NOT EXISTS map_link           text,
  ADD COLUMN IF NOT EXISTS map_embed_url      text,
  ADD COLUMN IF NOT EXISTS latitude           numeric(10, 7),
  ADD COLUMN IF NOT EXISTS longitude          numeric(10, 7),
  ADD COLUMN IF NOT EXISTS city               varchar(100),
  ADD COLUMN IF NOT EXISTS province           varchar(100),
  ADD COLUMN IF NOT EXISTS district           varchar(100),
  ADD COLUMN IF NOT EXISTS sort_order         integer,
  ADD COLUMN IF NOT EXISTS synced_at          timestamptz;

CREATE INDEX IF NOT EXISTS branches_external_id_idx ON branches (external_id);
CREATE INDEX IF NOT EXISTS branches_city_province_idx ON branches (province, city);
