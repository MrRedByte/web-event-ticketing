import { badRequest } from './errors.js';

export function asObject(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw badRequest('Request body must be a JSON object.');
  }
  return body;
}

export function stringField(body, name, options = {}) {
  const { min = 1, max = 255, required = true, trim = true, fallback } = options;
  let value = body?.[name];
  if (value === undefined || value === null || value === '') {
    if (!required) return fallback ?? null;
    throw badRequest(`The "${name}" field is required.`, { field: name });
  }
  if (typeof value !== 'string') {
    throw badRequest(`The "${name}" field must be a string.`, { field: name });
  }
  if (trim) value = value.trim();
  if (value.length < min || value.length > max) {
    throw badRequest(
      `The "${name}" field must be between ${min} and ${max} characters.`,
      { field: name },
    );
  }
  return value;
}

export function emailField(body, name = 'email') {
  const value = stringField(body, name, { max: 160, trim: true }).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
    throw badRequest('Please provide a valid email address.', { field: name });
  }
  return value;
}

export function integerField(body, name, options = {}) {
  const { min = Number.MIN_SAFE_INTEGER, max = Number.MAX_SAFE_INTEGER, required = true, fallback } =
    options;
  const raw = body?.[name];
  if (raw === undefined || raw === null || raw === '') {
    if (!required) return fallback ?? null;
    throw badRequest(`The "${name}" field is required.`, { field: name });
  }
  const value = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw badRequest(
      `The "${name}" field must be an integer between ${min} and ${max}.`,
      { field: name },
    );
  }
  return value;
}

export function enumField(body, name, allowed, options = {}) {
  const { required = true, fallback } = options;
  const raw = body?.[name];
  if (raw === undefined || raw === null || raw === '') {
    if (!required) return fallback ?? null;
    throw badRequest(`The "${name}" field is required.`, { field: name });
  }
  if (!allowed.includes(raw)) {
    throw badRequest(`The "${name}" field must be one of: ${allowed.join(', ')}.`, {
      field: name,
    });
  }
  return raw;
}

export function dateField(body, name, options = {}) {
  const { required = true, fallback } = options;
  const raw = body?.[name];
  if (raw === undefined || raw === null || raw === '') {
    if (!required) return fallback ?? null;
    throw badRequest(`The "${name}" field is required.`, { field: name });
  }
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) {
    throw badRequest(`The "${name}" field must be a valid date.`, { field: name });
  }
  return date;
}

export function parseId(value, label = 'id') {
  const text = String(value ?? '');
  if (!/^\d+$/.test(text) || Number(text) < 1) {
    throw badRequest(`The ${label} must be a positive integer.`);
  }
  return Number(text);
}

export function parsePagination(query, { defaultPageSize = 10, maxPageSize = 50 } = {}) {
  const page = query.page === undefined ? 1 : Number(query.page);
  const pageSize = query.pageSize === undefined ? defaultPageSize : Number(query.pageSize);
  if (!Number.isInteger(page) || page < 1) {
    throw badRequest('The page must be a positive integer.', { field: 'page' });
  }
  if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > maxPageSize) {
    throw badRequest(`The pageSize must be between 1 and ${maxPageSize}.`, {
      field: 'pageSize',
    });
  }
  return { page, pageSize, offset: (page - 1) * pageSize };
}

export function parseSort(query, allowed, defaultField, defaultOrder = 'asc') {
  const field = query.sort === undefined ? defaultField : String(query.sort);
  const order = query.order === undefined ? defaultOrder : String(query.order).toLowerCase();
  if (!allowed.includes(field)) {
    throw badRequest(`The sort field must be one of: ${allowed.join(', ')}.`, {
      field: 'sort',
    });
  }
  if (order !== 'asc' && order !== 'desc') {
    throw badRequest('The order must be "asc" or "desc".', { field: 'order' });
  }
  return { field, order };
}

export function paginationMeta(page, pageSize, total) {
  return {
    page,
    pageSize,
    total,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  };
}
