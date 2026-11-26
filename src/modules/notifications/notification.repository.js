import { toNumber } from "../../shared/sql.js";

export function createNotificationRepository(db) {
  return Object.freeze({
    async insert(record) {
      const { rows } = await db.query(
        `INSERT INTO notification_logs
           (customer_id, channel, recipient, template_code, status, payload, error_message, external_msg_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         RETURNING notification_id AS id, customer_id, channel, recipient, template_code,
                   status, payload, error_message, external_msg_id, created_at`,
        [
          record.customerId ?? null,
          record.channel,
          record.recipient,
          record.templateCode,
          record.status ?? "PENDING",
          JSON.stringify(record.payload ?? {}),
          record.errorMessage ?? null,
          record.externalMsgId ?? null,
        ],
      );
      return rows[0];
    },

    async updateStatus(id, { status, errorMessage, externalMsgId }) {
      const { rows } = await db.query(
        `UPDATE notification_logs
         SET status = $2,
             error_message = COALESCE($3, error_message),
             external_msg_id = COALESCE($4, external_msg_id)
         WHERE notification_id = $1
         RETURNING notification_id AS id, status, error_message, external_msg_id`,
        [id, status, errorMessage ?? null, externalMsgId ?? null],
      );
      return rows[0] ?? null;
    },

    async listByCustomer(customerId, { limit = 20, offset = 0 } = {}) {
      const countRes = await db.query(
        `SELECT count(*) FROM notification_logs WHERE customer_id = $1`,
        [customerId],
      );
      const { rows } = await db.query(
        `SELECT notification_id AS id, customer_id, channel, recipient, template_code,
                status, payload, error_message, external_msg_id, created_at
         FROM notification_logs
         WHERE customer_id = $1
         ORDER BY created_at DESC
         LIMIT $2 OFFSET $3`,
        [customerId, limit, offset],
      );
      return { items: rows, total: toNumber(countRes.rows[0].count) };
    },
  });
}
