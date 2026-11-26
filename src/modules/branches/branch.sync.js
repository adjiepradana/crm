/**
 * Branch Synchronizer Service — Raja Emas Indonesia (REI)
 * Menarik (pull) dan menyinkronkan direktori seluruh gerai cabang resmi
 * dari API eksternal (https://rei-api.rajaemas.dev/api/branches.php).
 */

const DEFAULT_API_URL =
  process.env.REI_BRANCH_API_URL ||
  "https://rei-api.rajaemas.dev/api/branches.php";
const DEFAULT_API_KEY =
  process.env.REI_BRANCH_API_KEY ||
  "0645cb9950aee29c4658d67a94b56ebbd63379315c091407f1ad69e6c52cc0bc";

/**
 * Memetakan zona waktu otomatis berdasarkan provinsi dan kota di Indonesia.
 * - WIT  (Asia/Jayapura): Papua, Maluku
 * - WITA (Asia/Makassar): Bali, NTB, NTT, Sulawesi, Kalsel, Kaltim, Kaltara
 * - WIB  (Asia/Jakarta):  Jawa, Sumatera, Kalbar, Kalteng
 */
export function inferTimezone(province, city) {
  const text = `${province ?? ""} ${city ?? ""}`.toLowerCase();

  // WIT
  if (/maluku|papua/i.test(text)) {
    return "Asia/Jayapura";
  }

  // WITA
  if (
    /bali|nusa tenggara|sulawesi|gorontalo|kalimantan selatan|kalimantan timur|kalimantan utara/i.test(
      text,
    )
  ) {
    return "Asia/Makassar";
  }

  // Default WIB
  return "Asia/Jakarta";
}

/**
 * Mengambil seluruh data cabang dari API eksternal melalui paginasi terkelola.
 */
export async function fetchAllBranchesFromApi({
  apiUrl = DEFAULT_API_URL,
  apiKey = DEFAULT_API_KEY,
  pageSize = 50,
  logger = null,
} = {}) {
  const allBranches = [];
  let offset = 0;
  let hasMore = true;
  let page = 1;

  while (hasMore) {
    const url = new URL(apiUrl);
    url.searchParams.set("limit", String(pageSize));
    url.searchParams.set("offset", String(offset));

    logger?.info?.("branch.sync.fetch_page", { page, offset, pageSize });

    const res = await fetch(url.toString(), {
      method: "GET",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: "application/json",
        "User-Agent": "RajaEmas-CRM/1.0",
      },
      signal: AbortSignal.timeout(20000),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      throw new Error(
        `Gagal memanggil API Cabang (${res.status} ${res.statusText}): ${errText}`,
      );
    }

    const payload = await res.json();
    if (!payload.success || !Array.isArray(payload.data)) {
      throw new Error(
        payload.message ||
          "Respon API cabang tidak sesuai format yang diharapkan",
      );
    }

    allBranches.push(...payload.data);

    const pagination = payload.pagination || {};
    const count = payload.data.length;
    const total = pagination.total ?? allBranches.length;

    offset += count;
    hasMore = pagination.has_more ?? (count === pageSize && offset < total);
    page += 1;

    // Safety guard batas maksimum paginasi
    if (page > 50 || count === 0) break;
  }

  return allBranches;
}

/**
 * Menyinkronkan seluruh cabang hasil fetch ke dalam database PostgreSQL.
 */
export async function syncBranches({
  db,
  apiUrl = DEFAULT_API_URL,
  apiKey = DEFAULT_API_KEY,
  logger = null,
}) {
  const startedAt = Date.now();
  logger?.info?.("branch.sync.started", { apiUrl });

  const apiBranches = await fetchAllBranchesFromApi({
    apiUrl,
    apiKey,
    logger,
  });

  let insertedCount = 0;
  let updatedCount = 0;
  const now = new Date();

  for (const item of apiBranches) {
    const branchNumber = Number(item.branch_number || item.sort_order || 0);
    const branchCode = `REI-${String(branchNumber).padStart(3, "0")}`;
    const timezone = inferTimezone(item.province, item.city);
    const isActive = item.status !== "closed";

    const query = `
      INSERT INTO branches (
        external_id, branch_number, branch_code, name, region, address, phone,
        operational_hours, notes, map_link, map_embed_url, latitude, longitude,
        city, province, district, sort_order, timezone, is_active, synced_at
      ) VALUES (
        $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20
      )
      ON CONFLICT (external_id) DO UPDATE SET
        branch_number    = EXCLUDED.branch_number,
        branch_code      = EXCLUDED.branch_code,
        name             = EXCLUDED.name,
        region           = EXCLUDED.region,
        address          = EXCLUDED.address,
        phone            = EXCLUDED.phone,
        operational_hours = EXCLUDED.operational_hours,
        notes            = EXCLUDED.notes,
        map_link         = EXCLUDED.map_link,
        map_embed_url    = EXCLUDED.map_embed_url,
        latitude         = EXCLUDED.latitude,
        longitude        = EXCLUDED.longitude,
        city             = EXCLUDED.city,
        province         = EXCLUDED.province,
        district         = EXCLUDED.district,
        sort_order       = EXCLUDED.sort_order,
        timezone         = EXCLUDED.timezone,
        is_active        = EXCLUDED.is_active,
        synced_at        = EXCLUDED.synced_at
      RETURNING (xmax = 0) AS is_inserted;
    `;

    const values = [
      item.id,
      branchNumber,
      branchCode,
      item.title,
      item.province || item.city || "Indonesia",
      item.address || null,
      item.phone || null,
      item.hours || null,
      item.notes || null,
      item.map_link || null,
      item.map_embed_url || null,
      item.latitude !== null && item.latitude !== undefined
        ? Number(item.latitude)
        : null,
      item.longitude !== null && item.longitude !== undefined
        ? Number(item.longitude)
        : null,
      item.city || null,
      item.province || null,
      item.district || null,
      item.sort_order !== null && item.sort_order !== undefined
        ? Number(item.sort_order)
        : branchNumber,
      timezone,
      isActive,
      now,
    ];

    const result = await db.query(query, values);
    if (result.rows[0]?.is_inserted) {
      insertedCount += 1;
    } else {
      updatedCount += 1;
    }
  }

  const durationMs = Date.now() - startedAt;
  const summary = {
    totalFetched: apiBranches.length,
    inserted: insertedCount,
    updated: updatedCount,
    durationMs,
    syncedAt: now.toISOString(),
  };

  logger?.info?.("branch.sync.completed", summary);
  return summary;
}
