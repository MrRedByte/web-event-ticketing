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

export async function renderReservationDetail(id) {
  setCleanup(null);
  setContent(loadingHtml('Loading reservation…'));

  let reservation;
  try {
    const data = await api.reservation(id);
    reservation = data.reservation;
  } catch (error) {
    showErrorPage(error, () => renderReservationDetail(id));
    return;
  }

  const seats = reservation.seats.length
    ? reservation.seats
        .map((seat) => `<span class="seat">${escapeHtml(seat.label)}</span>`)
        .join('')
    : '<span class="muted">Seats are released for this reservation.</span>';

  const isHeld = reservation.status === 'HELD';
  const isConfirmed = reservation.status === 'CONFIRMED';
  const canCancel = isHeld || isConfirmed;

  setContent(`
    <p class="small"><a href="#/reservations">← Back to reservations</a></p>
    <div class="page-head">
      <div>
        <h1>Reservation #${reservation.id}</h1>
        <p class="muted">${escapeHtml(reservation.event?.title ?? 'Event')} · ${escapeHtml(
          formatDate(reservation.event?.startsAt),
        )}</p>
      </div>
      ${statusBadge(reservation.status)}
    </div>

    <div id="reservation-alert"></div>

    <div class="detail-grid">
      <section class="panel">
        <h2>Seats</h2>
        <div class="seat-list" data-testid="seat-list">${seats}</div>
        ${
          isConfirmed
            ? `<div class="alert alert-success" style="margin-top:1rem">
                 Payment confirmed. Your tickets are available under
                 <a href="#/tickets">My tickets</a>.
               </div>`
            : ''
        }
        ${
          isHeld
            ? `<div class="alert alert-info" style="margin-top:1rem">
                 This hold expires in <span class="countdown" id="detail-countdown">${escapeHtml(
                   formatCountdown(reservation.holdExpiresAt),
                 )}</span>. After that the seats are released automatically.
               </div>`
            : ''
        }
        ${
          reservation.status === 'CANCELLED' || reservation.status === 'EXPIRED'
            ? `<div class="alert alert-info" style="margin-top:1rem">
                 This reservation is ${escapeHtml(reservation.status.toLowerCase())}; its seats were released.
               </div>`
            : ''
        }

        <div class="actions-row" style="margin-top:1.2rem">
          ${
            isHeld
              ? `<button class="btn btn-primary" id="confirm-payment" type="button" data-testid="confirm-payment">
                   Pay ${formatMoney(reservation.totalPrice)} & confirm
                 </button>`
              : ''
          }
          ${
            canCancel
              ? `<button class="btn btn-danger" id="cancel-reservation" type="button" data-testid="cancel-reservation">
                   Cancel reservation
                 </button>`
              : ''
          }
          <a class="btn btn-ghost" href="#/events/${reservation.event?.id ?? ''}">View event</a>
        </div>
        <p class="hint" style="margin-top:0.8rem">
          Checkout uses the local mock payment gateway. No card details are required.
        </p>
      </section>

      <aside class="panel">
        <h2>Summary</h2>
        <dl class="summary-list">
          <div><dt>Ring</dt><dd>${escapeHtml(ringName(reservation.ring))}</dd></div>
          <div><dt>Seats</dt><dd>${reservation.quantity}</dd></div>
          <div><dt>Unit price</dt><dd>${formatMoney(reservation.unitPrice)}</dd></div>
          <div><dt>Total</dt><dd class="total">${formatMoney(reservation.totalPrice)}</dd></div>
          <div><dt>Created</dt><dd>${escapeHtml(formatDate(reservation.createdAt))}</dd></div>
          ${
            reservation.confirmedAt
              ? `<div><dt>Confirmed</dt><dd>${escapeHtml(formatDate(reservation.confirmedAt))}</dd></div>`
              : ''
          }
          ${
            reservation.cancelledAt
              ? `<div><dt>Cancelled</dt><dd>${escapeHtml(formatDate(reservation.cancelledAt))}</dd></div>`
              : ''
          }
          ${
            reservation.paymentRef
              ? `<div><dt>Payment ref</dt><dd class="mono small">${escapeHtml(reservation.paymentRef)}</dd></div>`
              : ''
          }
        </dl>
      </aside>
    </div>
  `);

  const alertBox = document.getElementById('reservation-alert');

  function showAlert(message, type = 'error') {
    alertBox.innerHTML = `<div class="alert alert-${type}">${escapeHtml(message)}</div>`;
  }

  const confirmButton = document.getElementById('confirm-payment');
  if (confirmButton) {
    confirmButton.addEventListener('click', async () => {
      try {
        await withBusy(confirmButton, 'Processing payment…', async () => {
          await api.confirmReservation(id);
        });
        toast('Payment confirmed and tickets issued.');
        await renderReservationDetail(id);
      } catch (error) {
        showAlert(error.message);
        if (error.code === 'HOLD_EXPIRED' || error.code === 'INVALID_STATE') {
          setTimeout(() => renderReservationDetail(id), 1600);
        }
      }
    });
  }

  const cancelButton = document.getElementById('cancel-reservation');
  if (cancelButton) {
    cancelButton.addEventListener('click', async () => {
      if (!window.confirm('Cancel this reservation? The seats will be released.')) return;
      try {
        await withBusy(cancelButton, 'Cancelling…', async () => {
          await api.cancelReservation(id);
        });
        toast('Reservation cancelled.');
        await renderReservationDetail(id);
      } catch (error) {
        showAlert(error.message);
      }
    });
  }

  if (isHeld) {
    const countdown = document.getElementById('detail-countdown');
    let reloading = false;
    const timer = setInterval(() => {
      const text = formatCountdown(reservation.holdExpiresAt);
      if (countdown) countdown.textContent = text;
      if (text === 'expired' && !reloading) {
        reloading = true;
        clearInterval(timer);
        if (confirmButton) confirmButton.disabled = true;
        showAlert('The hold expired. Refreshing the reservation state…', 'info');
        setTimeout(() => renderReservationDetail(id), 1200);
      }
    }, 1000);
    setCleanup(() => clearInterval(timer));
  }
}
