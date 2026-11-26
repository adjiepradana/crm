const toBranch = (row) => ({
  id: row.branch_id,
  code: row.branch_code,
  name: row.name,
  region: row.region,
  timezone: row.timezone ?? "Asia/Jakarta",
  externalId: row.external_id ?? null,
  branchNumber: row.branch_number ?? null,
  address: row.address ?? null,
  phone: row.phone ?? null,
  operationalHours: row.operational_hours ?? null,
  notes: row.notes ?? null,
  mapLink: row.map_link ?? null,
  mapEmbedUrl: row.map_embed_url ?? null,
  latitude:
    row.latitude !== null && row.latitude !== undefined
      ? Number(row.latitude)
      : null,
  longitude:
    row.longitude !== null && row.longitude !== undefined
      ? Number(row.longitude)
      : null,
  city: row.city ?? null,
  province: row.province ?? null,
  district: row.district ?? null,
  isActive: row.is_active ?? true,
  syncedAt: row.synced_at ?? null,
});

export function createBranchRepository(db) {
  return Object.freeze({
    async listActive() {
      const { rows } = await db.query(
        `SELECT branch_id, branch_code, name, region, timezone,
                external_id, branch_number, address, phone, operational_hours,
                notes, map_link, map_embed_url, latitude, longitude,
                city, province, district, is_active, synced_at
         FROM branches WHERE is_active
         ORDER BY branch_code ASC`,
      );
      return rows.map(toBranch);
    },

    async listDirectory({ province, city, q } = {}) {
      const conditions = ["is_active = true"];
      const params = [];

      if (province) {
        params.push(province);
        conditions.push(`province ILIKE $${params.length}`);
      }
      if (city) {
        params.push(city);
        conditions.push(`city ILIKE $${params.length}`);
      }
      if (q) {
        params.push(`%${q}%`);
        conditions.push(
          `(name ILIKE $${params.length} OR address ILIKE $${params.length} OR city ILIKE $${params.length})`,
        );
      }

      const whereClause = conditions.join(" AND ");
      const { rows } = await db.query(
        `SELECT branch_id, branch_code, name, region, timezone,
                external_id, branch_number, address, phone, operational_hours,
                notes, map_link, map_embed_url, latitude, longitude,
                city, province, district, is_active, synced_at
         FROM branches
         WHERE ${whereClause}
         ORDER BY sort_order ASC NULLS LAST, branch_code ASC`,
        params,
      );
      return rows.map(toBranch);
    },

    async findById(branchId) {
      const { rows } = await db.query(
        `SELECT branch_id, branch_code, name, region, timezone,
                external_id, branch_number, address, phone, operational_hours,
                notes, map_link, map_embed_url, latitude, longitude,
                city, province, district, is_active, synced_at
         FROM branches WHERE branch_id = $1`,
        [branchId],
      );
      return rows[0] ? toBranch(rows[0]) : null;
    },

    async count() {
      const { rows } = await db.query(
        "SELECT count(*)::int AS count FROM branches",
      );
      return rows[0]?.count ?? 0;
    },

    /** Locks an active branch row for the transaction (serialises slot booking). */
    async lockActive(branchId) {
      const { rowCount } = await db.query(
        "SELECT 1 FROM branches WHERE branch_id = $1 AND is_active FOR UPDATE",
        [branchId],
      );
      return rowCount === 1;
    },
  });
}
