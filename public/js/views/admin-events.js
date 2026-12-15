import { api } from '../api.js';
import { state } from '../store.js';
import {
  escapeHtml,
  formatDate,
  loadingHtml,
  setContent,
  showErrorPage,
  statusBadge,
  toast,
  withBusy,
} from '../ui.js';
import { renderForbidden } from './auth.js';

function buildHash(values) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) {
    if (!value) continue;
    search.set(key, String(value));
  }
  const text = search.toString();
  return `#/admin/events${text ? `?${text}` : ''}`;
}

export async function renderAdminEvents(query) {
  if (state.user?.role !== 'admin') return renderForbidden();

  setContent(loadingHtml('Loading events…'));
  const values = {
    search: query.get('search') ?? '',
    status: query.get('status') ?? '',
    page: query.get('page') ?? '1',
  };

  let data;
  try {
    data = await api.adminEvents({ ...values, pageSize: 20 });
  } catch (error) {
    showErrorPage(error, () => renderAdminEvents(query));
    return;
  }

  const rows = data.data.length
    ? data.data
        .map((event) => {
          const actions = [];
          if (event.status === 'draft') {
            actions.push(
              `<button class="btn btn-sm" data-publish="${event.id}" type="button">Publish</button>`,
            );
          }
          if (event.status !== 'cancelled') {
            actions.push(
              `<button class="btn btn-sm btn-danger" data-cancel="${event.id}" type="button">Cancel</button>`,
            );
          }
          return `
            <tr>
              <td>
                <strong>${escapeHtml(event.title)}</strong><br />
                <span class="muted small">${escapeHtml(formatDate(event.createdAt))}</span>
              </td>
              <td class="nowrap">${escapeHtml(formatDate(event.startsAt))}</td>
              <td>${statusBadge(event.status)}</td>
              <td>
                ${event.rings
                  .filter((ring) => ring.capacity > 0)
                  .map(
                    (ring) =>
                      `<span class="chip">R${ring.ring}: ${ring.available.toLocaleString('en-US')}/${ring.capacity.toLocaleString('en-US')}</span>`,
                  )
                  .join(' ')}
              </td>
              <td><div class="actions-row">${actions.join('') || '—'}</div></td>
            </tr>
          `;
        })
        .join('')
    : `<tr><td colspan="5" class="muted">No events match these filters.</td></tr>`;

  const page = data.pagination.page;
  const totalPages = data.pagination.totalPages;
  const prev = page > 1 ? buildHash({ ...values, page: page - 1 }) : null;
  const next = page < totalPages ? buildHash({ ...values, page: page + 1 }) : null;

  setContent(`
    <div class="tabs">
      <a class="active" href="#/admin/events">Events</a>
      <a href="#/admin/reservations">Reservations</a>
      <a href="#/admin/audit">Audit log</a>
    </div>
    <div class="page-head">
      <div>
        <h1>Event administration</h1>
        <p class="muted">Create events, publish them, or cancel them. Published events are visible to members.</p>
      </div>
      <a class="btn btn-primary" href="#/admin/events/new" data-testid="new-event-link">New event</a>
    </div>

    <form id="admin-event-filters" class="filters panel" style="padding:0.9rem">
      <div class="form-row wide">
        <label for="search">Search</label>
        <input id="search" name="search" type="search" value="${escapeHtml(values.search)}" placeholder="Event title" />
      </div>
      <div class="form-row">
        <label for="status">Status</label>
        <select id="status" name="status">
          <option value="">All</option>
          <option value="draft" ${values.status === 'draft' ? 'selected' : ''}>Draft</option>
          <option value="published" ${values.status === 'published' ? 'selected' : ''}>Published</option>
          <option value="cancelled" ${values.status === 'cancelled' ? 'selected' : ''}>Cancelled</option>
        </select>
      </div>
      <button class="btn" type="submit">Apply</button>
    </form>

    <div class="table-wrap">
      <table>
        <thead>
          <tr><th>Event</th><th>Starts</th><th>Status</th><th>Availability</th><th>Actions</th></tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    </div>

    <div class="pagination">
      <span class="muted small">Page ${page} of ${totalPages}</span>
      <div class="actions-row">
        ${prev ? `<a class="btn btn-sm" href="${prev}">Previous</a>` : ''}
        ${next ? `<a class="btn btn-sm" href="${next}">Next</a>` : ''}
      </div>
    </div>
  `);

  document.getElementById('admin-event-filters').addEventListener('submit', (submitEvent) => {
    submitEvent.preventDefault();
    const formData = new FormData(submitEvent.target);
    window.location.hash = buildHash({
      search: formData.get('search'),
      status: formData.get('status'),
      page: 1,
    });
  });

  document.querySelectorAll('[data-publish]').forEach((button) => {
    button.addEventListener('click', async () => {
      if (!window.confirm('Publish this event? It will become visible to members.')) return;
      try {
        await withBusy(button, 'Publishing…', () =>
          api.adminSetEventStatus(button.dataset.publish, 'published'),
        );
        toast('Event published.');
        await renderAdminEvents(query);
      } catch (error) {
        toast(error.message, 'error');
      }
    });
  });

  document.querySelectorAll('[data-cancel]').forEach((button) => {
    button.addEventListener('click', async () => {
      if (!window.confirm('Cancel this event? It will no longer be available for reservations.')) return;
      try {
        await withBusy(button, 'Cancelling…', () =>
          api.adminSetEventStatus(button.dataset.cancel, 'cancelled'),
        );
        toast('Event cancelled.');
        await renderAdminEvents(query);
      } catch (error) {
        toast(error.message, 'error');
      }
    });
  });
}
