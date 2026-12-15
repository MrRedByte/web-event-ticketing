import { api } from '../api.js';
import { state } from '../store.js';
import {
  escapeHtml,
  formatDate,
  formatMoney,
  loadingHtml,
  setContent,
  showErrorPage,
} from '../ui.js';

function buildHash(values) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) {
    if (value === undefined || value === null || value === '' || value === '1' && key === 'page') {
      continue;
    }
    search.set(key, String(value));
  }
  const text = search.toString();
  return `#/events${text ? `?${text}` : ''}`;
}

function eventCard(event) {
  const availableRings = event.rings.filter((ring) => ring.capacity > 0);
  const prices = availableRings.map((ring) => ring.tierPrice);
  const from = prices.length ? Math.min(...prices) : 0;
  const chips = availableRings
    .map(
      (ring) =>
        `<span class="chip">R${ring.ring} · ${ring.available.toLocaleString('en-US')} left</span>`,
    )
    .join('');

  return `
    <article class="event-card">
      <div>
        <h2><a href="#/events/${event.id}">${escapeHtml(event.title)}</a></h2>
        <p class="date">${escapeHtml(formatDate(event.startsAt))} · ${escapeHtml(event.venue)}</p>
      </div>
      <p class="description">${escapeHtml(event.description || 'No description provided.')}</p>
      <div class="ring-chips">${chips}</div>
      <div class="card-foot">
        <span class="price">${from ? `from ${formatMoney(from)}` : 'Sold out'}</span>
        <a class="btn btn-sm btn-primary" href="#/events/${event.id}">View seats</a>
      </div>
    </article>
  `;
}

export async function renderEvents(query) {
  setContent(loadingHtml('Loading events…'));

  const values = {
    search: query.get('search') ?? '',
    sort: query.get('sort') ?? 'startsAt',
    order: query.get('order') ?? 'asc',
    when: query.get('when') ?? 'upcoming',
    page: query.get('page') ?? '1',
  };

  let data;
  try {
    data = await api.events({ ...values, pageSize: 9 });
  } catch (error) {
    showErrorPage(error, () => renderEvents(query));
    return;
  }

  const sortOptions = [
    ['startsAt:asc', 'Date — soonest'],
    ['startsAt:desc', 'Date — latest'],
    ['title:asc', 'Title A–Z'],
    ['title:desc', 'Title Z–A'],
  ];
  const currentSort = `${values.sort}:${values.order}`;

  const cards = data.data.length
    ? data.data.map(eventCard).join('')
    : `<div class="empty-state" style="grid-column:1/-1">
         <h2>No events found</h2>
         <p>Try a different search or show past events.</p>
       </div>`;

  const page = data.pagination.page;
  const totalPages = data.pagination.totalPages;
  const prev = page > 1 ? buildHash({ ...values, page: page - 1 }) : null;
  const next = page < totalPages ? buildHash({ ...values, page: page + 1 }) : null;

  setContent(`
    <div class="page-head">
      <div>
        <h1>Events</h1>
        <p class="muted">Browse published events, check live seat availability, and hold seats.</p>
      </div>
      ${state.user ? `<a class="btn" href="#/reservations">My reservations</a>` : ''}
    </div>

    <form id="event-filters" class="filters panel" style="padding:0.9rem">
      <div class="form-row wide">
        <label for="search">Search by title</label>
        <input id="search" name="search" type="search" value="${escapeHtml(values.search)}" placeholder="e.g. Aurora" />
      </div>
      <div class="form-row">
        <label for="when">When</label>
        <select id="when" name="when">
          <option value="upcoming" ${values.when === 'upcoming' ? 'selected' : ''}>Upcoming</option>
          <option value="past" ${values.when === 'past' ? 'selected' : ''}>Past</option>
          <option value="all" ${values.when === 'all' ? 'selected' : ''}>All</option>
        </select>
      </div>
      <div class="form-row">
        <label for="sort">Sort</label>
        <select id="sort" name="sort">
          ${sortOptions
            .map(
              ([value, label]) =>
                `<option value="${value}" ${currentSort === value ? 'selected' : ''}>${label}</option>`,
            )
            .join('')}
        </select>
      </div>
      <button class="btn" type="submit">Apply</button>
    </form>

    <div class="event-grid">${cards}</div>

    <div class="pagination">
      <span class="muted small">Page ${page} of ${totalPages} · ${data.pagination.total} event(s)</span>
      <div class="actions-row">
        ${prev ? `<a class="btn btn-sm" href="${prev}">Previous</a>` : ''}
        ${next ? `<a class="btn btn-sm" href="${next}">Next</a>` : ''}
      </div>
    </div>
  `);

  const form = document.getElementById('event-filters');
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const formData = new FormData(form);
    const [sort, order] = String(formData.get('sort') ?? 'startsAt:asc').split(':');
    window.location.hash = buildHash({
      search: formData.get('search'),
      when: formData.get('when'),
      sort,
      order,
      page: 1,
    });
  });
}
