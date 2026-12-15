export class ApiError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

function queryString(params = {}) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue;
    search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : '';
}

async function request(method, path, { body } = {}) {
  const response = await fetch(`/api${path}`, {
    method,
    credentials: 'same-origin',
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });

  const text = await response.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }

  if (!response.ok) {
    const error = data?.error ?? {};
    throw new ApiError(
      response.status,
      error.code ?? 'REQUEST_FAILED',
      error.message ?? `Request failed with status ${response.status}.`,
      error.details,
    );
  }
  return data;
}

export const api = {
  me: () => request('GET', '/auth/me'),
  login: (email, password) => request('POST', '/auth/login', { body: { email, password } }),
  register: (payload) => request('POST', '/auth/register', { body: payload }),
  logout: () => request('POST', '/auth/logout'),

  events: (params) => request('GET', `/events${queryString(params)}`),
  event: (id) => request('GET', `/events/${id}`),

  createReservation: (payload) => request('POST', '/reservations', { body: payload }),
  reservations: (params) => request('GET', `/reservations${queryString(params)}`),
  reservation: (id) => request('GET', `/reservations/${id}`),
  confirmReservation: (id) => request('POST', `/reservations/${id}/confirm`),
  cancelReservation: (id) => request('POST', `/reservations/${id}/cancel`),

  tickets: () => request('GET', '/tickets'),

  adminEvents: (params) => request('GET', `/admin/events${queryString(params)}`),
  adminCreateEvent: (payload) => request('POST', '/admin/events', { body: payload }),
  adminSetEventStatus: (id, status) =>
    request('PATCH', `/admin/events/${id}/status`, { body: { status } }),
  adminReservations: (params) =>
    request('GET', `/admin/reservations${queryString(params)}`),
  adminAudit: (params) => request('GET', `/admin/audit${queryString(params)}`),
  adminTimeline: (reservationId) =>
    request('GET', `/admin/audit/timeline/${reservationId}`),
};
