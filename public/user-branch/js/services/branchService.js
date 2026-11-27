import { BRANCH_API, DATA_MODES } from '../config.js';
import { requestExternalJson, ServiceError } from './httpClient.js';
import { MOCK_BRANCH_RESPONSE } from './mockData.js';

/* ---------------------------------------------------------------------- */
/* Pemetaan record API -> model cabang UI                                  */
/* ---------------------------------------------------------------------- */
const text = (value) => (typeof value === 'string' ? value.trim() : '');
const nullableText = (value) => text(value) || null;
const coordinate = (value) => {
  const n = typeof value === 'string' ? Number(value) : value;
  return Number.isFinite(n) ? n : null;
};

/** "Jakarta Utara - Batavia PIK" -> "Jakarta Utara" (dipakai bila city/province null). */
function areaFromTitle(title) {
  const [area] = title.split(/\s+-\s+/);
  return area && area !== title ? area.trim() : '';
}

/** Hanya izinkan tautan peta http(s) agar aman dipasang sebagai href. */
function safeLink(value) {
  const raw = text(value);
  if (!raw) return null;
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
  } catch {
    return null;
  }
}

/**
 * Memetakan satu item cabang dari API REI (`rei-api.rajaemas.dev` maupun `CRM-REI`).
 * `title` / `name` & `address` adalah sumber tampilan utama; city/province/district hanya
 * pelengkap karena bisa null atau tidak sinkron.
 */
export function mapBranchRecord(record) {
  const id = record.id ?? null;
  const branchNumber = record.branchNumber ?? record.branch_number ?? null;
  const title =
    text(record.title) ||
    text(record.name) ||
    text(record.raw_title) ||
    `Cabang #${branchNumber ?? id}`;
  const city = nullableText(record.city);
  const province = nullableText(record.province);
  const district = nullableText(record.district);
  const titleArea = areaFromTitle(title);
  const latitude = coordinate(record.latitude);
  const longitude = coordinate(record.longitude);

  return {
    id,
    branchNumber,
    // `code` dipakai state & dropdown sebagai kunci pilihan (stabil per cabang).
    code: text(record.code) || String(branchNumber ?? id),
    name: title,
    label: branchNumber !== null ? `#${branchNumber} · ${title}` : title,
    address: text(record.address) || 'Alamat belum tersedia',
    phone: nullableText(record.phone),
    hours: nullableText(record.hours ?? record.operationalHours),
    notes: nullableText(record.notes),
    mapLink:
      safeLink(record.mapLink ?? record.map_link) ??
      (latitude !== null && longitude !== null
        ? `https://www.google.com/maps?q=${latitude},${longitude}`
        : null),
    city,
    province,
    district,
    // Wilayah untuk filter: province -> city -> region -> awalan title -> "Lainnya".
    region: province ?? city ?? (text(record.region) || titleArea || 'Lainnya'),
    locality: [district, city ?? titleArea].filter(Boolean).join(', '),
    latitude,
    longitude,
    status: record.status ?? null,
    sortOrder: Number.isFinite(record.sort_order) ? record.sort_order : Number.MAX_SAFE_INTEGER,
  };
}

/** Membaca `records` atau `data[]`, membuang `is_junk === true` saja (status null tetap dipakai). */
export function mapBranchResponse(payload) {
  const records = Array.isArray(payload?.records)
    ? payload.records
    : Array.isArray(payload?.data)
      ? payload.data
      : null;
  if (!records) {
    throw new ServiceError('Format respons API cabang tidak dikenali (array cabang tidak ada).', {
      code: 'INVALID_RESPONSE',
    });
  }
  return records
    .filter((record) => record && record.is_junk !== true)
    .map(mapBranchRecord)
    .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b, 'id'));
}

function mockResult(note) {
  return { items: mapBranchResponse(MOCK_BRANCH_RESPONSE), source: 'mock', note };
}

/**
 * Mengambil daftar cabang dari `/api/v1/branches/directory` (kompatibel dengan CRM-REI).
 * - `mock`: selalu data contoh.
 * - `auto`: panggil API CRM-REI; fallback mock bila gagal.
 * - `live`: wajib API asli, error ditampilkan apa adanya.
 */
export async function fetchBranches({ dataMode = DATA_MODES.AUTO } = {}) {
  if (dataMode === DATA_MODES.MOCK) {
    return mockResult('Mode Mock aktif — menampilkan contoh data cabang.');
  }

  const endpoint = BRANCH_API.proxyUrl || BRANCH_API.url;

  try {
    const raw = await requestExternalJson(endpoint, {
      timeoutMs: BRANCH_API.timeoutMs,
    });
    const payload = raw?.data?.records ? raw.data : raw;
    const items = mapBranchResponse(payload);
    return {
      items,
      source: 'live',
      note: `Terhubung ke API Alamat Cabang REI · ${items.length} cabang valid.`,
    };
  } catch (error) {
    if (dataMode === DATA_MODES.LIVE) throw error;
    const reason =
      error.status === 503
        ? 'API cabang belum disinkronkan / belum dikonfigurasi'
        : error.status === 401 || error.status === 403
          ? 'Akses API cabang ditolak'
          : error.status === 0
            ? 'Server backend lokal tidak terjangkau'
            : `API cabang gagal (${error.message})`;
    return mockResult(`${reason} — sementara menampilkan data mock.`);
  }
}

export function formatFullAddress(branch) {
  if (!branch) return '';
  return branch.address;
}
