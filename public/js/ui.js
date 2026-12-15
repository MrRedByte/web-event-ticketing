const RING_NAMES = { 1: 'Lower Ring', 2: 'Middle Ring', 3: 'Upper Ring' };

export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => {
    switch (char) {
      case '&':
        return '&amp;';
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      case '"':
        return '&quot;';
      case "'":
        return '&#39;';
      default:
        return char;
    }
  });
}

export function formatMoney(cents, currency = 'RON') {
  const value = Number(cents ?? 0) / 100;
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency,
      maximumFractionDigits: 0,
    }).format(value);
  } catch {
    return `${value.toFixed(0)} ${currency}`;
  }
}

export function formatDate(iso, withTime = true) {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('en-GB', {
    dateStyle: 'medium',
    ...(withTime ? { timeStyle: 'short' } : {}),
  }).format(date);
}

export function formatCountdown(iso) {
  if (!iso) return '—';
  const remaining = new Date(iso).getTime() - Date.now();
  if (Number.isNaN(remaining)) return '—';
  if (remaining <= 0) return 'expired';
  const totalSeconds = Math.floor(remaining / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) return `${hours}h ${String(minutes).padStart(2, '0')}m`;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

export function ringName(ring) {
  return RING_NAMES[ring] ?? `Ring ${ring}`;
}

export function statusBadge(status) {
  const safe = String(status ?? 'unknown').toLowerCase();
  return `<span class="badge badge-${escapeHtml(safe)}">${escapeHtml(status)}</span>`;
}

export function roleBadge(role) {
  const safe = String(role ?? 'system').toLowerCase();
  return `<span class="badge badge-${escapeHtml(safe)}">${escapeHtml(role)}</span>`;
}

let activeRouteHash = null;

/**
 * The router records the hash it is rendering. Async views that finish after the
 * user has navigated elsewhere would otherwise overwrite the current page, so
 * late writes from a stale route are dropped.
 */
export function setActiveRouteHash(hash) {
  activeRouteHash = hash;
}

export function setContent(html) {
  if (activeRouteHash !== null && window.location.hash !== activeRouteHash) return;
  const app = document.getElementById('app');
  if (app) app.innerHTML = html;
  window.scrollTo({ top: 0, behavior: 'instant' });
}

export function loadingHtml(label = 'Loading…') {
  return `<div class="loading"><span class="spinner" aria-hidden="true"></span><span>${escapeHtml(
    label,
  )}</span></div>`;
}

let toastTimer = null;

export function toast(message, type = 'info') {
  const element = document.getElementById('toast');
  if (!element) return;
  element.textContent = message;
  element.classList.toggle('error', type === 'error');
  element.hidden = false;
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    element.hidden = true;
  }, 3800);
}

export function showErrorPage(error, retry = null) {
  const details = error?.details
    ? `<code>${escapeHtml(JSON.stringify(error.details))}</code>`
    : error?.code
      ? `<code>${escapeHtml(error.code)}</code>`
      : '';
  setContent(`
    <section class="error-page">
      <h1>Something went wrong</h1>
      <p>${escapeHtml(error?.message ?? 'Unexpected error.')}</p>
      ${details}
      <div class="actions-row" style="justify-content:center;margin-top:1.25rem">
        ${retry ? '<button class="btn btn-primary" id="retry-button" type="button">Try again</button>' : ''}
        <a class="btn" href="#/events">Browse events</a>
      </div>
    </section>
  `);
  if (retry) document.getElementById('retry-button')?.addEventListener('click', retry);
}

export function setFormError(container, error) {
  if (!container) return;
  const details = Array.isArray(error?.details)
    ? `<ul>${error.details
        .map((item) => `<li>${escapeHtml(item.message ?? String(item))}</li>`)
        .join('')}</ul>`
    : '';
  container.innerHTML = `<strong>${escapeHtml(error?.message ?? 'Request failed.')}</strong>${details}`;
  container.classList.add('visible');
}

export function clearFormError(container) {
  if (!container) return;
  container.classList.remove('visible');
  container.textContent = '';
}

export async function withBusy(button, busyLabel, work) {
  if (!button) return work();
  const original = button.textContent;
  button.disabled = true;
  button.textContent = busyLabel;
  try {
    return await work();
  } finally {
    if (button.isConnected) {
      button.disabled = false;
      button.textContent = original;
    }
  }
}

export function queryFromForm(form) {
  return Object.fromEntries(new FormData(form).entries());
}
