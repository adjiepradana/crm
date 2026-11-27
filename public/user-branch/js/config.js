/**
 * Konfigurasi modul Registrasi User & Alamat Cabang.
 *
 * Saat endpoint resmi dari Mas Doni sudah siap, cukup sesuaikan
 * `ENDPOINTS` dan ubah `DEFAULT_DATA_MODE` ke `'live'` (atau biarkan `'auto'`).
 */

/**
 * Origin backend API (kosong = same-origin dengan server saat ini).
 * Isi mis. `'https://crm.rajaemas.id'` bila Single Page ini di-host dari domain Web E-Commerce.
 */
export const API_ORIGIN = '';
export const API_BASE_PATH = '/api/v1';

export const DATA_MODES = Object.freeze({
  AUTO: 'auto', // Coba API asli dulu; fallback aman ke mock jika endpoint belum tersedia / belum login
  MOCK: 'mock', // Paksa pakai data mock lokal (ideal untuk eksperimen UI tanpa backend/DB)
  LIVE: 'live', // Wajib memanggil endpoint backend asli tanpa fallback mock
});

export const DEFAULT_DATA_MODE = DATA_MODES.AUTO;

/**
 * Peta endpoint backend.
 * - Sudah tersedia di repo: `authLogin`, `authLogout`, `authMe`, `branches`
 * - Siap disambungkan ke endpoint Mas Doni: `accountLookup`, `accountRegister`, `accountActivate`
 */
export const ENDPOINTS = Object.freeze({
  // Endpoint aktif di CRM-Rajaemas saat ini (tersambung ke PostgreSQL lokal)
  authLogin: '/auth/login',
  authLogout: '/auth/logout',
  authMe: '/auth/me',
  branches: '/branches',
  customers: '/customers',

  // Placeholder endpoint untuk API Auth IonBit / nasabah publik (ganti sesuai kontrak Mas Doni)
  accountLookup: '/auth/lookup',
  accountRegister: '/auth/register',
  accountActivate: '/auth/activate',
});

/**
 * API Alamat Cabang REI (lihat docs/api-alamat-cabang.md).
 * Token disimpan di `.env` server (`BRANCH_DIRECTORY_API_TOKEN`) dan diakses lewat proxy same-origin.
 */
export const BRANCH_API = Object.freeze({
  proxyUrl: '/api/v1/branches/directory',
  url: 'https://rei-api.rajaemas.dev/api/branches.php',
  timeoutMs: 15000,
});

/** Kode sumber kanal / klaster akun lama. */
export const CHANNELS = Object.freeze({
  STORE: {
    code: 'STORE',
    label: 'Cabang (Store)',
    shortLabel: 'Cabang',
    tone: 'gold',
  },
  ECOMMERCE: {
    code: 'ECOMMERCE',
    label: 'E-Commerce',
    shortLabel: 'E-Commerce',
    tone: 'blue',
  },
  MOBILE_APP: {
    code: 'MOBILE_APP',
    label: 'Aplikasi Mobile',
    shortLabel: 'Mobile App',
    tone: 'teal',
  },
  IONBIT: {
    code: 'IONBIT',
    label: 'IonBit',
    shortLabel: 'IonBit',
    tone: 'violet',
  },
});

/** Status verifikasi aplikasi pada profil user (aturan lintas platform Web <-> Aplikasi). */
export const VERIFICATION_STATUS = Object.freeze({
  VERIFIED: {
    code: 'VERIFIED',
    label: 'Terverifikasi di Aplikasi',
    shortLabel: 'Terverifikasi',
    description:
      'Akun aktif dan terverifikasi penuh untuk transaksi di Web maupun Aplikasi Mobile.',
    canTransactOnWeb: true,
    canTransactInApp: true,
    tone: 'success',
  },
  PENDING_VERIFICATION: {
    code: 'PENDING_VERIFICATION',
    label: 'Menunggu Verifikasi Aplikasi',
    shortLabel: 'Perlu Verifikasi App',
    description:
      'Akun aktif untuk transaksi di Web; selesaikan verifikasi di Aplikasi Mobile sebelum bertransaksi di Aplikasi.',
    canTransactOnWeb: true,
    canTransactInApp: false,
    tone: 'warning',
  },
  NEEDS_ACTIVATION: {
    code: 'NEEDS_ACTIVATION',
    label: 'Akun Lama · Perlu Aktivasi',
    shortLabel: 'Perlu Aktivasi',
    description: 'Data ditemukan dari kanal sebelumnya dan siap diaktifkan ke akun terpadu.',
    canTransactOnWeb: false,
    canTransactInApp: false,
    tone: 'info',
  },
  UNREGISTERED: {
    code: 'UNREGISTERED',
    label: 'Belum Terdaftar',
    shortLabel: 'User Baru',
    description: 'Nomor HP atau email belum tercatat di sistem maupun kanal mitra.',
    canTransactOnWeb: false,
    canTransactInApp: false,
    tone: 'neutral',
  },
});

/** Nama CustomEvent standar pada `window` untuk serah-terima data ke modul Transaksi & Tracking Adjie. */
export const HANDOFF_EVENTS = Object.freeze({
  handoffUpdated: 'rei:handoff-updated',
  userChanged: 'rei:user-changed',
  branchSelected: 'rei:branch-selected',
});

export const STORAGE_KEYS = Object.freeze({
  // Memakai key token yang sama dengan dashboard CRM agar login staf langsung terhubung ke API
  token: 'rei.crm.token',
  dataMode: 'rei.userBranch.dataMode',
  theme: 'rei.crm.theme.v2',
  mockSession: 'rei.userBranch.mockSession',
  selectedBranchCode: 'rei.userBranch.selectedBranch',
  handoffSnapshot: 'rei.userBranch.handoff',
});
