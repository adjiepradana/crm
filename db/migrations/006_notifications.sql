-- =====================================================================
-- 006_notifications — Log dan status pengiriman notifikasi keluar (Outbound)
-- =====================================================================

CREATE TABLE notification_logs (
  notification_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id     uuid REFERENCES customers (customer_id) ON DELETE SET NULL,
  channel         varchar(16) NOT NULL CHECK (channel IN ('WHATSAPP', 'EMAIL', 'SMS')),
  recipient       varchar(160) NOT NULL,
  template_code   varchar(64) NOT NULL,
  status          varchar(16) NOT NULL DEFAULT 'PENDING'
                  CHECK (status IN ('PENDING', 'SENT', 'FAILED')),
  payload         jsonb NOT NULL DEFAULT '{}'::jsonb,
  error_message   text,
  external_msg_id varchar(128),
  created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX notification_customer_idx ON notification_logs (customer_id, created_at DESC);
CREATE INDEX notification_status_idx   ON notification_logs (status, created_at DESC);
