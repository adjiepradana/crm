import { errorAlert, h, icon, toast } from '../dom.js';
import { DATA_MODES } from '../../../user-branch/js/config.js';
import {
  activateExistingAccount,
  getChannelMeta,
  getVerificationMeta,
  lookupAccount,
  registerAccount,
  simulateVerifyCustomer,
} from '../../../user-branch/js/services/authService.js';
import { fetchBranches } from '../../../user-branch/js/services/branchService.js';

const VERIFICATION_TONE = {
  VERIFIED: 'success',
  PENDING_VERIFICATION: 'warning',
  NEEDS_ACTIVATION: 'info',
  UNREGISTERED: 'neutral',
};

const CHANNEL_TONE = {
  STORE: 'gold',
  MOBILE_APP: 'success',
  ECOMMERCE: 'info',
  IONBIT: 'brand',
};

function verificationBadge(statusCode) {
  const meta = getVerificationMeta(statusCode);
  return h(
    'span',
    {
      class: `badge badge--${VERIFICATION_TONE[statusCode] ?? 'neutral'}`,
      title: meta.description,
    },
    meta.label,
  );
}

function channelBadges(channels = []) {
  if (!channels.length) return h('span', { class: 'muted' }, 'No linked channels yet');
  return h(
    'div',
    { class: 'btn-group' },
    channels.map((code) => {
      const meta = getChannelMeta(code);
      return h('span', { class: `badge badge--${CHANNEL_TONE[code] ?? 'neutral'}` }, meta.label);
    }),
  );
}

function textField({
  id,
  name,
  label,
  type = 'text',
  value = '',
  required = false,
  placeholder,
  minlength,
  maxlength,
  inputmode,
  autocomplete,
}) {
  return h(
    'div',
    { class: 'field' },
    h('label', { for: id }, label),
    h('input', {
      id,
      name,
      type,
      class: 'input',
      value,
      required,
      placeholder,
      minlength,
      maxlength,
      inputmode,
      autocomplete,
    }),
  );
}

/**
 * User Registration — integrated CRM sidebar view for Manda's module.
 * Uses the signed-in CRM session directly (`GET/POST/PATCH /api/v1/customers`)
 * + all 131 live REI branches (`branchService.js`) + IonBit cluster simulation.
 */
export async function renderUserRegistration(view) {
  let branches = [];
  let lookupResult = null;
  let completedUser = null;
  let identifierValue = '';

  const branchRes = await fetchBranches({ dataMode: DATA_MODES.AUTO }).catch(() => ({ items: [] }));
  branches = branchRes.items ?? [];

  function branchSelectField(id, selectedCode = '') {
    return h(
      'div',
      { class: 'field' },
      h('label', { for: id }, 'Preferred REI branch'),
      h(
        'select',
        { id, name: 'homeBranchCode', class: 'select' },
        h('option', { value: '' }, 'Select branch (optional)'),
        branches.map((b) =>
          h('option', { value: b.code, selected: b.code === selectedCode }, b.label ?? b.name),
        ),
      ),
    );
  }

  function renderCompletedCard(user) {
    const verification = getVerificationMeta(user.verificationStatus);
    const addressText = [user.addressLine, user.city, user.province, user.postalCode]
      .filter(Boolean)
      .join(', ');
    const chosenBranch = branches.find((b) => b.code === user.homeBranchCode);

    return h(
      'div',
      { class: 'card' },
      h(
        'div',
        { class: 'card__header' },
        h('h2', {}, icon('user-check'), user.fullName),
        verificationBadge(user.verificationStatus),
      ),
      h(
        'div',
        { class: 'card__body' },
        h('p', { class: 'muted' }, verification.description),
        h(
          'dl',
          { class: 'meta' },
          user.customerId &&
            h('div', {}, h('dt', {}, 'Customer ID'), h('dd', { class: 'num' }, user.customerId)),
          (user.phone || user.phoneMasked) &&
            h(
              'div',
              {},
              h('dt', {}, 'Phone'),
              h('dd', { class: 'num' }, user.phone || user.phoneMasked),
            ),
          user.email && h('div', {}, h('dt', {}, 'Email'), h('dd', {}, user.email)),
          chosenBranch &&
            h('div', {}, h('dt', {}, 'Preferred REI branch'), h('dd', {}, chosenBranch.label)),
          addressText && h('div', {}, h('dt', {}, 'Address'), h('dd', {}, addressText)),
          h(
            'div',
            {},
            h('dt', {}, 'Channels / Clusters'),
            h('dd', {}, channelBadges(user.channels)),
          ),
        ),
        h(
          'div',
          { class: 'btn-group' },
          user.verificationStatus === 'PENDING_VERIFICATION' &&
            h(
              'button',
              {
                type: 'button',
                class: 'btn btn--primary',
                onclick: () => {
                  completedUser = simulateVerifyCustomer(user);
                  toast('App verification status updated to Verified');
                  redraw();
                },
              },
              icon('circle-check'),
              'Simulate OTP Verification',
            ),
          user.savedInCrm &&
            user.customerId &&
            h(
              'a',
              { class: 'btn btn--ghost', href: `#/customers/${user.customerId}` },
              icon('forward'),
              'Open Customer Profile',
            ),
          h(
            'button',
            {
              type: 'button',
              class: 'btn btn--ghost',
              onclick: () => {
                completedUser = null;
                lookupResult = null;
                identifierValue = '';
                redraw();
              },
            },
            icon('user-plus'),
            'Register Another User',
          ),
        ),
      ),
    );
  }

  function renderRegistrationForm(result) {
    const isExisting = result.accountType === 'EXISTING';
    const acc = result.account ?? {};
    const defaultPhone =
      acc.phone || (result.identifier.type === 'phone' ? result.identifier.value : '');
    const defaultEmail =
      acc.email || (result.identifier.type === 'email' ? result.identifier.value : '');

    const errorSlot = h('div');
    const submitLabel = isExisting ? 'Activate & Update in CRM' : 'Register & Save to CRM';
    const submitBtn = h(
      'button',
      { type: 'submit', class: 'btn btn--primary' },
      icon(isExisting ? 'user-check' : 'user-plus'),
      submitLabel,
    );

    const form = h(
      'form',
      {
        class: 'settings-form',
        onsubmit: async (event) => {
          event.preventDefault();
          errorSlot.replaceChildren();
          const data = Object.fromEntries(new FormData(form));
          if (data.password !== data.confirmPassword) {
            errorSlot.replaceChildren(errorAlert({ message: 'The new passwords do not match.' }));
            return;
          }

          submitBtn.disabled = true;
          try {
            const res = isExisting
              ? await activateExistingAccount(
                  {
                    accountId: acc.customerId ?? acc.id,
                    fullName: data.fullName,
                    phone: defaultPhone,
                    email: data.email,
                    addressLine: data.addressLine,
                    city: data.city,
                    province: data.province,
                    postalCode: data.postalCode,
                    homeBranchCode: data.homeBranchCode,
                    channels: acc.channels,
                    otpCode: data.otpCode,
                    password: data.password,
                  },
                  { dataMode: DATA_MODES.AUTO },
                )
              : await registerAccount(
                  {
                    fullName: data.fullName,
                    phone: data.phone,
                    email: data.email,
                    addressLine: data.addressLine,
                    city: data.city,
                    province: data.province,
                    postalCode: data.postalCode,
                    homeBranchCode: data.homeBranchCode,
                    password: data.password,
                  },
                  { dataMode: DATA_MODES.AUTO },
                );

            completedUser = res.user;
            lookupResult = null;
            toast(
              isExisting
                ? 'Existing account activated and updated in CRM'
                : 'New user registered and saved to CRM',
            );
            redraw();
          } catch (error) {
            errorSlot.replaceChildren(errorAlert(error));
            submitBtn.disabled = false;
          }
        },
      },
      errorSlot,
      h(
        'div',
        { class: 'grid-2' },
        textField({
          id: 'ur-name',
          name: 'fullName',
          label: 'Full name',
          value: acc.fullName ?? '',
          required: true,
          minlength: 2,
          placeholder: 'Amanda Putri',
        }),
        textField({
          id: 'ur-phone',
          name: 'phone',
          label: 'Phone number',
          type: 'tel',
          value: defaultPhone,
          required: true,
          placeholder: '0812xxxxxxxx',
        }),
      ),
      h(
        'div',
        { class: 'grid-2' },
        textField({
          id: 'ur-email',
          name: 'email',
          label: 'Email',
          type: 'email',
          value: defaultEmail,
          placeholder: 'name@domain.id',
        }),
        branchSelectField('ur-branch', acc.homeBranchCode ?? ''),
      ),
      textField({
        id: 'ur-addr',
        name: 'addressLine',
        label: 'Address (optional)',
        value: acc.addressLine ?? '',
        placeholder: 'Street, RT/RW, sub-district',
      }),
      h(
        'div',
        { class: 'grid-2' },
        textField({
          id: 'ur-city',
          name: 'city',
          label: 'City / regency',
          value: acc.city ?? '',
          placeholder: 'Jakarta Pusat',
        }),
        textField({
          id: 'ur-prov',
          name: 'province',
          label: 'Province',
          value: acc.province ?? '',
          placeholder: 'DKI Jakarta',
        }),
      ),
      h(
        'div',
        { class: 'grid-2' },
        textField({
          id: 'ur-postal',
          name: 'postalCode',
          label: 'Postal code',
          value: acc.postalCode ?? '',
          inputmode: 'numeric',
          maxlength: 5,
          placeholder: '10330',
        }),
        isExisting
          ? textField({
              id: 'ur-otp',
              name: 'otpCode',
              label: 'OTP code (simulation)',
              inputmode: 'numeric',
              maxlength: 6,
              placeholder: '123456 for Verified',
            })
          : h('div'),
      ),
      h(
        'div',
        { class: 'grid-2' },
        textField({
          id: 'ur-pass',
          name: 'password',
          label: 'New password',
          type: 'password',
          required: true,
          minlength: 10,
          placeholder: 'Min. 10 characters (letters & numbers)',
          autocomplete: 'new-password',
        }),
        textField({
          id: 'ur-confirm',
          name: 'confirmPassword',
          label: 'Confirm new password',
          type: 'password',
          required: true,
          minlength: 10,
          placeholder: 'Repeat password',
          autocomplete: 'new-password',
        }),
      ),
      submitBtn,
    );

    return h(
      'div',
      { class: 'card' },
      h(
        'div',
        { class: 'card__header' },
        h(
          'h2',
          {},
          icon(isExisting ? 'user-check' : 'user-plus'),
          isExisting
            ? `Existing Account · ${acc.fullName || defaultPhone}`
            : 'New User Registration',
        ),
        verificationBadge(result.verificationStatus),
      ),
      h(
        'div',
        { class: 'card__body' },
        h('p', { class: 'muted' }, result.note),
        h(
          'div',
          { class: 'field' },
          h('label', {}, 'Channels / Clusters'),
          channelBadges(result.channels),
        ),
        form,
      ),
    );
  }

  function redraw() {
    if (completedUser) {
      view.replaceChildren(renderCompletedCard(completedUser));
      return;
    }

    const errorSlot = h('div');
    const phoneInput = h('input', {
      id: 'ur-lookup',
      name: 'identifier',
      type: 'text',
      class: 'input',
      required: true,
      value: identifierValue,
      placeholder: 'Phone number (e.g. 081234567801 or a new number)',
      'aria-label': 'Phone number',
    });
    const checkBtn = h(
      'button',
      { type: 'submit', class: 'btn btn--primary' },
      icon('user-check'),
      'Check Account',
    );

    const lookupForm = h(
      'form',
      {
        class: 'toolbar',
        onsubmit: async (event) => {
          event.preventDefault();
          errorSlot.replaceChildren();
          identifierValue = phoneInput.value.trim();
          checkBtn.disabled = true;
          try {
            lookupResult = await lookupAccount(identifierValue, { dataMode: DATA_MODES.AUTO });
            redraw();
          } catch (error) {
            errorSlot.replaceChildren(errorAlert(error));
            checkBtn.disabled = false;
          }
        },
      },
      phoneInput,
      checkBtn,
    );

    const lookupCard = h(
      'div',
      { class: 'card' },
      h('div', { class: 'card__header' }, h('h2', {}, icon('user-plus'), 'Check Phone Number')),
      h(
        'div',
        { class: 'card__body' },
        h(
          'p',
          { class: 'muted' },
          'Checks existing customers in the CRM database (Store, Mobile App, E-Commerce, plus IonBit simulation) before registering a new user.',
        ),
        lookupForm,
        errorSlot,
      ),
    );

    view.replaceChildren(lookupCard, lookupResult && renderRegistrationForm(lookupResult));
  }

  redraw();
}
