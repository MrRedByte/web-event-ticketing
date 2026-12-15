import { api } from '../api.js';
import { state } from '../store.js';
import {
  escapeHtml,
  formatDate,
  loadingHtml,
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
  return `#/admin/audit${text ? `?${text}` : ''}`;
}

export async function renderAdminAudit(query) {
  if (state.user?.role !== 'admin') return renderForbidden();

  setContent(loadingHtml('Loading audit log…'));
  const values = {
    action: query.get('action') ?? '',
    entityType: query.get('entityType') ?? '',
    outcome: query.get('outcome') ?? '',
    reservationId: query.get('reservationId') ?? '',
    page: query.get('page') ?? '1',
  };

  let data;
  try {
    data = await api.adminAudit({ ...values, pageSize: 20 });
  } catch (error) {
    showErrorPage(error, () => renderAdminAudit(query));
    return;
  }

  const rows = data.data.length
    ? data.data
        .map(
          (log) => `
            <tr>
              <td class="nowrap">${escapeHtml(formatDate(log.createdAt))}</td>
              <td>
                ${escapeHtml(log.actor?.name ?? 'System')}<br />
                <span class="muted small">${escapeHtml(log.actor?.email ?? log.actorRole)}</span>
              </td>
              <td>
                <span class="mono">${escapeHtml(log.action)}</span><br />
                <span class="muted small">${escapeHtml(log.entityType)} #${escapeHtml(log.entityId ?? '—')}</span>
              </td>
              <td>${statusBadge(log.outcome)}</td>
              <td>
                <details>
                  <summary class="muted small">Details</summary>
                  <pre>${escapeHtml(JSON.stringify(log.details, null, 2))}</pre>
                </details>
              </td>
              <td>
                ${
                  log.reservationId
                    ? `<a class="btn btn-sm" href="#/admin/audit/timeline/${log.reservationId}">History</a>`
                    : '—'
                }
              </td>
            </tr>
          `,
        )
        .join('')
    : `<tr><td colspan="6" class="muted">No audit entries match these filters.</td></tr>`;

  const page = data.pagination.page;
  const totalPages = data.pagination.totalPages;
  const prev = page > 1 ? buildHash({ ...values, page: page - 1 }) : null;
  const next = page < totalPages ? buildHash({ ...values, page: page + 1 }) : null;

  setContent(`
    <div class="tabs">
      <a href="#/admin/events">Events</a>
      <a href="#/admin/reservations">Reservations</a>
      <a class="active" href="#/admin/audit">Audit log</a>
    </div>
    <div class="page-head">
      <div>
        <h1>Audit log</h1>
        <p class="muted">Append-only record of important actions. Rows cannot be edited or deleted through the API.</p>
      </div>
    </div>

    <form id="admin-audit-filters" class="filters panel" style="padding:0.9rem">
      <div class="form-row wide">
        <label for="action">Action</label>
        <input id="action" name="action" type="search" value="${escapeHtml(values.action)}" placeholder="e.g. reservation.confirmed" />
      </div>
      <div class="form-row">
        <label for="entityType">Entity type</label>
        <input id="entityType" name="entityType" type="search" value="${escapeHtml(values.entityType)}" placeholder="reservation" />
      </div>
      <div class="form-row">
        <label for="outcome">Outcome</label>
        <select id="outcome" name="outcome">
          <option value="">All</option>
          <option value="success" ${values.outcome === 'success' ? 'selected' : ''}>Success</option>
          <option value="failure" ${values.outcome === 'failure' ? 'selected' : ''}>Failure</option>
        </select>
      </div>
      <div class="form-row">
        <label for="reservationId">Reservation ID</label>
        <input id="reservationId" name="reservationId" type="number" min="1" value="${escapeHtml(values.reservationId)}" />
      </div>
      <button class="btn" type="submit">Apply</button>
    </form>

    <div class="table-wrap">
      <table>
        <thead>
          <tr><th>Time</th><th>Actor</th><th>Action / object</th><th>Outcome</th><th>Details</th><th></th></tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    </div>

    <div class="pagination">
      <span class="muted small">Page ${page} of ${totalPages} · ${data.pagination.total} entries</span>
      <div class="actions-row">
        ${prev ? `<a class="btn btn-sm" href="${prev}">Previous</a>` : ''}
        ${next ? `<a class="btn btn-sm" href="${next}">Next</a>` : ''}
      </div>
    </div>
  `);

  document.getElementById('admin-audit-filters').addEventListener('submit', (event) => {
    event.preventDefault();
    const formData = new FormData(event.target);
    window.location.hash = buildHash({
      action: formData.get('action'),
      entityType: formData.get('entityType'),
      outcome: formData.get('outcome'),
      reservationId: formData.get('reservationId'),
      page: 1,
    });
  });
}
