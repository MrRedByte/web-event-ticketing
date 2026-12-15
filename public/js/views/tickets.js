import { api } from '../api.js';
import {
  escapeHtml,
  formatDate,
  loadingHtml,
  setContent,
  showErrorPage,
  statusBadge,
} from '../ui.js';

export async function renderTickets() {
  setContent(loadingHtml('Loading tickets…'));

  let data;
  try {
    data = await api.tickets();
  } catch (error) {
    showErrorPage(error, renderTickets);
    return;
  }

  if (!data.data.length) {
    setContent(`
      <div class="page-head">
        <div>
          <h1>My tickets</h1>
          <p class="muted">Tickets are issued for each seat after payment is confirmed.</p>
        </div>
      </div>
      <div class="empty-state">
        <h2>No tickets yet</h2>
        <p>Confirm a reservation to receive tickets.</p>
        <a class="btn btn-primary" href="#/events">Browse events</a>
      </div>
    `);
    return;
  }

  const cards = data.data
    .map(
      (ticket) => `
        <article class="ticket-card ${ticket.status === 'cancelled' ? 'cancelled' : ''}" data-testid="ticket-card">
          <div class="actions-row" style="justify-content:space-between">
            <strong>${escapeHtml(ticket.event?.title ?? 'Event')}</strong>
            ${statusBadge(ticket.status)}
          </div>
          <p class="muted small" style="margin:0.4rem 0 0">
            ${escapeHtml(formatDate(ticket.event?.startsAt))} · ${escapeHtml(ticket.event?.venue ?? '')}
          </p>
          <div class="ticket-code" data-testid="ticket-code">${escapeHtml(ticket.code)}</div>
          <dl class="summary-list">
            <div><dt>Seat</dt><dd class="mono">${escapeHtml(ticket.seat?.label ?? '—')}</dd></div>
            <div><dt>Issued</dt><dd>${escapeHtml(formatDate(ticket.issuedAt))}</dd></div>
            ${
              ticket.cancelledAt
                ? `<div><dt>Cancelled</dt><dd>${escapeHtml(formatDate(ticket.cancelledAt))}</dd></div>`
                : ''
            }
          </dl>
        </article>
      `,
    )
    .join('');

  setContent(`
    <div class="page-head">
      <div>
        <h1>My tickets</h1>
        <p class="muted">Each confirmed seat has a unique ticket code.</p>
      </div>
      <a class="btn" href="#/reservations">My reservations</a>
    </div>
    <div class="ticket-grid">${cards}</div>
  `);
}
