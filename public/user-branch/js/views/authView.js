import { DATA_MODES } from '../config.js';
import { channelBadgeList, verificationBadge } from '../components/badges.js';
import { h, showToast } from '../components/dom.js';
import {
  activateExistingAccount,
  connectStaffSession,
  disconnectStaffSession,
  getVerificationMeta,
  loginCustomer,
  lookupAccount,
  registerAccount,
  simulateVerifyCustomer,
} from '../services/authService.js';
import { QUICK_TEST_IDENTIFIERS } from '../services/mockData.js';

/**
 * View Single Page untuk modul Registrasi & Login User:
 * - Koneksi opsional ke DB CRM lokal (`GET/POST/PATCH /api/v1/customers`) agar
 *   cek nomor HP dan pendaftaran nasabah benar-benar tersimpan ke PostgreSQL.
 * - Alur bertahap: Cek No. HP/Email -> Deteksi User Baru vs Akun Lama
 *   (Cabang/STORE, E-Commerce, Mobile App, IonBit) -> Form Registrasi / Aktivasi / Login.
 */
export function createAuthView({ store, onAuthChanged, onNavigateBranches }) {
  const local = {
    mode: 'lookup', // 'lookup' | 'connect-crm'
    identifierInput: '',
    lookupResult: null,
    lookupError: null,
    lookupBusy: false,
  };

  let container = null;

  function renderErrorAlert(message) {
    return h('div', { class: 'alert alert--error', role: 'alert' }, message);
  }

  async function runLookup(rawValue) {
    local.identifierInput = rawValue;
    local.lookupError = null;
    local.lookupBusy = true;
    render();
    try {
      const { dataMode } = store.getState();
      local.lookupResult = await lookupAccount(rawValue, { dataMode });
    } catch (error) {
      local.lookupResult = null;
      local.lookupError = error.message;
    } finally {
      local.lookupBusy = false;
      render();
    }
  }

  function buildBranchOptions(selectedCode = '') {
    const { branches } = store.getState();
    return [
      h('option', { value: '' }, 'Pilih cabang pilihan (opsional)'),
      ...branches.map((branch) =>
        h(
          'option',
          { value: branch.code, selected: branch.code === selectedCode },
          branch.label ?? branch.name,
        ),
      ),
    ];
  }

  function renderCrmConnectionControl() {
    const { staffSession } = store.getState();
    if (staffSession) {
      return h(
        'div',
        { class: 'head-actions' },
        h(
          'span',
          { class: 'badge badge--success', title: `Terhubung sebagai ${staffSession.email}` },
          h('span', { class: 'badge__dot', 'aria-hidden': 'true' }),
          'DB CRM Terhubung',
        ),
        h(
          'button',
          {
            type: 'button',
            class: 'link-btn',
            onclick: async () => {
              await disconnectStaffSession();
              store.setStaffSession(null);
              local.lookupResult = null;
              showToast('Koneksi DB CRM diputus (kembali ke mode mock).');
            },
          },
          'Putus',
        ),
      );
    }

    return h(
      'button',
      {
        type: 'button',
        class: 'link-btn',
        onclick: () => {
          local.mode = 'connect-crm';
          render();
        },
      },
      'Hubungkan DB CRM',
    );
  }

  function renderAddressFields(prefix, defaults = {}) {
    return [
      h(
        'div',
        { class: 'field' },
        h(
          'label',
          { class: 'field__label', for: `${prefix}-addr` },
          'Alamat Domisili / Pengiriman (opsional)',
        ),
        h('input', {
          id: `${prefix}-addr`,
          name: 'addressLine',
          type: 'text',
          class: 'input',
          value: defaults.addressLine ?? '',
          placeholder: 'Jl. Merdeka No. 10, RT 01/02',
          autocomplete: 'street-address',
        }),
      ),
      h(
        'div',
        { class: 'field-row' },
        h(
          'div',
          { class: 'field' },
          h('label', { class: 'field__label', for: `${prefix}-city` }, 'Kota / Kabupaten'),
          h('input', {
            id: `${prefix}-city`,
            name: 'city',
            type: 'text',
            class: 'input',
            value: defaults.city ?? '',
            placeholder: 'Contoh: Jakarta Pusat',
          }),
        ),
        h(
          'div',
          { class: 'field' },
          h('label', { class: 'field__label', for: `${prefix}-prov` }, 'Provinsi'),
          h('input', {
            id: `${prefix}-prov`,
            name: 'province',
            type: 'text',
            class: 'input',
            value: defaults.province ?? '',
            placeholder: 'Contoh: DKI Jakarta',
          }),
        ),
      ),
      h(
        'div',
        { class: 'field' },
        h('label', { class: 'field__label', for: `${prefix}-postal` }, 'Kode Pos (5 digit)'),
        h('input', {
          id: `${prefix}-postal`,
          name: 'postalCode',
          type: 'text',
          inputmode: 'numeric',
          maxlength: 5,
          class: 'input',
          value: defaults.postalCode ?? '',
          placeholder: 'Contoh: 10330',
          autocomplete: 'postal-code',
        }),
      ),
    ];
  }

  function renderSessionCard(user) {
    const verification = getVerificationMeta(user.verificationStatus);
    const canSimulateOtp = user.verificationStatus === 'PENDING_VERIFICATION';
    const addressText = [user.addressLine, user.city, user.province, user.postalCode]
      .filter(Boolean)
      .join(', ');

    return h(
      'section',
      { class: 'card card--narrow' },
      h(
        'div',
        { class: 'card__head' },
        h(
          'div',
          {},
          h(
            'p',
            { class: 'eyebrow' },
            user.savedInCrm ? 'Tersimpan di Database CRM' : 'Sesi User (Mock)',
          ),
          h('h2', { class: 'card__title' }, user.fullName || 'Pengguna RajaEmas'),
        ),
        verificationBadge(user.verificationStatus),
      ),
      h('p', { class: 'muted' }, verification.description),
      h(
        'dl',
        { class: 'meta-grid' },
        user.customerId &&
          h(
            'div',
            { class: 'meta-item' },
            h('dt', {}, 'Customer ID'),
            h('dd', {}, user.customerId),
          ),
        (user.phone || user.phoneMasked) &&
          h(
            'div',
            { class: 'meta-item' },
            h('dt', {}, 'Nomor HP'),
            h('dd', {}, user.phone || user.phoneMasked),
          ),
        user.email &&
          h('div', { class: 'meta-item' }, h('dt', {}, 'Email'), h('dd', {}, user.email)),
        h(
          'div',
          { class: 'meta-item' },
          h('dt', {}, 'Cabang Pilihan'),
          h('dd', {}, user.homeBranchCode ? `Cabang #${user.homeBranchCode}` : 'Belum ditentukan'),
        ),
        addressText &&
          h('div', { class: 'meta-item' }, h('dt', {}, 'Alamat'), h('dd', {}, addressText)),
      ),
      h(
        'div',
        { class: 'section-block' },
        h('p', { class: 'field__label' }, 'Sumber Kanal / Clustering'),
        channelBadgeList(user.channels),
      ),
      h(
        'div',
        { class: 'action-row' },
        canSimulateOtp &&
          h(
            'button',
            {
              type: 'button',
              class: 'btn btn--primary',
              onclick: () => {
                const verified = simulateVerifyCustomer(user);
                if (verified) {
                  store.setCurrentUser(verified);
                  showToast(
                    'Status verifikasi aplikasi diperbarui menjadi Terverifikasi.',
                    'success',
                  );
                }
              },
            },
            'Simulasikan Verifikasi OTP',
          ),
        user.savedInCrm &&
          user.customerId &&
          h(
            'a',
            {
              class: 'btn btn--secondary',
              href: `../index.html#/customers/${user.customerId}`,
            },
            'Lihat di Customers CRM',
          ),
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn--secondary',
            onclick: () => onNavigateBranches?.(),
          },
          'Pilih Alamat Cabang',
        ),
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn--ghost',
            onclick: () => {
              store.setCurrentUser(null);
              local.lookupResult = null;
              local.lookupError = null;
              local.identifierInput = '';
            },
          },
          'Cek / Daftar User Lain',
        ),
      ),
    );
  }

  function renderRegisterForm(result) {
    const defaultPhone = result.identifier.type === 'phone' ? result.identifier.value : '';
    const defaultEmail = result.identifier.type === 'email' ? result.identifier.value : '';
    const isLiveCrm =
      Boolean(store.getState().staffSession) && store.getState().dataMode !== DATA_MODES.MOCK;
    const submitLabel = isLiveCrm ? 'Daftar & Simpan ke DB CRM' : 'Daftar Akun Baru (Mock)';

    const errorSlot = h('div');
    const submitBtn = h(
      'button',
      { type: 'submit', class: 'btn btn--primary btn--full' },
      submitLabel,
    );

    const form = h(
      'form',
      {
        class: 'form-stack',
        onsubmit: async (event) => {
          event.preventDefault();
          errorSlot.replaceChildren();
          const password = form.elements.password.value;
          const confirm = form.elements.confirmPassword.value;
          if (password !== confirm) {
            errorSlot.replaceChildren(renderErrorAlert('Konfirmasi kata sandi tidak sama.'));
            return;
          }

          submitBtn.disabled = true;
          submitBtn.textContent = 'Menyimpan...';
          try {
            const { dataMode } = store.getState();
            const res = await registerAccount(
              {
                fullName: form.elements.fullName.value,
                phone: form.elements.phone.value,
                email: form.elements.email.value,
                addressLine: form.elements.addressLine.value,
                city: form.elements.city.value,
                province: form.elements.province.value,
                postalCode: form.elements.postalCode.value,
                homeBranchCode: form.elements.homeBranchCode.value,
                password,
              },
              { dataMode },
            );
            local.lookupResult = null;
            store.setCurrentUser(res.user);
            showToast(
              res.source === 'crm-db'
                ? 'User baru berhasil disimpan ke database CRM (PostgreSQL).'
                : 'Registrasi akun baru berhasil (mode mock).',
              'success',
            );
            await onAuthChanged?.();
          } catch (error) {
            errorSlot.replaceChildren(renderErrorAlert(error.message));
            submitBtn.disabled = false;
            submitBtn.textContent = submitLabel;
          }
        },
      },
      h('h3', { class: 'subhead' }, 'Lengkapi Registrasi User Baru'),
      errorSlot,
      h(
        'div',
        { class: 'field' },
        h('label', { class: 'field__label', for: 'reg-name' }, 'Nama Lengkap'),
        h('input', {
          id: 'reg-name',
          name: 'fullName',
          type: 'text',
          class: 'input',
          required: true,
          minlength: 2,
          placeholder: 'Contoh: Amanda Putri',
          autocomplete: 'name',
        }),
      ),
      h(
        'div',
        { class: 'field-row' },
        h(
          'div',
          { class: 'field' },
          h('label', { class: 'field__label', for: 'reg-phone' }, 'Nomor HP'),
          h('input', {
            id: 'reg-phone',
            name: 'phone',
            type: 'tel',
            class: 'input',
            required: true,
            value: defaultPhone,
            placeholder: '0812xxxxxxxx',
            autocomplete: 'tel',
          }),
        ),
        h(
          'div',
          { class: 'field' },
          h('label', { class: 'field__label', for: 'reg-email' }, 'Email (opsional)'),
          h('input', {
            id: 'reg-email',
            name: 'email',
            type: 'email',
            class: 'input',
            value: defaultEmail,
            placeholder: 'nama@email.id',
            autocomplete: 'email',
          }),
        ),
      ),
      ...renderAddressFields('reg'),
      h(
        'div',
        { class: 'field' },
        h('label', { class: 'field__label', for: 'reg-branch' }, 'Cabang Pilihan (131 Cabang REI)'),
        h(
          'select',
          { id: 'reg-branch', name: 'homeBranchCode', class: 'select' },
          buildBranchOptions(store.getState().selectedBranchCode),
        ),
      ),
      h(
        'div',
        { class: 'field-row' },
        h(
          'div',
          { class: 'field' },
          h('label', { class: 'field__label', for: 'reg-pass' }, 'Kata Sandi'),
          h('input', {
            id: 'reg-pass',
            name: 'password',
            type: 'password',
            class: 'input',
            required: true,
            minlength: 10,
            placeholder: 'Min. 10 karakter (huruf & angka)',
            autocomplete: 'new-password',
          }),
        ),
        h(
          'div',
          { class: 'field' },
          h('label', { class: 'field__label', for: 'reg-confirm' }, 'Ulangi Kata Sandi'),
          h('input', {
            id: 'reg-confirm',
            name: 'confirmPassword',
            type: 'password',
            class: 'input',
            required: true,
            minlength: 10,
            placeholder: 'Ketik ulang kata sandi',
            autocomplete: 'new-password',
          }),
        ),
      ),
      submitBtn,
    );

    return form;
  }

  function renderActivationForm(result) {
    const account = result.account;
    const errorSlot = h('div');
    const submitLabel = account.savedInCrm
      ? 'Aktifkan & Perbarui Data di CRM'
      : 'Aktifkan & Tautkan Akun';
    const submitBtn = h(
      'button',
      { type: 'submit', class: 'btn btn--primary btn--full' },
      submitLabel,
    );

    const form = h(
      'form',
      {
        class: 'form-stack',
        onsubmit: async (event) => {
          event.preventDefault();
          errorSlot.replaceChildren();
          const password = form.elements.password.value;
          const confirm = form.elements.confirmPassword.value;
          if (password !== confirm) {
            errorSlot.replaceChildren(renderErrorAlert('Konfirmasi kata sandi tidak sama.'));
            return;
          }

          submitBtn.disabled = true;
          submitBtn.textContent = 'Mengaktifkan...';
          try {
            const { dataMode } = store.getState();
            const res = await activateExistingAccount(
              {
                accountId: account.customerId ?? account.id,
                fullName: form.elements.fullName.value,
                phone: account.phone,
                email: form.elements.email.value,
                addressLine: form.elements.addressLine.value,
                city: form.elements.city.value,
                province: form.elements.province.value,
                postalCode: form.elements.postalCode.value,
                homeBranchCode: form.elements.homeBranchCode.value,
                channels: account.channels,
                otpCode: form.elements.otpCode.value,
                password,
              },
              { dataMode },
            );
            local.lookupResult = null;
            store.setCurrentUser(res.user);
            showToast(
              res.source === 'crm-db'
                ? 'Profil akun lama diperbarui di DB CRM & diaktifkan.'
                : 'Aktivasi akun lama berhasil (mode mock).',
              'success',
            );
            await onAuthChanged?.();
          } catch (error) {
            errorSlot.replaceChildren(renderErrorAlert(error.message));
            submitBtn.disabled = false;
            submitBtn.textContent = submitLabel;
          }
        },
      },
      h('h3', { class: 'subhead' }, 'Aktivasi & Lengkapi Profil Akun Lama'),
      errorSlot,
      h(
        'div',
        { class: 'field-row' },
        h(
          'div',
          { class: 'field' },
          h('label', { class: 'field__label', for: 'act-name' }, 'Nama Terdaftar'),
          h('input', {
            id: 'act-name',
            name: 'fullName',
            type: 'text',
            class: 'input',
            required: true,
            value: account.fullName,
          }),
        ),
        h(
          'div',
          { class: 'field' },
          h('label', { class: 'field__label', for: 'act-email' }, 'Email'),
          h('input', {
            id: 'act-email',
            name: 'email',
            type: 'email',
            class: 'input',
            value: account.email,
            placeholder: 'nama@email.id',
          }),
        ),
      ),
      ...renderAddressFields('act', account),
      h(
        'div',
        { class: 'field-row' },
        h(
          'div',
          { class: 'field' },
          h('label', { class: 'field__label', for: 'act-branch' }, 'Cabang Pilihan'),
          h(
            'select',
            { id: 'act-branch', name: 'homeBranchCode', class: 'select' },
            buildBranchOptions(account.homeBranchCode),
          ),
        ),
        h(
          'div',
          { class: 'field' },
          h('label', { class: 'field__label', for: 'act-otp' }, 'Kode OTP (simulasi)'),
          h('input', {
            id: 'act-otp',
            name: 'otpCode',
            type: 'text',
            inputmode: 'numeric',
            maxlength: 6,
            class: 'input',
            placeholder: 'Isi 123456 agar langsung Terverifikasi',
          }),
        ),
      ),
      h(
        'div',
        { class: 'field-row' },
        h(
          'div',
          { class: 'field' },
          h('label', { class: 'field__label', for: 'act-pass' }, 'Buat Kata Sandi'),
          h('input', {
            id: 'act-pass',
            name: 'password',
            type: 'password',
            class: 'input',
            required: true,
            minlength: 10,
            placeholder: 'Min. 10 karakter (huruf & angka)',
            autocomplete: 'new-password',
          }),
        ),
        h(
          'div',
          { class: 'field' },
          h('label', { class: 'field__label', for: 'act-confirm' }, 'Ulangi Kata Sandi'),
          h('input', {
            id: 'act-confirm',
            name: 'confirmPassword',
            type: 'password',
            class: 'input',
            required: true,
            minlength: 10,
            placeholder: 'Ketik ulang kata sandi',
            autocomplete: 'new-password',
          }),
        ),
      ),
      submitBtn,
    );

    return form;
  }

  function renderCustomerLoginForm(result) {
    const prefill = result.account?.phone || result.account?.email || result.identifier.display;
    const errorSlot = h('div');
    const submitBtn = h(
      'button',
      { type: 'submit', class: 'btn btn--primary btn--full' },
      'Masuk Sebagai User Ini',
    );

    const form = h(
      'form',
      {
        class: 'form-stack',
        onsubmit: async (event) => {
          event.preventDefault();
          errorSlot.replaceChildren();
          submitBtn.disabled = true;
          submitBtn.textContent = 'Memverifikasi...';
          try {
            const res = await loginCustomer(
              {
                identifier: form.elements.identifier.value,
                password: form.elements.password.value,
              },
              { account: result.account },
            );
            local.lookupResult = null;
            store.setCurrentUser(res.user);
            showToast('Berhasil masuk ke sesi user.', 'success');
            await onAuthChanged?.();
          } catch (error) {
            errorSlot.replaceChildren(renderErrorAlert(error.message));
            submitBtn.disabled = false;
            submitBtn.textContent = 'Masuk Sebagai User Ini';
          }
        },
      },
      h('h3', { class: 'subhead' }, 'Akun Sudah Aktif — Masuk'),
      errorSlot,
      h(
        'div',
        { class: 'field' },
        h('label', { class: 'field__label', for: 'login-id' }, 'Nomor HP atau Email'),
        h('input', {
          id: 'login-id',
          name: 'identifier',
          type: 'text',
          class: 'input',
          required: true,
          value: prefill,
          autocomplete: 'username',
        }),
      ),
      h(
        'div',
        { class: 'field' },
        h('label', { class: 'field__label', for: 'login-pass' }, 'Kata Sandi'),
        h('input', {
          id: 'login-pass',
          name: 'password',
          type: 'password',
          class: 'input',
          required: true,
          minlength: 8,
          placeholder: 'Masukkan kata sandi (simulasi sampai API Auth IonBit siap)',
          autocomplete: 'current-password',
        }),
      ),
      submitBtn,
    );

    return form;
  }

  function renderLookupResult(result) {
    const isNew = result.accountType === 'NEW';
    const headline = isNew
      ? 'User Baru · Belum Terdaftar'
      : `Akun Lama Ditemukan${result.account?.fullName ? ` · ${result.account.fullName}` : ''}`;

    let contextualForm;
    if (isNew) {
      contextualForm = renderRegisterForm(result);
    } else if (!result.appActivated || result.verificationStatus === 'NEEDS_ACTIVATION') {
      contextualForm = renderActivationForm(result);
    } else {
      contextualForm = renderCustomerLoginForm(result);
    }

    return h(
      'div',
      { class: 'result-panel' },
      h(
        'div',
        { class: 'result-panel__top' },
        h(
          'div',
          {},
          h('p', { class: 'result-panel__title' }, headline),
          h('p', { class: 'muted' }, result.note),
        ),
        verificationBadge(result.verificationStatus),
      ),
      h(
        'div',
        { class: 'result-panel__meta' },
        h('span', { class: 'field__label' }, 'Deteksi Kanal / Klaster'),
        channelBadgeList(result.channels),
      ),
      h('hr', { class: 'divider' }),
      contextualForm,
    );
  }

  function renderLookupCard() {
    const { dataMode, staffSession } = store.getState();

    const lookupForm = h(
      'form',
      {
        class: 'inline-form',
        onsubmit: async (event) => {
          event.preventDefault();
          await runLookup(lookupForm.elements.identifier.value);
        },
      },
      h('input', {
        id: 'lookup-identifier',
        name: 'identifier',
        type: 'text',
        class: 'input',
        required: true,
        value: local.identifierInput,
        placeholder: 'Nomor HP (contoh: 081234567801 atau nomor baru)',
        'aria-label': 'Nomor HP atau Email',
      }),
      h(
        'button',
        { type: 'submit', class: 'btn btn--primary', disabled: local.lookupBusy },
        local.lookupBusy ? 'Memeriksa...' : 'Periksa Akun',
      ),
    );

    return h(
      'section',
      { class: 'card card--narrow' },
      h(
        'div',
        { class: 'card__head' },
        h(
          'div',
          {},
          h('p', { class: 'eyebrow' }, 'Registrasi & Aktivasi'),
          h('h2', { class: 'card__title' }, 'Cek Nomor HP atau Email'),
        ),
        renderCrmConnectionControl(),
      ),
      h(
        'p',
        { class: 'muted' },
        staffSession
          ? 'Terhubung ke database CRM REI (PostgreSQL) — nomor HP dicek live & registrasi baru langsung tersimpan ke menu Customers.'
          : 'Klik "Hubungkan DB CRM" agar cek nomor HP dan registrasi baru langsung tersimpan nyata ke database PostgreSQL lokal.',
      ),
      lookupForm,
      dataMode !== DATA_MODES.LIVE &&
        h(
          'div',
          { class: 'sample-bar' },
          h('span', { class: 'sample-bar__label' }, 'Uji cepat:'),
          ...QUICK_TEST_IDENTIFIERS.map((sample) =>
            h(
              'button',
              {
                type: 'button',
                class: 'sample-pill',
                onclick: () => runLookup(sample.value),
              },
              sample.label,
            ),
          ),
        ),
      local.lookupError && renderErrorAlert(local.lookupError),
      local.lookupResult && renderLookupResult(local.lookupResult),
    );
  }

  function renderConnectCrmCard() {
    const errorSlot = h('div');
    const submitBtn = h(
      'button',
      { type: 'submit', class: 'btn btn--primary btn--full' },
      'Hubungkan ke Database CRM',
    );

    const form = h(
      'form',
      {
        class: 'form-stack',
        onsubmit: async (event) => {
          event.preventDefault();
          errorSlot.replaceChildren();
          submitBtn.disabled = true;
          submitBtn.textContent = 'Menghubungkan...';
          try {
            const staff = await connectStaffSession({
              email: form.elements.email.value,
              password: form.elements.password.value,
            });
            store.setStaffSession(staff);
            local.mode = 'lookup';
            local.lookupResult = null;
            showToast(`Terhubung ke DB CRM sebagai ${staff.fullName}.`, 'success');
            render();
          } catch (error) {
            errorSlot.replaceChildren(renderErrorAlert(error.message));
            submitBtn.disabled = false;
            submitBtn.textContent = 'Hubungkan ke Database CRM';
          }
        },
      },
      errorSlot,
      h(
        'div',
        { class: 'field' },
        h('label', { class: 'field__label', for: 'staff-email' }, 'Email Staf CRM Lokal'),
        h('input', {
          id: 'staff-email',
          name: 'email',
          type: 'email',
          class: 'input',
          required: true,
          value: 'pusat@rajaemas.id',
          autocomplete: 'username',
        }),
      ),
      h(
        'div',
        { class: 'field' },
        h('label', { class: 'field__label', for: 'staff-pass' }, 'Kata Sandi'),
        h('input', {
          id: 'staff-pass',
          name: 'password',
          type: 'password',
          class: 'input',
          required: true,
          minlength: 8,
          placeholder: 'Kata sandi seed lokal',
          autocomplete: 'current-password',
        }),
      ),
      submitBtn,
    );

    return h(
      'section',
      { class: 'card card--narrow' },
      h(
        'div',
        { class: 'card__head' },
        h(
          'div',
          {},
          h('p', { class: 'eyebrow' }, 'Koneksi Backend Lokal'),
          h('h2', { class: 'card__title' }, 'Hubungkan ke Database CRM'),
        ),
        h(
          'button',
          {
            type: 'button',
            class: 'link-btn',
            onclick: () => {
              local.mode = 'lookup';
              render();
            },
          },
          'Kembali',
        ),
      ),
      h(
        'p',
        { class: 'muted' },
        'Masuk dengan akun staf lokal (mis. pusat@rajaemas.id) agar pengecekan & registrasi user langsung tersimpan ke tabel customers PostgreSQL.',
      ),
      form,
    );
  }

  function render() {
    if (!container) return;
    const { currentUser } = store.getState();

    if (currentUser) {
      container.replaceChildren(renderSessionCard(currentUser));
      return;
    }

    container.replaceChildren(
      local.mode === 'connect-crm' ? renderConnectCrmCard() : renderLookupCard(),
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
