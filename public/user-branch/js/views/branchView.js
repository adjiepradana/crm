import { sourceBadge } from '../components/badges.js';
import { h, showToast } from '../components/dom.js';

const LIST_LIMIT = 40;

/**
 * Tab Alamat Cabang: data dari API Alamat Cabang REI (via proxy server `/api/v1/branches/directory`)
 * dengan fallback mock. Cabang terpilih diteruskan via handoff.js.
 */
export function createBranchView({ store, onReloadBranches }) {
  let container = null;
  let search = '';

  async function copyAddress(branch) {
    try {
      await navigator.clipboard.writeText(`${branch.name} — ${branch.address}`);
      showToast('Alamat cabang disalin.', 'success');
    } catch {
      showToast('Gagal menyalin otomatis. Salin langsung dari kartu alamat.', 'error');
    }
  }

  function detailRow(label, value) {
    if (!value) return null;
    return h('div', {}, h('dt', {}, label), h('dd', {}, value));
  }

  function renderDetailCard(branch) {
    if (!branch) {
      return h(
        'div',
        { class: 'empty-card' },
        'Pilih cabang untuk melihat alamat dan jam operasional.',
      );
    }

    const coords =
      branch.latitude !== null && branch.longitude !== null
        ? `${branch.latitude}, ${branch.longitude}`
        : null;
    const areaMeta = [branch.district, branch.city, branch.province].filter(Boolean).join(' · ');

    return h(
      'article',
      { class: 'card' },
      h(
        'div',
        { class: 'card__head' },
        h(
          'div',
          {},
          h(
            'div',
            { class: 'branch-kicker' },
            branch.branchNumber !== null &&
              h('span', { class: 'code-pill' }, `Cabang #${branch.branchNumber}`),
            branch.id !== null && h('span', { class: 'muted' }, `ID ${branch.id}`),
            h('span', { class: 'muted' }, `· ${branch.region}`),
          ),
          h('h3', { class: 'card__title' }, branch.name),
        ),
        h(
          'div',
          { class: 'head-actions' },
          branch.mapLink &&
            h(
              'a',
              {
                class: 'btn btn--ghost btn--sm',
                href: branch.mapLink,
                target: '_blank',
                rel: 'noopener noreferrer',
              },
              'Buka Peta',
            ),
          h(
            'button',
            {
              type: 'button',
              class: 'btn btn--secondary btn--sm',
              onclick: () => copyAddress(branch),
            },
            'Salin Alamat',
          ),
        ),
      ),
      h('p', { class: 'address-line' }, branch.address),
      (areaMeta || branch.locality) && h('p', { class: 'muted' }, areaMeta || branch.locality),
      h(
        'dl',
        { class: 'meta-list' },
        detailRow('Telepon / WhatsApp', branch.phone),
        detailRow('Jam Operasional', branch.hours),
        detailRow('Catatan', branch.notes),
        detailRow('Koordinat', coords),
      ),
    );
  }

  function render() {
    if (!container) return;
    const { branches, branchesMeta, selectedBranchCode, selectedRegion } = store.getState();

    const regions = [...new Set(branches.map((b) => b.region))].sort((a, b) =>
      a.localeCompare(b, 'id'),
    );
    const term = search.trim().toLowerCase();
    const filtered = branches.filter(
      (b) =>
        (!selectedRegion || b.region === selectedRegion) &&
        (!term ||
          `${b.name} ${b.address} ${b.city ?? ''} ${b.branchNumber ?? ''}`
            .toLowerCase()
            .includes(term)),
    );
    const activeBranch = branches.find((b) => b.code === selectedBranchCode) ?? filtered[0] ?? null;
    const visible = filtered.slice(0, LIST_LIMIT);

    const searchInput = h('input', {
      type: 'search',
      class: 'input',
      placeholder: 'Cari nama, alamat, atau nomor cabang',
      value: search,
      'aria-label': 'Cari cabang',
      oninput: (event) => {
        search = event.target.value;
        render();
        const next = container.querySelector('input[type="search"]');
        next?.focus();
        next?.setSelectionRange(search.length, search.length);
      },
    });

    container.replaceChildren(
      h(
        'section',
        { class: 'stack' },
        h(
          'div',
          { class: 'card' },
          h(
            'div',
            { class: 'card__head' },
            h(
              'div',
              {},
              h('p', { class: 'eyebrow' }, 'Direktori Gerai'),
              h('h2', { class: 'card__title' }, 'Alamat Cabang REI'),
            ),
            h(
              'div',
              { class: 'head-actions' },
              sourceBadge(branchesMeta.source),
              h(
                'button',
                {
                  type: 'button',
                  class: 'btn btn--ghost btn--sm',
                  disabled: branchesMeta.loading,
                  onclick: () => onReloadBranches?.(),
                },
                branchesMeta.loading ? 'Memuat...' : 'Muat Ulang',
              ),
            ),
          ),
          branchesMeta.note && h('p', { class: 'muted' }, branchesMeta.note),
          branchesMeta.error &&
            h('div', { class: 'alert alert--error', role: 'alert' }, branchesMeta.error),
          h(
            'div',
            { class: 'field-row' },
            h(
              'div',
              { class: 'field' },
              h('label', { class: 'field__label', for: 'branch-region' }, 'Wilayah'),
              h(
                'select',
                {
                  id: 'branch-region',
                  class: 'select',
                  onchange: (event) => {
                    const region = event.target.value;
                    store.setSelectedRegion(region);
                    const inRegion = branches.filter((b) => !region || b.region === region);
                    if (inRegion[0] && !inRegion.some((b) => b.code === selectedBranchCode)) {
                      store.setSelectedBranchCode(inRegion[0].code);
                    }
                  },
                },
                h('option', { value: '' }, `Semua wilayah (${branches.length})`),
                regions.map((region) =>
                  h('option', { value: region, selected: region === selectedRegion }, region),
                ),
              ),
            ),
            h(
              'div',
              { class: 'field' },
              h('label', { class: 'field__label', for: 'branch-select' }, 'Pilih Cabang'),
              h(
                'select',
                {
                  id: 'branch-select',
                  class: 'select',
                  disabled: filtered.length === 0,
                  onchange: (event) => store.setSelectedBranchCode(event.target.value),
                },
                filtered.length === 0
                  ? h('option', { value: '' }, 'Tidak ada cabang')
                  : filtered.map((b) =>
                      h(
                        'option',
                        { value: b.code, selected: b.code === activeBranch?.code },
                        b.label,
                      ),
                    ),
              ),
            ),
          ),
          searchInput,
        ),
        renderDetailCard(activeBranch),
        filtered.length > 0 &&
          h(
            'div',
            { class: 'card' },
            h(
              'div',
              { class: 'list-head' },
              h('h3', { class: 'subhead' }, 'Daftar Cabang'),
              h(
                'span',
                { class: 'muted' },
                filtered.length > LIST_LIMIT
                  ? `${LIST_LIMIT} dari ${filtered.length} · persempit dengan pencarian`
                  : `${filtered.length} cabang`,
              ),
            ),
            h(
              'ul',
              { class: 'branch-list branch-list--scroll' },
              visible.map((b) => {
                const isSelected = b.code === activeBranch?.code;
                return h(
                  'li',
                  {},
                  h(
                    'button',
                    {
                      type: 'button',
                      class: `branch-item${isSelected ? ' is-selected' : ''}`,
                      'aria-pressed': isSelected ? 'true' : 'false',
                      onclick: () => store.setSelectedBranchCode(b.code),
                    },
                    h(
                      'div',
                      { class: 'branch-item__main' },
                      b.branchNumber !== null &&
                        h('span', { class: 'code-pill' }, `#${b.branchNumber}`),
                      h(
                        'div',
                        {},
                        h('strong', { class: 'branch-item__name' }, b.name),
                        h('span', { class: 'branch-item__sub' }, b.address),
                      ),
                    ),
                    h('span', { class: 'branch-item__region' }, b.region),
                  ),
                );
              }),
            ),
          ),
      ),
    );
  }

  return {
    mount(target) {
      container = target;
      render();
    },
    render,
  };
}
