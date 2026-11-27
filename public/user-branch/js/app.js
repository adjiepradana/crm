import { DATA_MODES, STORAGE_KEYS } from './config.js';
import { h, showToast } from './components/dom.js';
import { attachHandoffBridge } from './handoff.js';
import { restoreStaffSession } from './services/authService.js';
import { fetchBranches } from './services/branchService.js';
import { tokenStore } from './services/httpClient.js';
import { createStore } from './state.js';
import { createAuthView } from './views/authView.js';
import { createBranchView } from './views/branchView.js';

const store = createStore();
attachHandoffBridge({ store, getToken: () => tokenStore.value });

function currentTheme() {
  return document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
}

function toggleTheme() {
  const next = currentTheme() === 'light' ? 'dark' : 'light';
  document.documentElement.setAttribute('data-theme', next);
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute('content', next === 'light' ? '#ffffff' : '#0a0806');
  try {
    localStorage.setItem(STORAGE_KEYS.theme, next);
  } catch {
    /* abaikan jika storage diblokir */
  }
}

async function loadBranches({ refresh = false } = {}) {
  const { dataMode } = store.getState();
  store.setBranchesLoading(true);
  try {
    const result = await fetchBranches({ dataMode, refresh });
    store.setBranches(result.items, { source: result.source, note: result.note });
  } catch (error) {
    store.setBranchesError(error.message, { source: 'error' });
  }
}

const authView = createAuthView({
  store,
  onAuthChanged: async () => {
    const { currentUser, branches } = store.getState();
    if (
      currentUser?.homeBranchCode &&
      branches.some((branch) => branch.code === currentUser.homeBranchCode)
    ) {
      store.setSelectedBranchCode(currentUser.homeBranchCode);
    }
  },
  onNavigateBranches: () => {
    window.location.hash = '#/branches';
  },
});

const branchView = createBranchView({
  store,
  onReloadBranches: async () => {
    await loadBranches({ refresh: true });
    showToast('Daftar cabang diperbarui.');
  },
});

function syncTabFromHash() {
  store.setTab(window.location.hash === '#/branches' ? 'branches' : 'auth');
}

function tabButton(state, key, label) {
  const active = state.activeTab === key;
  return h(
    'button',
    {
      type: 'button',
      class: `tab${active ? ' is-active' : ''}`,
      'aria-current': active ? 'page' : undefined,
      onclick: () => {
        window.location.hash = key === 'branches' ? '#/branches' : '#/auth';
      },
    },
    label,
  );
}

function renderShell(root) {
  const state = store.getState();

  const header = h(
    'header',
    { class: 'topbar' },
    h(
      'div',
      { class: 'brand' },
      h('img', {
        class: 'brand__logo',
        src: '../assets/logo.png?v=2',
        alt: 'RajaEmas.id',
        width: 36,
        height: 46,
      }),
      h(
        'div',
        {},
        h('h1', { class: 'brand__name' }, 'RajaEmas.id'),
        h('p', { class: 'brand__sub' }, 'Modul Registrasi User & Alamat Cabang'),
      ),
    ),
    h(
      'div',
      { class: 'topbar__controls' },
      h(
        'label',
        { class: 'mode-picker', title: 'Pilih sumber data untuk eksperimen API atau Mock' },
        h('span', { class: 'mode-picker__label' }, 'Sumber'),
        h(
          'select',
          {
            class: 'mode-picker__select',
            'aria-label': 'Mode sumber data',
            onchange: async (event) => {
              store.setDataMode(event.target.value);
              await loadBranches();
              showToast(`Mode data diganti ke ${event.target.value.toUpperCase()}.`);
            },
          },
          h(
            'option',
            { value: DATA_MODES.AUTO, selected: state.dataMode === DATA_MODES.AUTO },
            'Auto',
          ),
          h(
            'option',
            { value: DATA_MODES.MOCK, selected: state.dataMode === DATA_MODES.MOCK },
            'Mock',
          ),
          h(
            'option',
            { value: DATA_MODES.LIVE, selected: state.dataMode === DATA_MODES.LIVE },
            'Live API',
          ),
        ),
      ),
      h(
        'button',
        {
          type: 'button',
          class: 'btn btn--ghost btn--sm',
          onclick: () => {
            toggleTheme();
            renderShell(root);
          },
        },
        currentTheme() === 'light' ? 'Mode Gelap' : 'Mode Terang',
      ),
    ),
  );

  const nav = h(
    'nav',
    { class: 'tabs', 'aria-label': 'Navigasi modul' },
    tabButton(state, 'auth', 'Registrasi & Login'),
    tabButton(state, 'branches', 'Alamat Cabang'),
  );

  const main = h('main', { class: 'main', id: 'view-root' });

  const footer = h(
    'footer',
    { class: 'footer' },
    h('span', {}, 'Sandbox Frontend · Vanilla ES Modules'),
    h('a', { href: '../index.html', class: 'footer__link' }, 'Buka Dashboard CRM Utama'),
  );

  root.replaceChildren(h('div', { class: 'shell' }, header, nav, main, footer));
  if (state.activeTab === 'branches') branchView.mount(main);
  else authView.mount(main);
}

async function bootstrap() {
  const root = document.getElementById('app');
  if (!root) return;

  syncTabFromHash();
  window.addEventListener('hashchange', syncTabFromHash);

  store.subscribe((_, changedKey) => {
    if (changedKey === 'activeTab' || changedKey === 'dataMode') {
      renderShell(root);
      return;
    }
    if (store.getState().activeTab === 'branches') branchView.render();
    else authView.render();
  });

  renderShell(root);

  const { dataMode } = store.getState();
  const staff = await restoreStaffSession({ dataMode });
  if (staff) store.setStaffSession(staff);

  await loadBranches();
}

bootstrap();
