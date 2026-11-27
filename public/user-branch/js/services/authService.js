import { CHANNELS, DATA_MODES, ENDPOINTS, VERIFICATION_STATUS } from '../config.js';
import { requestApi, ServiceError, tokenStore } from './httpClient.js';
import { MOCK_ACCOUNTS } from './mockData.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_DIGITS_RE = /^\d{9,15}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Salinan data mock dalam memori (dipakai saat mode Mock / belum terhubung ke DB CRM / simulasi klaster IonBit)
const runtimeAccounts = MOCK_ACCOUNTS.map((item) => ({
  ...item,
  channels: [...item.channels],
}));

/**
 * Normalisasi input No. HP (format Indonesia `08xx` -> `+628xx`) atau Email (lowercase).
 */
export function normalizeIdentifier(rawValue) {
  const trimmed = String(rawValue ?? '').trim();
  if (!trimmed) {
    throw new ServiceError('Masukkan nomor HP atau alamat email terlebih dahulu.', {
      code: 'VALIDATION_ERROR',
    });
  }

  if (trimmed.includes('@')) {
    const email = trimmed.toLowerCase();
    if (!EMAIL_RE.test(email)) {
      throw new ServiceError('Format email tidak valid. Contoh: nama@domain.id', {
        code: 'VALIDATION_ERROR',
      });
    }
    return { type: 'email', value: email, display: email };
  }

  const digitsOnly = trimmed.replace(/[\s\-().+]/g, '');
  if (!PHONE_DIGITS_RE.test(digitsOnly)) {
    throw new ServiceError(
      'Format nomor HP tidak valid. Contoh: 081234567890 atau +6281234567890',
      {
        code: 'VALIDATION_ERROR',
      },
    );
  }

  let normalized = digitsOnly;
  if (normalized.startsWith('0')) normalized = `62${normalized.slice(1)}`;
  else if (!normalized.startsWith('62')) normalized = `62${normalized}`;

  return { type: 'phone', value: `+${normalized}`, display: `+${normalized}` };
}

/** Validasi aturan kata sandi sesuai spesifikasi CRM RajaEmas.id. */
export function validatePassword(password) {
  const value = String(password ?? '');
  if (value.length < 10) return 'Kata sandi minimal 10 karakter.';
  if (!/[a-zA-Z]/.test(value) || !/\d/.test(value)) {
    return 'Kata sandi harus mengandung kombinasi huruf dan angka.';
  }
  return null;
}

export function getVerificationMeta(statusCode) {
  return VERIFICATION_STATUS[statusCode] ?? VERIFICATION_STATUS.UNREGISTERED;
}

export function getChannelMeta(channelCode) {
  return (
    CHANNELS[channelCode] ?? {
      code: channelCode,
      label: channelCode,
      shortLabel: channelCode,
      tone: 'neutral',
    }
  );
}

function findMockAccount(normalized) {
  return (
    runtimeAccounts.find((acc) =>
      normalized.type === 'email'
        ? acc.email?.toLowerCase() === normalized.value
        : acc.phone === normalized.value,
    ) ?? null
  );
}

/**
 * Adapter kanonis untuk menormalkan data user/nasabah dari DB CRM, API Mas Doni,
 * atau mock agar kontrak output ke UI & modul Adjie selalu seragam.
 */
export function mapUserFromApi(raw, fallback = {}) {
  const id = raw?.id ?? raw?.userId ?? raw?.customerId ?? fallback.id ?? null;
  const customerId = raw?.customerId ?? raw?.customer_id ?? fallback.customerId ?? id;
  const userId = raw?.userId ?? raw?.user_id ?? id;
  const verificationStatus =
    raw?.verificationStatus ??
    raw?.verification_status ??
    (raw?.appVerified ? 'VERIFIED' : undefined) ??
    fallback.verificationStatus ??
    'PENDING_VERIFICATION';
  const verificationMeta = getVerificationMeta(verificationStatus);
  const channels = Array.isArray(raw?.channels)
    ? [...raw.channels]
    : Array.isArray(fallback.channels)
      ? [...fallback.channels]
      : [];

  return {
    id,
    userId,
    customerId,
    fullName: raw?.fullName ?? raw?.full_name ?? raw?.name ?? fallback.fullName ?? '',
    phone: raw?.phone ?? fallback.phone ?? '',
    phoneMasked: raw?.phoneMasked ?? fallback.phoneMasked ?? '',
    email: raw?.email ?? fallback.email ?? '',
    addressLine: raw?.addressLine ?? fallback.addressLine ?? '',
    city: raw?.city ?? fallback.city ?? '',
    province: raw?.province ?? fallback.province ?? '',
    postalCode: raw?.postalCode ?? fallback.postalCode ?? '',
    tierCode: raw?.tierCode ?? fallback.tierCode ?? 'REGULER',
    homeBranchId:
      raw?.homeBranchId ?? raw?.home_branch_id ?? raw?.branchId ?? fallback.homeBranchId ?? null,
    homeBranchCode:
      raw?.homeBranchCode ??
      raw?.home_branch_code ??
      raw?.branchCode ??
      fallback.homeBranchCode ??
      '',
    registeredPlatform:
      raw?.registeredPlatform ?? raw?.registered_platform ?? fallback.registeredPlatform ?? 'WEB',
    channels,
    verificationStatus,
    appVerified: verificationStatus === 'VERIFIED',
    canTransactOnWeb: Boolean(raw?.canTransactOnWeb ?? verificationMeta.canTransactOnWeb),
    canTransactInApp: Boolean(raw?.canTransactInApp ?? verificationMeta.canTransactInApp),
    appActivated: Boolean(raw?.appActivated ?? raw?.isActive ?? fallback.appActivated ?? true),
    savedInCrm: Boolean(raw?.savedInCrm ?? fallback.savedInCrm ?? false),
    authMode: raw?.authMode ?? fallback.authMode ?? 'customer-crm',
  };
}

function buildCustomerPayload(input) {
  const body = {};
  const setIfText = (key, value) => {
    const clean = String(value ?? '').trim();
    if (clean) body[key] = clean;
  };
  setIfText('fullName', input.fullName);
  if (input.phone) body.phone = input.phone;
  setIfText('email', input.email);
  setIfText('addressLine', input.addressLine);
  setIfText('city', input.city);
  setIfText('province', input.province);
  const postal = String(input.postalCode ?? '').replace(/\D/g, '');
  if (postal) body.postalCode = postal;
  if (input.preferredChannel) body.preferredChannel = input.preferredChannel;
  return body;
}

/* ---------------------------------------------------------------------- */
/* Koneksi sesi staf CRM (agar form registrasi bisa baca/simpan ke DB)    */
/* ---------------------------------------------------------------------- */
export async function connectStaffSession({ email, password }) {
  const normalized = normalizeIdentifier(email);
  if (normalized.type !== 'email') {
    throw new ServiceError('Masukkan email akun staf CRM (contoh: pusat@rajaemas.id).', {
      code: 'VALIDATION_ERROR',
    });
  }
  if (!password || String(password).length < 8) {
    throw new ServiceError('Kata sandi minimal 8 karakter.', { code: 'VALIDATION_ERROR' });
  }
  const { data } = await requestApi(ENDPOINTS.authLogin, {
    method: 'POST',
    body: { email: normalized.value, password },
  });
  tokenStore.value = data.token;
  return {
    id: data.user.id,
    email: data.user.email,
    fullName: data.user.fullName,
    role: data.user.role,
    branchCode: data.user.branchCode ?? null,
  };
}

export async function restoreStaffSession({ dataMode = DATA_MODES.AUTO } = {}) {
  if (dataMode === DATA_MODES.MOCK || !tokenStore.value) return null;
  try {
    const { data } = await requestApi(ENDPOINTS.authMe);
    return {
      id: data.id,
      email: data.email,
      fullName: data.fullName,
      role: data.role,
      branchCode: data.branchCode ?? null,
    };
  } catch {
    tokenStore.value = null;
    return null;
  }
}

export async function disconnectStaffSession() {
  if (tokenStore.value) {
    try {
      await requestApi(ENDPOINTS.authLogout, { method: 'POST' });
    } catch {
      /* tetap bersihkan token lokal */
    }
  }
  tokenStore.value = null;
}

/* ---------------------------------------------------------------------- */
/* Lookup, Registrasi, Aktivasi & Login Nasabah (DB CRM + Simulasi IonBit)*/
/* ---------------------------------------------------------------------- */

/**
 * Cek nomor HP / Email:
 * - Jika terhubung ke DB CRM (`tokenStore.value` ada & mode bukan Mock), nomor HP
 *   dicek langsung ke `GET /api/v1/customers?phone=...` di PostgreSQL.
 * - Status klaster IonBit sementara dilengkapi dari overlay simulasi hingga API Auth IonBit tersedia.
 */
export async function lookupAccount(rawIdentifier, { dataMode = DATA_MODES.AUTO } = {}) {
  const normalized = normalizeIdentifier(rawIdentifier);
  const mockMatch = findMockAccount(normalized);

  if (dataMode !== DATA_MODES.MOCK) {
    if (!tokenStore.value) {
      if (dataMode === DATA_MODES.LIVE) {
        throw new ServiceError(
          'Hubungkan ke DB CRM terlebih dahulu (klik "Hubungkan DB CRM") agar bisa mengecek database PostgreSQL secara live.',
          { status: 401, code: 'CRM_SESSION_REQUIRED' },
        );
      }
    } else if (normalized.type === 'phone') {
      const { data: items } = await requestApi(ENDPOINTS.customers, {
        query: { phone: normalized.value, pageSize: 1 },
      });
      const crmCustomer = Array.isArray(items) ? items[0] : null;

      if (!crmCustomer) {
        return {
          found: false,
          accountType: 'NEW',
          identifier: normalized,
          account: null,
          channels: [],
          verificationStatus: 'UNREGISTERED',
          appActivated: false,
          source: 'crm-db',
          note: 'Nomor HP belum tercatat di database CRM REI. Lanjutkan registrasi untuk langsung menyimpan ke PostgreSQL.',
        };
      }

      const channelSet = new Set(Array.isArray(crmCustomer.channels) ? crmCustomer.channels : []);
      const hasIonBitOverlay = Boolean(mockMatch?.channels?.includes('IONBIT'));
      if (hasIonBitOverlay) channelSet.add('IONBIT');
      const channels = [...channelSet];

      const hasApp = channels.includes('MOBILE_APP');
      const verificationStatus = hasApp ? 'VERIFIED' : 'NEEDS_ACTIVATION';
      const mapped = mapUserFromApi(crmCustomer, {
        phone: normalized.value,
        channels,
        verificationStatus,
        appActivated: hasApp,
        savedInCrm: true,
        authMode: 'crm-db',
      });

      return {
        found: true,
        accountType: 'EXISTING',
        identifier: normalized,
        account: {
          ...mapped,
          lastActivityNote: hasIonBitOverlay
            ? 'Ditemukan di database CRM REI (+ klaster IonBit masih simulasi hingga API IonBit tersedia).'
            : 'Ditemukan live di database CRM REI (PostgreSQL).',
        },
        channels,
        verificationStatus,
        appActivated: hasApp,
        source: 'crm-db',
        note: hasIonBitOverlay
          ? 'Ditemukan live di database CRM REI (+ penanda klaster IonBit simulasi).'
          : 'Ditemukan live di database CRM REI (PostgreSQL).',
      };
    } else if (dataMode === DATA_MODES.LIVE) {
      throw new ServiceError(
        'Pencarian live DB CRM (`GET /api/v1/customers`) saat ini memakai Nomor HP. Masukkan Nomor HP (mis. 081234567801) atau beralih ke mode Auto/Mock.',
        { code: 'VALIDATION_ERROR' },
      );
    }
  }

  if (!mockMatch) {
    return {
      found: false,
      accountType: 'NEW',
      identifier: normalized,
      account: null,
      channels: [],
      verificationStatus: 'UNREGISTERED',
      appActivated: false,
      source: 'mock',
      note: 'Belum tercatat di data contoh. Hubungkan DB CRM untuk menyimpan registrasi langsung ke PostgreSQL.',
    };
  }

  return {
    found: true,
    accountType: 'EXISTING',
    identifier: normalized,
    account: mapUserFromApi(mockMatch, { authMode: 'mock' }),
    channels: [...mockMatch.channels],
    verificationStatus: mockMatch.verificationStatus,
    appActivated: mockMatch.appActivated,
    source: 'mock',
    note: mockMatch.lastActivityNote,
  };
}

/**
 * Registrasi user baru:
 * - Jika terhubung ke DB CRM (`tokenStore.value` ada & mode bukan Mock), langsung
 *   menyimpan nasabah ke PostgreSQL via `POST /api/v1/customers` sehingga langsung
 *   muncul di halaman `#/customers` CRM utama.
 */
export async function registerAccount(input, { dataMode = DATA_MODES.AUTO } = {}) {
  const fullName = String(input.fullName ?? '').trim();
  if (fullName.length < 2) {
    throw new ServiceError('Nama lengkap minimal 2 karakter.', { code: 'VALIDATION_ERROR' });
  }

  const phone = normalizeIdentifier(input.phone);
  if (phone.type !== 'phone') {
    throw new ServiceError('Masukkan nomor HP yang valid.', { code: 'VALIDATION_ERROR' });
  }

  const email = input.email ? normalizeIdentifier(input.email) : null;
  if (email && email.type !== 'email') {
    throw new ServiceError('Masukkan alamat email yang valid.', { code: 'VALIDATION_ERROR' });
  }

  const passwordError = validatePassword(input.password);
  if (passwordError) throw new ServiceError(passwordError, { code: 'VALIDATION_ERROR' });

  if (dataMode !== DATA_MODES.MOCK && tokenStore.value) {
    const body = buildCustomerPayload({
      fullName,
      phone: phone.value,
      email: email?.value ?? '',
      preferredChannel: 'WHATSAPP',
      addressLine: input.addressLine,
      city: input.city,
      province: input.province,
      postalCode: input.postalCode,
    });
    const { data } = await requestApi(ENDPOINTS.customers, { method: 'POST', body });
    return {
      source: 'crm-db',
      user: mapUserFromApi(data, {
        phone: phone.value,
        email: email?.value ?? '',
        addressLine: input.addressLine ?? '',
        homeBranchCode: input.homeBranchCode ?? '',
        registeredPlatform: 'WEB',
        channels: ['ECOMMERCE'],
        verificationStatus: 'PENDING_VERIFICATION',
        appActivated: true,
        savedInCrm: true,
        authMode: 'crm-db',
      }),
    };
  }

  if (dataMode === DATA_MODES.LIVE) {
    throw new ServiceError(
      'Hubungkan ke DB CRM terlebih dahulu agar pendaftaran dapat disimpan langsung ke PostgreSQL.',
      { status: 401, code: 'CRM_SESSION_REQUIRED' },
    );
  }

  const duplicate = findMockAccount(phone) ?? (email ? findMockAccount(email) : null);
  if (duplicate) {
    throw new ServiceError(
      'Nomor HP atau email sudah terdaftar pada akun lama. Gunakan alur aktivasi atau masuk.',
      { status: 409, code: 'CONFLICT' },
    );
  }

  const newId = `mock-usr-${Date.now()}`;
  const created = {
    ...mapUserFromApi(
      {},
      {
        id: newId,
        customerId: newId,
        fullName,
        phone: phone.value,
        email: email?.value ?? '',
        addressLine: input.addressLine ?? '',
        city: input.city ?? '',
        province: input.province ?? '',
        postalCode: input.postalCode ?? '',
        homeBranchCode: input.homeBranchCode ?? '',
        registeredPlatform: 'WEB',
        channels: ['ECOMMERCE'],
        verificationStatus: 'PENDING_VERIFICATION',
        appActivated: true,
        savedInCrm: false,
        authMode: 'mock',
      },
    ),
    accountType: 'EXISTING',
    lastActivityNote:
      'Terdaftar di mode mock; hubungkan DB CRM agar data tersimpan permanen di PostgreSQL.',
  };
  runtimeAccounts.push(created);

  return { source: 'mock', user: { ...created, channels: [...created.channels] } };
}

/**
 * Aktivasi / lengkapi profil akun lama:
 * - Jika nasabah sudah ada di PostgreSQL (UUID valid) dan terhubung ke DB CRM,
 *   pembaruan nama/email/alamat langsung disimpan via `PATCH /api/v1/customers/:id`.
 * - Verifikasi OTP aplikasi tetap simulasi (`123456`) hingga API Auth IonBit tersedia.
 */
export async function activateExistingAccount(input, { dataMode = DATA_MODES.AUTO } = {}) {
  const fullName = String(input.fullName ?? '').trim();
  if (fullName.length < 2) {
    throw new ServiceError('Nama lengkap minimal 2 karakter.', { code: 'VALIDATION_ERROR' });
  }

  const passwordError = validatePassword(input.password);
  if (passwordError) throw new ServiceError(passwordError, { code: 'VALIDATION_ERROR' });

  const otpCode = String(input.otpCode ?? '').trim();
  const nextStatus = otpCode === '123456' ? 'VERIFIED' : 'PENDING_VERIFICATION';
  const nextChannels = new Set([...(input.channels ?? []), 'ECOMMERCE']);
  if (nextStatus === 'VERIFIED') nextChannels.add('MOBILE_APP');

  if (
    dataMode !== DATA_MODES.MOCK &&
    tokenStore.value &&
    UUID_RE.test(String(input.accountId ?? ''))
  ) {
    const body = buildCustomerPayload({
      fullName,
      email: input.email,
      addressLine: input.addressLine,
      city: input.city,
      province: input.province,
      postalCode: input.postalCode,
    });
    const { data } = await requestApi(`${ENDPOINTS.customers}/${input.accountId}`, {
      method: 'PATCH',
      body,
    });
    return {
      source: 'crm-db',
      user: mapUserFromApi(data, {
        phone: input.phone ?? '',
        addressLine: input.addressLine ?? '',
        homeBranchCode: input.homeBranchCode ?? data.homeBranchCode ?? '',
        channels: [...nextChannels],
        verificationStatus: nextStatus,
        appActivated: true,
        savedInCrm: true,
        authMode: 'crm-db',
      }),
    };
  }

  if (dataMode === DATA_MODES.LIVE) {
    throw new ServiceError(
      'Hubungkan ke DB CRM dan cari nomor HP nasabah dari database sebelum melakukan aktivasi live.',
      { status: 401, code: 'CRM_SESSION_REQUIRED' },
    );
  }

  const target =
    runtimeAccounts.find((item) => item.id === input.accountId) ??
    (input.phone ? findMockAccount(normalizeIdentifier(input.phone)) : null) ??
    (input.email ? findMockAccount(normalizeIdentifier(input.email)) : null);

  const updated = {
    ...mapUserFromApi(target ?? {}, {
      id: target?.id ?? input.accountId ?? `mock-act-${Date.now()}`,
      customerId: target?.customerId ?? target?.id ?? input.accountId,
      fullName,
      phone: target?.phone ?? input.phone ?? '',
      email: input.email || target?.email || '',
      addressLine: input.addressLine || target?.addressLine || '',
      city: input.city || target?.city || '',
      province: input.province || target?.province || '',
      postalCode: input.postalCode || target?.postalCode || '',
      homeBranchCode: input.homeBranchCode || target?.homeBranchCode || '',
      channels: [...nextChannels],
      verificationStatus: nextStatus,
      appActivated: true,
      savedInCrm: false,
      authMode: 'mock',
    }),
    accountType: 'EXISTING',
    lastActivityNote:
      nextStatus === 'VERIFIED'
        ? 'Akun lama berhasil diaktivasi & terverifikasi (simulasi OTP).'
        : 'Aktivasi web berhasil; menunggu verifikasi di Aplikasi Mobile.',
  };

  if (target) Object.assign(target, updated);
  else runtimeAccounts.push(updated);

  return { source: 'mock', user: { ...updated, channels: [...updated.channels] } };
}

/**
 * Login nasabah (simulasi lokal sampai endpoint login nasabah / API Auth IonBit tersedia).
 */
export async function loginCustomer({ identifier, password }, { account = null } = {}) {
  const normalized = normalizeIdentifier(identifier);
  if (!password || String(password).length < 8) {
    throw new ServiceError('Kata sandi minimal 8 karakter.', { code: 'VALIDATION_ERROR' });
  }

  if (account) {
    return {
      source: account.savedInCrm ? 'crm-db' : 'mock',
      user: mapUserFromApi(account, {
        phone: normalized.type === 'phone' ? normalized.value : account.phone,
      }),
    };
  }

  const mockCandidate = findMockAccount(normalized);
  if (!mockCandidate || !mockCandidate.appActivated) {
    throw new ServiceError(
      'Login nasabah masih menunggu API Auth IonBit / Mas Doni. Gunakan alur Cek No. HP terlebih dahulu.',
      { status: 401, code: 'UNAUTHORIZED' },
    );
  }
  return { source: 'mock', user: mapUserFromApi(mockCandidate, { authMode: 'mock' }) };
}

/**
 * Simulasi verifikasi OTP lokal agar perubahan badge (`PENDING_VERIFICATION` -> `VERIFIED`)
 * dapat diuji sambil menunggu integrasi verifikasi aplikasi IonBit.
 */
export function simulateVerifyCustomer(user) {
  if (!user) return null;
  const target = runtimeAccounts.find((item) => item.id === user.id);
  if (target) {
    target.verificationStatus = 'VERIFIED';
    if (!target.channels.includes('MOBILE_APP')) target.channels.push('MOBILE_APP');
  }
  const channels = new Set([...(user.channels ?? []), 'MOBILE_APP']);
  return mapUserFromApi({ ...user, channels: [...channels], verificationStatus: 'VERIFIED' }, user);
}
