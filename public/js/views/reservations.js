import { api } from '../api.js';
import { setCleanup } from '../view-state.js';
import {
  escapeHtml,
  formatCountdown,
  formatDate,
  formatMoney,
  loadingHtml,
  ringName,
  setContent,
  showErrorPage,
  statusBadge,
  toast,
  withBusy,
} from '../ui.js';

export async function renderReservations() {
  setCleanup(null);
  setContent(loadingHtml('Loading your reservations…'));

  let data;
  try {
    data = await api.reservations();
  } catch (error) {
    showErrorPage(error, renderReservations);
    return;
  }

  if (!data.data.length) {
    setContent(`
      <div class="page-head">
        <div>
          <h1>My reservations</h1>
          <p class="muted">Temporary holds and confirmed orders appear here.</p>
        </div>
      </div>
      <div class="empty-state">
        <h2>No reservations yet</h2>
        <p>Choose an event and hold seats to get started.</p>
        <a class="btn btn-primary" href="#/events">Browse events</a>
      </div>
    `);
    return;
  }

  const rows = data.data
    .map((reservation) => {
      const cancellable =
        reservation.status === 'HELD' || reservation.status === 'CONFIRMED';
      const countdown =
        reservation.status === 'HELD'
          ? `<span class="countdown" data-expires="${escapeHtml(reservation.holdExpiresAt)}">${escapeHtml(
              formatCountdown(reservation.holdExpiresAt),
            )}</span>`
          : '—';
      return `
        <tr data-reservation-row="${reservation.id}">
          <td>
            <strong>${escapeHtml(reservation.event?.title ?? 'Event')}</strong><br />
            <span class="muted small">${escapeHtml(formatDate(reservation.event?.startsAt))}</span>
          </td>
          <td>${escapeHtml(ringName(reservation.ring))}<br /><span class="muted small">${reservation.quantity} seat(s)</span></td>
          <td class="nowrap">${formatMoney(reservation.totalPrice)}</td>
          <td>${statusBadge(reservation.status)}</td>
          <td class="nowrap">${escapeHtml(formatDate(reservation.createdAt))}</td>
          <td>${countdown}</td>
          <td>
            <div class="actions-row">
              <a class="btn btn-sm" href="#/reservations/${reservation.id}">View</a>
              ${
                cancellable
                  ? `<button class="btn btn-sm btn-danger" type="button" data-cancel="${reservation.id}">Cancel</button>`
                  : ''
              }
            </div>
          </td>
        </tr>
      `;
    })
    .join('');

  setContent(`
    <div class="page-head">
      <div>
        <h1>My reservations</h1>
        <p class="muted">Holds expire automatically; confirmed reservations produce one ticket per seat.</p>
      </div>
      <a class="btn" href="#/events">Browse events</a>
    </div>
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Event</th>
            <th>Ring</th>
            <th>Total</th>
            <th>Status</th>
            <th>Created</th>
            <th>Hold left</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
  `);

  document.querySelectorAll('[data-cancel]').forEach((button) => {
    button.addEventListener('click', async () => {
      const id = button.dataset.cancel;
      if (!window.confirm('Cancel this reservation and release its seats?')) return;
      try {
        await withBusy(button, 'Cancelling…', () => api.cancelReservation(id));
        toast('Reservation cancelled.');
        await renderReservations();
      } catch (error) {
        toast(error.message, 'error');
      }
    });
  });

  let reloading = false;
  const timer = setInterval(() => {
    let anyExpired = false;
    document.querySelectorAll('[data-expires]').forEach((element) => {
      const text = formatCountdown(element.dataset.expires);
      element.textContent = text;
      if (text === 'expired') anyExpired = true;
    });
    if (anyExpired && !reloading) {
      reloading = true;
      clearInterval(timer);
      setTimeout(() => renderReservations(), 900);
    }
  }, 1000);
  setCleanup(() => clearInterval(timer));
}
