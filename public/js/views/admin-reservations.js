import { api } from '../api.js';
import { state } from '../store.js';
import {
  escapeHtml,
  formatDate,
  formatMoney,
  loadingHtml,
  ringName,
  setContent,
  showErrorPage,
  statusBadge,
} from '../ui.js';
import { renderForbidden } from './auth.js';

function buildHash(values) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) {
    if (!value) continue;
    search.set(key, String(value));
  }
  const text = search.toString();
  return `#/admin/reservations${text ? `?${text}` : ''}`;
}

export async function renderAdminReservations(query) {
  if (state.user?.role !== 'admin') return renderForbidden();

  setContent(loadingHtml('Loading reservations…'));
  const values = {
    status: query.get('status') ?? '',
    search: query.get('search') ?? '',
    page: query.get('page') ?? '1',
  };

  let data;
  try {
    data = await api.adminReservations({ ...values, pageSize: 20 });
  } catch (error) {
    showErrorPage(error, () => renderAdminReservations(query));
    return;
  }

  const rows = data.data.length
    ? data.data
        .map(
          (reservation) => `
            <tr>
              <td class="mono">#${reservation.id}</td>
              <td>
                ${escapeHtml(reservation.user?.name ?? '—')}<br />
                <span class="muted small">${escapeHtml(reservation.user?.email ?? '')} · ${escapeHtml(
                  reservation.user?.tier ?? '',
                )}</span>
              </td>
              <td>${escapeHtml(reservation.event?.title ?? '—')}</td>
              <td>${escapeHtml(ringName(reservation.ring))}<br /><span class="muted small">${reservation.quantity} seat(s)</span></td>
              <td class="nowrap">${formatMoney(reservation.totalPrice)}</td>
              <td>${statusBadge(reservation.status)}</td>
              <td class="nowrap">${escapeHtml(formatDate(reservation.createdAt))}</td>
              <td><a class="btn btn-sm" href="#/admin/audit/timeline/${reservation.id}">History</a></td>
            </tr>
          `,
        )
        .join('')
    : `<tr><td colspan="8" class="muted">No reservations match these filters.</td></tr>`;

  const page = data.pagination.page;
  const totalPages = data.pagination.totalPages;
  const prev = page > 1 ? buildHash({ ...values, page: page - 1 }) : null;
  const next = page < totalPages ? buildHash({ ...values, page: page + 1 }) : null;

  setContent(`
    <div class="tabs">
      <a href="#/admin/events">Events</a>
      <a class="active" href="#/admin/reservations">Reservations</a>
      <a href="#/admin/audit">Audit log</a>
    </div>
    <div class="page-head">
      <div>
        <h1>Reservations</h1>
        <p class="muted">Inspect holds, confirmed orders, cancellations, and expired reservations.</p>
      </div>
    </div>

    <form id="admin-reservation-filters" class="filters panel" style="padding:0.9rem">
      <div class="form-row wide">
        <label for="search">Search member</label>
        <input id="search" name="search" type="search" value="${escapeHtml(values.search)}" placeholder="Name or email" />
      </div>
      <div class="form-row">
        <label for="status">Status</label>
        <select id="status" name="status">
          <option value="">All</option>
          ${['HELD', 'CONFIRMED', 'EXPIRED', 'CANCELLED']
            .map(
              (status) =>
                `<option value="${status}" ${values.status === status ? 'selected' : ''}>${status}</option>`,
            )
            .join('')}
        </select>
      </div>
      <button class="btn" type="submit">Apply</button>
    </form>

    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>ID</th><th>Member</th><th>Event</th><th>Ring</th><th>Total</th><th>Status</th><th>Created</th><th></th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    </div>

    <div class="pagination">
      <span class="muted small">Page ${page} of ${totalPages} · ${data.pagination.total} reservation(s)</span>
      <div class="actions-row">
        ${prev ? `<a class="btn btn-sm" href="${prev}">Previous</a>` : ''}
        ${next ? `<a class="btn btn-sm" href="${next}">Next</a>` : ''}
      </div>
    </div>
  `);

  document
    .getElementById('admin-reservation-filters')
    .addEventListener('submit', (event) => {
      event.preventDefault();
      const formData = new FormData(event.target);
      window.location.hash = buildHash({
        search: formData.get('search'),
        status: formData.get('status'),
        page: 1,
      });
    });
}
