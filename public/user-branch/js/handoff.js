import { HANDOFF_EVENTS, STORAGE_KEYS } from './config.js';
import { formatFullAddress } from './services/branchService.js';

/**
 * Kontrak serah-terima data dari modul Manda (Registrasi User & Alamat Cabang)
 * ke modul Adjie (Transaksi Beli Emas & Tracking Pengiriman JNE).
 *
 * Cara konsumsi dari modul lain pada Single Page yang sama:
 * - Baca langsung: `window.REIUserBranch.getHandoff()`
 * - Langganan real-time: `window.REIUserBranch.subscribe((payload) => { ... })`
 * - Atau dengarkan DOM event: `window.addEventListener('rei:handoff-updated', (e) => e.detail)`
 */
export function buildHandoffPayload(state) {
  const user = state.currentUser ?? null;
  const branch =
    state.branches.find((item) => item.code === state.selectedBranchCode) ??
    state.branches[0] ??
    null;

  const normalizedUser = user
    ? Object.freeze({
        customerId: user.customerId ?? user.id ?? null,
        userId: user.userId ?? user.id ?? null,
        fullName: user.fullName ?? '',
        phone: user.phone ?? '',
        email: user.email ?? '',
        addressLine: user.addressLine ?? '',
        city: user.city ?? '',
        province: user.province ?? '',
        postalCode: user.postalCode ?? '',
        channels: Object.freeze([...(user.channels ?? [])]),
        registeredPlatform: user.registeredPlatform ?? 'WEB',
        verificationStatus: user.verificationStatus ?? 'PENDING_VERIFICATION',
        appVerified: Boolean(user.appVerified ?? user.verificationStatus === 'VERIFIED'),
        canTransactOnWeb: Boolean(
          user.canTransactOnWeb ??
          (user.verificationStatus === 'VERIFIED' ||
            user.verificationStatus === 'PENDING_VERIFICATION'),
        ),
        canTransactInApp: Boolean(user.canTransactInApp ?? user.verificationStatus === 'VERIFIED'),
        homeBranchCode: user.homeBranchCode ?? '',
        savedInCrm: Boolean(user.savedInCrm),
      })
    : null;

  const normalizedBranch = branch
    ? Object.freeze({
        // Identifier utama untuk modul Transaksi & Tracking (sesuai dokumentasi API cabang)
        branchId: branch.id,
        branchNumber: branch.branchNumber,
        branchName: branch.name,
        address: formatFullAddress(branch),
        phone: branch.phone ?? null,
        hours: branch.hours ?? null,
        mapLink: branch.mapLink ?? null,
        city: branch.city ?? null,
        province: branch.province ?? null,
        district: branch.district ?? null,
        region: branch.region,
        latitude: branch.latitude ?? null,
        longitude: branch.longitude ?? null,
        source: state.branchesMeta?.source ?? 'mock',
      })
    : null;

  return Object.freeze({
    schemaVersion: '1.0',
    dataMode: state.dataMode,
    updatedAt: new Date().toISOString(),
    readyForWebTransaction: Boolean(normalizedUser?.canTransactOnWeb && normalizedBranch),
    readyForAppTransaction: Boolean(normalizedUser?.canTransactInApp && normalizedBranch),
    user: normalizedUser,
    selectedBranch: normalizedBranch,
  });
}

function persistHandoffSnapshot(payload) {
  try {
    sessionStorage.setItem(STORAGE_KEYS.handoffSnapshot, JSON.stringify(payload));
  } catch {
    /* abaikan jika browser memblokir sessionStorage */
  }
}

/**
 * Memasang bridge serah-terima pada `window.REIUserBranch` dan memancarkan
 * CustomEvent setiap kali user atau cabang terpilih berubah.
 */
export function attachHandoffBridge({ store, getToken }) {
  const listeners = new Set();
  let currentPayload = buildHandoffPayload(store.getState());

  function emit(changedKey) {
    currentPayload = buildHandoffPayload(store.getState());
    persistHandoffSnapshot(currentPayload);

    for (const fn of listeners) fn(currentPayload, changedKey);

    window.dispatchEvent(
      new CustomEvent(HANDOFF_EVENTS.handoffUpdated, { detail: currentPayload }),
    );
    if (changedKey === 'currentUser') {
      window.dispatchEvent(
        new CustomEvent(HANDOFF_EVENTS.userChanged, { detail: currentPayload.user }),
      );
    }
    if (changedKey === 'branches' || changedKey === 'selectedBranchCode') {
      window.dispatchEvent(
        new CustomEvent(HANDOFF_EVENTS.branchSelected, { detail: currentPayload.selectedBranch }),
      );
    }
  }

  store.subscribe((_, changedKey) => {
    if (
      changedKey === 'currentUser' ||
      changedKey === 'branches' ||
      changedKey === 'selectedBranchCode' ||
      changedKey === 'dataMode'
    ) {
      emit(changedKey);
    }
  });

  const api = Object.freeze({
    events: HANDOFF_EVENTS,
    getHandoff: () => currentPayload,
    getAuthToken: () => getToken?.() ?? null,
    subscribe(listener) {
      listeners.add(listener);
      listener(currentPayload, 'init');
      return () => listeners.delete(listener);
    },
  });

  window.REIUserBranch = api;
  persistHandoffSnapshot(currentPayload);
  return api;
}
