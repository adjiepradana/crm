-- =====================================================================
-- 007_gold_pricing — Harga acuan emas harian (Daily Reference Spot Price)
-- =====================================================================

CREATE TABLE gold_price_histories (
  price_id      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source        varchar(32) NOT NULL DEFAULT 'ANTAM', -- ANTAM, SPOT_IDR, UBS
  buy_price     numeric(16,2) NOT NULL CHECK (buy_price > 0),
  buyback_price numeric(16,2) NOT NULL CHECK (buyback_price > 0),
  notes         varchar(200),
  effective_at  timestamptz NOT NULL DEFAULT now(),
  created_by    uuid REFERENCES users (user_id),
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX gold_price_source_idx ON gold_price_histories (source, effective_at DESC);

-- Masukkan harga dasar awal (baseline) 24K: Jual Rp1.550.000/g, Buyback Rp1.450.000/g
INSERT INTO gold_price_histories (source, buy_price, buyback_price, notes, effective_at)
VALUES ('ANTAM', 1550000.00, 1450000.00, 'Baseline reference gold spot price', now());
