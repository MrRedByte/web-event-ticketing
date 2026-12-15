import { api } from '../api.js';
import { rememberRedirect, state } from '../store.js';
import { TIER_DESCRIPTIONS, TIER_LABELS, TIER_LIMITS } from '../tiers.js';
import {
  clearFormError,
  escapeHtml,
  formatDate,
  formatMoney,
  loadingHtml,
  ringName,
  setContent,
  setFormError,
  showErrorPage,
  toast,
  withBusy,
} from '../ui.js';

export async function renderEventDetail(id) {
  setContent(loadingHtml('Loading event…'));

  let eventData;
  try {
    const data = await api.event(id);
    eventData = data.event;
  } catch (error) {
    showErrorPage(error, () => renderEventDetail(id));
    return;
  }

  const maxTierSeats = state.user ? TIER_LIMITS[state.user.tier] ?? 4 : 1;
  const userTier = state.user?.tier ?? 'REGULAR';
  const rings = eventData.rings.filter((ring) => ring.capacity > 0);
  const initialRing = rings.find((ring) => ring.available > 0) ?? rings[0];

  const ringOptions = rings
    .map((ring) => {
      const disabled = ring.available <= 0;
      return `
        <label class="ring-option ${disabled ? 'disabled' : ''} ${
          initialRing?.ring === ring.ring ? 'selected' : ''
        }" data-ring-option="${ring.ring}">
          <span class="ring-main">
            <input
              type="radio"
              name="ring"
              value="${ring.ring}"
              ${initialRing?.ring === ring.ring ? 'checked' : ''}
              ${disabled ? 'disabled' : ''}
              data-testid="ring-${ring.ring}"
            />
            <span>
              <strong>${escapeHtml(ringName(ring.ring))}</strong><br />
              <span class="muted small">${ring.available.toLocaleString('en-US')} of ${ring.capacity.toLocaleString('en-US')} seats left</span>
            </span>
          </span>
          <span class="ring-meta">
            <strong>${formatMoney(ring.tierPrice)}</strong>
            <span class="muted">per seat${state.user ? ` · ${escapeHtml(TIER_LABELS[userTier] ?? userTier)} price` : ''}</span>
          </span>
        </label>
      `;
    })
    .join('');

  const tierNote = state.user
    ? `Your ${escapeHtml(TIER_LABELS[userTier] ?? userTier)} tier: ${escapeHtml(
        TIER_DESCRIPTIONS[userTier] ?? '',
      )}. Holds last a configurable interval (10 minutes by default).`
    : 'Log in to see your membership price and seat limit. Base prices are shown.';

  setContent(`
    <p class="small"><a href="#/events">← Back to events</a></p>
    <div class="page-head">
      <div>
        <h1>${escapeHtml(eventData.title)}</h1>
        <p class="muted">${escapeHtml(formatDate(eventData.startsAt))} · ${escapeHtml(eventData.venue)}</p>
      </div>
      <span class="badge badge-${escapeHtml(eventData.status.toLowerCase())}">${escapeHtml(eventData.status)}</span>
    </div>

    <div class="detail-grid">
      <section class="panel">
        <h2>About this event</h2>
        <p style="white-space:pre-wrap">${escapeHtml(eventData.description || 'No description provided.')}</p>
        <div class="inline-note" style="margin-top:1rem">${tierNote}</div>
      </section>

      <section class="panel">
        <h2>Choose seats</h2>
        <form id="reserve-form" class="form-grid" novalidate>
          <div class="form-error" id="reserve-error" role="alert"></div>
          <div class="ring-options">${ringOptions}</div>
          <div class="form-row">
            <label for="quantity">Number of seats</label>
            <input id="quantity" name="quantity" type="number" min="1" value="1" inputmode="numeric" data-testid="quantity" />
            <span class="hint" id="quantity-hint"></span>
          </div>
          <dl class="summary-list">
            <div>
              <dt>Unit price</dt>
              <dd id="unit-price" data-testid="unit-price"></dd>
            </div>
            <div>
              <dt>Total</dt>
              <dd class="total" id="total-price" data-testid="total-price"></dd>
            </div>
          </dl>
          <button class="btn btn-primary btn-block" type="submit" data-testid="reserve-submit">
            ${state.user ? 'Hold seats' : 'Log in to reserve'}
          </button>
          <p class="hint" style="margin:0">Seats are held temporarily. Complete payment before the countdown ends.</p>
        </form>
      </section>
    </div>
  `);

  const form = document.getElementById('reserve-form');
  const errorBox = document.getElementById('reserve-error');
  const quantity = document.getElementById('quantity');
  const quantityHint = document.getElementById('quantity-hint');
  const unitPriceEl = document.getElementById('unit-price');
  const totalEl = document.getElementById('total-price');
  const submit = form.querySelector('button[type="submit"]');

  function currentRing() {
    const checked = form.querySelector('input[name="ring"]:checked');
    return rings.find((ring) => String(ring.ring) === checked?.value) ?? initialRing;
  }

  function updateSummary() {
    const ring = currentRing();
    if (!ring) return;
    const maxByAvailability = Math.max(1, ring.available);
    const max = Math.min(maxTierSeats, maxByAvailability);
    quantity.max = String(max);
    let value = Number(quantity.value || 1);
    if (!Number.isInteger(value) || value < 1) value = 1;
    if (value > max) value = max;
    quantity.value = String(value);
    quantityHint.textContent = `Maximum ${max} seat(s) for this reservation. ${ring.available.toLocaleString(
      'en-US',
    )} available in ${ringName(ring.ring)}.`;
    unitPriceEl.textContent = formatMoney(ring.tierPrice);
    totalEl.textContent = formatMoney(ring.tierPrice * value);

    document.querySelectorAll('[data-ring-option]').forEach((label) => {
      label.classList.toggle('selected', label.dataset.ringOption === String(ring.ring));
    });
  }

  form.addEventListener('change', (event) => {
    if (event.target.name === 'ring') updateSummary();
  });
  quantity.addEventListener('input', updateSummary);
  updateSummary();

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    clearFormError(errorBox);

    if (!state.user) {
      rememberRedirect(`#/events/${id}`);
      window.location.hash = '#/login';
      return;
    }

    const ring = currentRing();
    if (!ring || ring.available < 1) {
      setFormError(errorBox, { message: 'That ring has no seats left.' });
      return;
    }

    try {
      await withBusy(submit, 'Holding seats…', async () => {
        const data = await api.createReservation({
          eventId: eventData.id,
          ring: ring.ring,
          quantity: Number(quantity.value),
        });
        toast('Seats held. Complete payment before the countdown ends.');
        window.location.hash = `#/reservations/${data.reservation.id}`;
      });
    } catch (error) {
      setFormError(errorBox, error);
    }
  });
}
