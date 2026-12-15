import { api } from '../api.js';
import { state } from '../store.js';
import {
  escapeHtml,
  formatDate,
  formatMoney,
  loadingHtml,
  ringName,
  roleBadge,
  setContent,
  showErrorPage,
  statusBadge,
} from '../ui.js';
import { renderForbidden } from './auth.js';

function detailsBlock(details) {
  return `<details><summary>Details</summary><pre>${escapeHtml(
    JSON.stringify(details, null, 2),
  )}</pre></details>`;
}

export async function renderAdminTimeline(reservationId) {
  if (state.user?.role !== 'admin') return renderForbidden();

  setContent(loadingHtml('Reconstructing timeline…'));
  let data;
  try {
    data = await api.adminTimeline(reservationId);
  } catch (error) {
    showErrorPage(error, () => renderAdminTimeline(reservationId));
    return;
  }

  const { reservation } = data;
  const ticketRows = data.tickets.length
    ? data.tickets
        .map(
          (ticket) => `
            <tr>
              <td class="mono">${escapeHtml(ticket.code)}</td>
              <td>${escapeHtml(ticket.seat?.label ?? '—')}</td>
              <td>${statusBadge(ticket.status)}</td>
              <td>${escapeHtml(formatDate(ticket.issuedAt))}</td>
            </tr>
          `,
        )
        .join('')
    : `<tr><td colspan="4" class="muted">No tickets were issued.</td></tr>`;

  const timeline = data.events.length
    ? data.events
        .map(
          (log) => `
            <li class="outcome-${escapeHtml(log.outcome)}">
              <div class="when">${escapeHtml(formatDate(log.createdAt))}</div>
              <div class="what">
                <strong class="mono">${escapeHtml(log.action)}</strong>
                ${statusBadge(log.outcome)}
                <span class="badge">${escapeHtml(log.entityType)} #${escapeHtml(log.entityId ?? '—')}</span>
                <span class="muted small">
                  ${escapeHtml(log.actor?.name ?? 'System')}
                  ${log.actor?.email ? `(${escapeHtml(log.actor.email)})` : ''}
                  ·
                </span>
                ${roleBadge(log.actorRole)}
              </div>
              ${detailsBlock(log.details)}
            </li>
          `,
        )
        .join('')
    : '<li class="muted">No audit events found for this reservation.</li>';

  setContent(`
    <p class="small"><a href="#/admin/audit">← Back to audit log</a></p>
    <div class="page-head">
      <div>
        <h1>Reservation #${reservation.id} history</h1>
        <p class="muted">
          ${escapeHtml(reservation.user?.name ?? 'Unknown member')} ·
          ${escapeHtml(reservation.event?.title ?? 'Event')} ·
          ${escapeHtml(ringName(reservation.ring))}
        </p>
      </div>
      <button class="btn" id="download-timeline" type="button">Download JSON</button>
    </div>

    <div class="detail-grid">
      <section class="panel">
        <h2>Lifecycle</h2>
        <div data-testid="audit-timeline">
          <ul class="timeline">${timeline}</ul>
        </div>
      </section>

      <aside class="panel">
        <h2>Reservation</h2>
        <dl class="summary-list">
          <div><dt>Status</dt><dd>${statusBadge(reservation.status)}</dd></div>
          <div><dt>Member</dt><dd>${escapeHtml(reservation.user?.email ?? '—')}</dd></div>
          <div><dt>Tier</dt><dd>${escapeHtml(reservation.user?.tier ?? '—')}</dd></div>
          <div><dt>Seats</dt><dd>${reservation.quantity}</dd></div>
          <div><dt>Total</dt><dd>${formatMoney(reservation.totalPrice)}</dd></div>
          <div><dt>Created</dt><dd>${escapeHtml(formatDate(reservation.createdAt))}</dd></div>
          <div><dt>Payment ref</dt><dd class="mono small">${escapeHtml(reservation.paymentRef ?? '—')}</dd></div>
        </dl>
        <h3 style="margin-top:1.4rem">Ticket records</h3>
        <div class="table-wrap">
          <table style="min-width:0">
            <thead><tr><th>Code</th><th>Seat</th><th>Status</th><th>Issued</th></tr></thead>
            <tbody>${ticketRows}</tbody>
          </table>
        </div>
      </aside>
    </div>
  `);

  document.getElementById('download-timeline').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `reservation-${reservation.id}-audit.json`;
    link.click();
    URL.revokeObjectURL(url);
  });
}
