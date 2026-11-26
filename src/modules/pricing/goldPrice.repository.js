import { toNumber } from "../../shared/sql.js";

export function createGoldPriceRepository(db) {
  function mapRow(row) {
    if (!row) return null;
    return {
      id: row.price_id,
      source: row.source,
      buyPrice: toNumber(row.buy_price),
      buybackPrice: toNumber(row.buyback_price),
      notes: row.notes,
      effectiveAt: row.effective_at,
      createdBy: row.created_by,
      createdAt: row.created_at,
    };
  }

  return Object.freeze({
    async insert(record) {
      const { rows } = await db.query(
        `INSERT INTO gold_price_histories
           (source, buy_price, buyback_price, notes, effective_at, created_by)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING price_id, source, buy_price, buyback_price, notes, effective_at, created_by, created_at`,
        [
          record.source ?? "ANTAM",
          record.buyPrice,
          record.buybackPrice,
          record.notes ?? null,
          record.effectiveAt ?? new Date(),
          record.createdBy ?? null,
        ],
      );
      return mapRow(rows[0]);
    },

    async getLatest(source = "ANTAM") {
      const { rows } = await db.query(
        `SELECT price_id, source, buy_price, buyback_price, notes, effective_at, created_by, created_at
         FROM gold_price_histories
         WHERE source = $1
         ORDER BY effective_at DESC
         LIMIT 1`,
        [source],
      );
      return mapRow(rows[0]);
    },

    async listHistory({ source = "ANTAM", limit = 20, offset = 0 } = {}) {
      const countRes = await db.query(
        `SELECT count(*) FROM gold_price_histories WHERE source = $1`,
        [source],
      );
      const { rows } = await db.query(
        `SELECT price_id, source, buy_price, buyback_price, notes, effective_at, created_by, created_at
         FROM gold_price_histories
         WHERE source = $1
         ORDER BY effective_at DESC
         LIMIT $2 OFFSET $3`,
        [source, limit, offset],
      );
      return {
        items: rows.map(mapRow),
        total: toNumber(countRes.rows[0].count),
      };
    },
  });
}
