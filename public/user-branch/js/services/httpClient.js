import { API_BASE_PATH, API_ORIGIN, STORAGE_KEYS } from '../config.js';

export const tokenStore = {
  get value() {
    try {
      return sessionStorage.getItem(STORAGE_KEYS.token);
    } catch {
      return null;
    }
  },
  set value(token) {
    try {
      if (token) sessionStorage.setItem(STORAGE_KEYS.token, token);
      else sessionStorage.removeItem(STORAGE_KEYS.token);
    } catch {
      /* storage tidak tersedia */
    }
  },
};

export class ServiceError extends Error {
  constructor(message, { status = 0, code = 'UNKNOWN', details = null } = {}) {
    super(message);
    this.name = 'ServiceError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

/**
 * Klien HTTP ringan yang mengikuti envelope standar CRM RajaEmas.id:
 * `{ success, code, requestId, data, meta, error }`
 */
export async function requestApi(path, { method = 'GET', body, query } = {}) {
  const origin = API_ORIGIN || window.location.origin;
  const url = new URL(`${API_BASE_PATH}${path}`, origin);
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null && value !== '') {
      url.searchParams.set(key, String(value));
    }
  }

  const headers = { accept: 'application/json' };
  if (tokenStore.value) headers.authorization = `Bearer ${tokenStore.value}`;
  if (body !== undefined) headers['content-type'] = 'application/json';

  let response;
  try {
    response = await fetch(url, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ServiceError('Server backend lokal tidak dapat dijangkau.', {
      status: 0,
      code: 'NETWORK_ERROR',
    });
  }

  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload?.success) {
    throw new ServiceError(
      payload?.error?.message ?? `Permintaan gagal (HTTP ${response.status})`,
      {
        status: response.status,
        code: payload?.code ?? `HTTP_${response.status}`,
        details: payload?.error?.details ?? null,
      },
    );
  }

  return payload;
}

/**
 * GET JSON ke API eksternal (bukan envelope CRM), mis. API Alamat Cabang REI.
 * Error jaringan/CORS/CSP/timeout -> ServiceError status 0.
 */
export async function requestExternalJson(url, { headers = {}, timeoutMs = 15000 } = {}) {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  const resolvedUrl = new URL(url, window.location.origin);
  let response;
  try {
    response = await fetch(resolvedUrl, {
      method: 'GET',
      headers: { accept: 'application/json', ...headers },
      signal: controller.signal,
      credentials: 'omit',
    });
  } catch {
    throw new ServiceError(
      'API cabang tidak dapat dijangkau dari browser (jaringan, CORS, CSP, atau timeout).',
      { status: 0, code: 'NETWORK_ERROR' },
    );
  } finally {
    window.clearTimeout(timer);
  }

  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    const errorMessage =
      payload?.error?.message ??
      (typeof payload?.error === 'string' ? payload.error : null) ??
      payload?.message ??
      `Permintaan gagal (HTTP ${response.status})`;
    throw new ServiceError(errorMessage, {
      status: response.status,
      code: payload?.code ?? `HTTP_${response.status}`,
    });
  }
  return payload;
}
