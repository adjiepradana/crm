/**
 * Utilitas DOM ringan tanpa `innerHTML` (aman terhadap XSS dan patuh CSP `style-src 'self'`).
 */
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props ?? {})) {
    if (value === undefined || value === null || value === false) continue;
    if (key === 'class') el.className = value;
    else if (key === 'dataset') Object.assign(el.dataset, value);
    else if (key.startsWith('on') && typeof value === 'function') {
      el.addEventListener(key.slice(2).toLowerCase(), value);
    } else if (value === true) el.setAttribute(key, '');
    else el.setAttribute(key, String(value));
  }

  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false) continue;
    el.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return el;
}

/** Menampilkan notifikasi toast singkat di sudut kanan bawah. */
export function showToast(message, tone = 'info') {
  const host = document.getElementById('toast-host');
  if (!host) return;
  const item = h(
    'div',
    { class: `toast toast--${tone}`, role: 'status' },
    h('span', { class: 'toast__dot', 'aria-hidden': 'true' }),
    h('span', {}, message),
  );
  host.append(item);
  window.setTimeout(() => item.remove(), 3600);
}
