import { DATA_MODES, DEFAULT_DATA_MODE, STORAGE_KEYS } from './config.js';

function readStorage(storage, key, fallback = null) {
  try {
    const raw = storage.getItem(key);
    return raw ?? fallback;
  } catch {
    return fallback;
  }
}

function writeStorage(storage, key, value) {
  try {
    if (value === null || value === undefined || value === '') storage.removeItem(key);
    else storage.setItem(key, value);
  } catch {
    /* abaikan jika browser memblokir storage */
  }
}

function readJson(storage, key) {
  const raw = readStorage(storage, key);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

const VALID_MODES = new Set(Object.values(DATA_MODES));

function initialDataMode() {
  const saved = readStorage(localStorage, STORAGE_KEYS.dataMode);
  return VALID_MODES.has(saved) ? saved : DEFAULT_DATA_MODE;
}

/**
 * State store ringan untuk Single Page UI modul Registrasi User & Alamat Cabang.
 */
export function createStore() {
  const listeners = new Set();

  const state = {
    activeTab: 'auth', // 'auth' | 'branches'
    dataMode: initialDataMode(),
    staffSession: null, // Sesi login staf CRM untuk akses langsung ke DB PostgreSQL (/api/v1/customers)
    currentUser: readJson(sessionStorage, STORAGE_KEYS.mockSession),
    branches: [],
    branchesMeta: {
      source: 'idle', // 'idle' | 'live' | 'live-enriched' | 'mock'
      note: '',
      loading: false,
      error: null,
    },
    selectedBranchCode: readStorage(localStorage, STORAGE_KEYS.selectedBranchCode) ?? '',
    selectedRegion: '',
  };

  function notify(changedKey) {
    for (const fn of listeners) fn(state, changedKey);
  }

  return Object.freeze({
    getState: () => state,

    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    setTab(tab) {
      if (state.activeTab === tab) return;
      state.activeTab = tab;
      notify('activeTab');
    },

    setDataMode(mode) {
      if (!VALID_MODES.has(mode) || state.dataMode === mode) return;
      state.dataMode = mode;
      writeStorage(localStorage, STORAGE_KEYS.dataMode, mode);
      notify('dataMode');
    },

    setStaffSession(staff) {
      state.staffSession = staff ?? null;
      notify('staffSession');
    },

    setCurrentUser(user) {
      state.currentUser = user ?? null;
      writeStorage(sessionStorage, STORAGE_KEYS.mockSession, user ? JSON.stringify(user) : null);
      notify('currentUser');
    },

    setBranchesLoading(loading) {
      state.branchesMeta = { ...state.branchesMeta, loading, error: null };
      notify('branches');
    },

    setBranches(items, { source, note = '' }) {
      state.branches = items;
      state.branchesMeta = { source, note, loading: false, error: null };
      if (state.selectedRegion && !items.some((b) => b.region === state.selectedRegion)) {
        state.selectedRegion = '';
      }
      const stillExists = items.some((b) => b.code === state.selectedBranchCode);
      if (!stillExists && items.length > 0) {
        state.selectedBranchCode = items[0].code;
        writeStorage(localStorage, STORAGE_KEYS.selectedBranchCode, state.selectedBranchCode);
      }
      notify('branches');
    },

    setBranchesError(message, { source = 'error' } = {}) {
      state.branches = [];
      state.branchesMeta = { source, note: '', loading: false, error: message };
      notify('branches');
    },

    setSelectedBranchCode(code) {
      state.selectedBranchCode = code;
      writeStorage(localStorage, STORAGE_KEYS.selectedBranchCode, code);
      notify('selectedBranchCode');
    },

    setSelectedRegion(region) {
      state.selectedRegion = region;
      notify('selectedRegion');
    },
  });
}
