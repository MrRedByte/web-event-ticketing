import { api } from '../api.js';
import { state } from '../store.js';
import {
  clearFormError,
  escapeHtml,
  loadingHtml,
  setContent,
  setFormError,
  toast,
  withBusy,
} from '../ui.js';
import { renderForbidden } from './auth.js';

function localDateTimeValue(date) {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 16);
}

export async function renderAdminNewEvent() {
  if (state.user?.role !== 'admin') return renderForbidden();
  setContent(loadingHtml('Preparing form…'));

  const defaultStart = localDateTimeValue(new Date(Date.now() + 7 * 24 * 60 * 60 * 1000));

  setContent(`
    <div class="tabs">
      <a href="#/admin/events">Events</a>
      <a href="#/admin/reservations">Reservations</a>
      <a href="#/admin/audit">Audit log</a>
    </div>
    <p class="small"><a href="#/admin/events">← Back to events</a></p>
    <div class="page-head">
      <div>
        <h1>New event</h1>
        <p class="muted">Numbered seats are generated for every ring when the event is created.</p>
      </div>
    </div>

    <section class="panel" style="max-width:760px">
      <form id="new-event-form" class="form-grid" novalidate>
        <div class="form-error" id="new-event-error" role="alert"></div>

        <div class="form-row">
          <label for="title">Title</label>
          <input id="title" name="title" type="text" minlength="3" maxlength="160" required data-testid="event-title" />
        </div>

        <div class="form-row">
          <label for="description">Description</label>
          <textarea id="description" name="description" maxlength="2000" placeholder="Short public description"></textarea>
        </div>

        <div class="form-row">
          <label for="startsAt">Starts at</label>
          <input id="startsAt" name="startsAt" type="datetime-local" value="${defaultStart}" required data-testid="event-starts" />
        </div>

        <fieldset>
          <legend>Base prices (RON per seat)</legend>
          <div class="split-3">
            <div class="form-row">
              <label for="priceRing1">Ring 1 · Lower</label>
              <input id="priceRing1" name="priceRing1" type="number" min="0" step="0.01" value="150" required />
            </div>
            <div class="form-row">
              <label for="priceRing2">Ring 2 · Middle</label>
              <input id="priceRing2" name="priceRing2" type="number" min="0" step="0.01" value="90" required />
            </div>
            <div class="form-row">
              <label for="priceRing3">Ring 3 · Upper</label>
              <input id="priceRing3" name="priceRing3" type="number" min="0" step="0.01" value="50" required />
            </div>
          </div>
        </fieldset>

        <fieldset>
          <legend>Ring capacities</legend>
          <div class="split-3">
            <div class="form-row">
              <label for="capacityRing1">Ring 1 max 20,000</label>
              <input id="capacityRing1" name="capacityRing1" type="number" min="0" max="20000" value="20000" required data-testid="capacity-1" />
            </div>
            <div class="form-row">
              <label for="capacityRing2">Ring 2 max 6,000</label>
              <input id="capacityRing2" name="capacityRing2" type="number" min="0" max="6000" value="6000" required data-testid="capacity-2" />
            </div>
            <div class="form-row">
              <label for="capacityRing3">Ring 3 max 20,000</label>
              <input id="capacityRing3" name="capacityRing3" type="number" min="0" max="20000" value="20000" required data-testid="capacity-3" />
            </div>
          </div>
          <p class="hint" style="margin-top:0.6rem">
            Defaults match the stadium (20,000 / 6,000 / 20,000). Smaller capacities are useful for
            demos and concurrency experiments.
          </p>
        </fieldset>

        <label class="actions-row" style="gap:0.5rem">
          <input id="publish" name="publish" type="checkbox" checked style="width:auto;min-height:0" data-testid="event-publish" />
          <span>Publish immediately</span>
        </label>

        <div class="inline-note">
          Creating a full stadium event inserts 46,000 numbered seat rows and may take a few seconds.
        </div>

        <div class="actions-row">
          <button class="btn btn-primary" type="submit" data-testid="event-submit">Create event</button>
          <a class="btn btn-ghost" href="#/admin/events">Cancel</a>
        </div>
      </form>
    </section>
  `);

  const form = document.getElementById('new-event-form');
  const errorBox = document.getElementById('new-event-error');

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    clearFormError(errorBox);
    const data = Object.fromEntries(new FormData(form).entries());
    const submit = form.querySelector('button[type="submit"]');

    const payload = {
      title: data.title,
      description: data.description,
      startsAt: new Date(data.startsAt).toISOString(),
      priceRing1: Math.round(Number(data.priceRing1) * 100),
      priceRing2: Math.round(Number(data.priceRing2) * 100),
      priceRing3: Math.round(Number(data.priceRing3) * 100),
      capacityRing1: Number(data.capacityRing1),
      capacityRing2: Number(data.capacityRing2),
      capacityRing3: Number(data.capacityRing3),
      publish: form.publish.checked,
    };

    try {
      await withBusy(submit, 'Creating seats…', () => api.adminCreateEvent(payload));
      toast('Event created.');
      window.location.hash = '#/admin/events';
    } catch (error) {
      setFormError(errorBox, error);
    }
  });
}
