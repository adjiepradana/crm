-- =====================================================================
-- 011_shipments — Manajemen Pengiriman Logistik & Pelacakan Resi JNE
-- =====================================================================

CREATE SEQUENCE IF NOT EXISTS shipment_number_seq START WITH 1001;

CREATE TABLE shipments (
  shipment_id       uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shipment_no       varchar(32)   NOT NULL UNIQUE,
  transaction_id    uuid REFERENCES gold_transactions (transaction_id),
  customer_id       uuid          NOT NULL REFERENCES customers (customer_id),
  branch_id         uuid REFERENCES branches (branch_id),
  courier_code      varchar(16)   NOT NULL DEFAULT 'jne',
  service_code      varchar(32)   NOT NULL DEFAULT 'CTC23',
  quote_id          varchar(128),
  order_id_ext      varchar(64)   UNIQUE,
  waybill_number    varchar(64)   UNIQUE,
  recipient_name    varchar(120)  NOT NULL,
  recipient_phone   varchar(32)   NOT NULL,
  recipient_address text          NOT NULL,
  origin_district   varchar(16)   NOT NULL DEFAULT '317305',
  dest_district     varchar(16)   NOT NULL,
  product_name      varchar(200)  NOT NULL DEFAULT 'Logam Mulia Emas',
  product_price     numeric(16,2) NOT NULL DEFAULT 0 CHECK (product_price >= 0),
  weight_gram       numeric(10,3) NOT NULL DEFAULT 1000 CHECK (weight_gram > 0),
  shipping_cost     numeric(16,2) NOT NULL DEFAULT 0 CHECK (shipping_cost >= 0),
  etd               varchar(32),
  status            varchar(32)   NOT NULL DEFAULT 'PREPARING'
                    CHECK (status IN ('PREPARING', 'DISPATCHED', 'IN_TRANSIT', 'DELIVERED', 'RETURNED', 'FAILED', 'CANCELLED')),
  last_manifest     jsonb         NOT NULL DEFAULT '[]'::jsonb,
  latest_checkpoint varchar(255),
  shipped_at        timestamptz,
  delivered_at      timestamptz,
  created_by        uuid REFERENCES users (user_id),
  created_at        timestamptz   NOT NULL DEFAULT now(),
  updated_at        timestamptz   NOT NULL DEFAULT now()
);

CREATE INDEX shipments_waybill_idx  ON shipments (waybill_number);
CREATE INDEX shipments_customer_idx ON shipments (customer_id, created_at DESC);
CREATE INDEX shipments_branch_idx   ON shipments (branch_id, created_at DESC);
CREATE INDEX shipments_status_idx   ON shipments (status, created_at DESC);
CREATE INDEX shipments_order_ext_idx ON shipments (order_id_ext);

CREATE TRIGGER shipments_touch BEFORE UPDATE ON shipments
  FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
