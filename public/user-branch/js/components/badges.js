import { getChannelMeta, getVerificationMeta } from '../services/authService.js';
import { h } from './dom.js';

/** Badge status verifikasi aplikasi (Terverifikasi / Menunggu Verifikasi / Perlu Aktivasi / Baru). */
export function verificationBadge(statusCode, { compact = false } = {}) {
  const meta = getVerificationMeta(statusCode);
  return h(
    'span',
    {
      class: `badge badge--${meta.tone}`,
      title: meta.description,
    },
    h('span', { class: 'badge__dot', 'aria-hidden': 'true' }),
    compact ? meta.shortLabel : meta.label,
  );
}

/** Badge sumber kanal / klaster akun (Cabang/STORE, ECOMMERCE, MOBILE_APP, IonBit). */
export function channelBadge(channelCode) {
  const meta = getChannelMeta(channelCode);
  return h('span', { class: `chip chip--${meta.tone}` }, meta.label);
}

/** Daftar badge kanal dengan fallback bersih jika user belum masuk kanal mana pun. */
export function channelBadgeList(channels = []) {
  if (!channels || channels.length === 0) {
    return h('span', { class: 'chip chip--neutral' }, 'Belum ada kanal tertaut');
  }
  return h(
    'div',
    { class: 'chip-row' },
    channels.map((code) => channelBadge(code)),
  );
}

/** Indikator sumber data cabang (API REI Live / Mock / Error). */
export function sourceBadge(source) {
  const MAP = {
    live: { label: 'API REI Live', tone: 'success' },
    mock: { label: 'Data Mock', tone: 'neutral' },
    error: { label: 'API Tidak Terhubung', tone: 'warning' },
  };
  const meta = MAP[source] ?? MAP.mock;
  return h(
    'span',
    { class: `badge badge--${meta.tone}` },
    h('span', { class: 'badge__dot', 'aria-hidden': 'true' }),
    meta.label,
  );
}
