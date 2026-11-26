-- =====================================================================
-- 009_branch_timezone — Multi-Timezone Per Gerai Cabang (WIB, WITA, WIT)
-- =====================================================================

ALTER TABLE branches ADD COLUMN IF NOT EXISTS timezone varchar(32) NOT NULL DEFAULT 'Asia/Jakarta';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'branches_timezone_check'
  ) THEN
    ALTER TABLE branches ADD CONSTRAINT branches_timezone_check
      CHECK (timezone IN ('Asia/Jakarta', 'Asia/Makassar', 'Asia/Jayapura'));
  END IF;
END $$;

-- Data awal gerai representatif zona waktu WITA (Bali/Makassar) dan WIT (Jayapura)
INSERT INTO branches (branch_code, name, region, timezone)
VALUES 
  ('DPS01', 'RajaEmas Denpasar', 'Bali', 'Asia/Makassar'),
  ('UPG01', 'RajaEmas Makassar', 'Sulawesi Selatan', 'Asia/Makassar'),
  ('DJJ01', 'RajaEmas Jayapura', 'Papua', 'Asia/Jayapura')
ON CONFLICT (branch_code) DO UPDATE
  SET timezone = EXCLUDED.timezone,
      name = EXCLUDED.name,
      region = EXCLUDED.region;
