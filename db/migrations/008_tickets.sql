-- =====================================================================
-- 008_tickets — Manajemen Tiket Layanan & Eskalasi Komplain Nasabah
-- =====================================================================

CREATE SEQUENCE IF NOT EXISTS ticket_number_seq START WITH 1001;

CREATE TABLE tickets (
  ticket_id    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_no    varchar(32) NOT NULL UNIQUE,
  customer_id  uuid NOT NULL REFERENCES customers (customer_id),
  branch_id    uuid REFERENCES branches (branch_id),
  category     varchar(32) NOT NULL
               CHECK (category IN ('TRANSACTION', 'APPRAISAL', 'SERVICE', 'GENERAL')),
  priority     varchar(16) NOT NULL DEFAULT 'MEDIUM'
               CHECK (priority IN ('LOW', 'MEDIUM', 'HIGH', 'URGENT')),
  status       varchar(16) NOT NULL DEFAULT 'OPEN'
               CHECK (status IN ('OPEN', 'IN_PROGRESS', 'ESCALATED', 'RESOLVED', 'CLOSED')),
  subject      varchar(200) NOT NULL,
  description  text,
  assigned_to  uuid REFERENCES users (user_id),
  sla_hours    integer NOT NULL DEFAULT 24 CHECK (sla_hours > 0),
  sla_due_at   timestamptz NOT NULL,
  resolved_at  timestamptz,
  created_by   uuid REFERENCES users (user_id),
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX tickets_customer_idx ON tickets (customer_id, created_at DESC);
CREATE INDEX tickets_branch_idx   ON tickets (branch_id, status, sla_due_at);
CREATE INDEX tickets_status_sla_idx ON tickets (status, sla_due_at);

CREATE TRIGGER tickets_touch BEFORE UPDATE ON tickets
  FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- ---------------------------------------------------------------------
-- ticket_messages — pesan / kronologi penanganan dalam tiket
-- ---------------------------------------------------------------------
CREATE TABLE ticket_messages (
  message_id  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id   uuid NOT NULL REFERENCES tickets (ticket_id) ON DELETE CASCADE,
  sender_id   uuid REFERENCES users (user_id),
  sender_type varchar(16) NOT NULL DEFAULT 'STAFF'
              CHECK (sender_type IN ('STAFF', 'CUSTOMER', 'SYSTEM')),
  message     text NOT NULL,
  is_internal boolean NOT NULL DEFAULT false,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX ticket_messages_idx ON ticket_messages (ticket_id, created_at ASC);
