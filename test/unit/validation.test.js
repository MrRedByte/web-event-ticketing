import test from 'node:test';
import assert from 'node:assert/strict';
import {
  asObject,
  dateField,
  emailField,
  enumField,
  integerField,
  paginationMeta,
  parseId,
  parsePagination,
  parseSort,
  stringField,
} from '../../src/validation.js';

test('asObject rejects non-object bodies', () => {
  assert.deepEqual(asObject({ a: 1 }), { a: 1 });
  assert.throws(() => asObject(null), /JSON object/);
  assert.throws(() => asObject([]), /JSON object/);
  assert.throws(() => asObject('text'), /JSON object/);
});

test('stringField enforces required and length constraints', () => {
  assert.equal(stringField({ name: '  Ana  ' }, 'name', { min: 2, max: 10 }), 'Ana');
  assert.equal(stringField({}, 'name', { required: false }), null);
  assert.equal(stringField({}, 'name', { required: false, fallback: 'x' }), 'x');
  assert.throws(() => stringField({}, 'name'), /required/);
  assert.throws(() => stringField({ name: 4 }, 'name'), /must be a string/);
  assert.throws(() => stringField({ name: 'a' }, 'name', { min: 2 }), /between 2/);
});

test('emailField normalizes and validates', () => {
  assert.equal(emailField({ email: ' ANA@Example.COM ' }), 'ana@example.com');
  assert.throws(() => emailField({ email: 'nope' }), /valid email/);
  assert.throws(() => emailField({}), /required/);
});

test('integerField parses integer strings and enforces ranges', () => {
  assert.equal(integerField({ n: '5' }, 'n', { min: 1, max: 10 }), 5);
  assert.equal(integerField({ n: 3 }, 'n'), 3);
  assert.equal(integerField({}, 'n', { required: false, fallback: 2 }), 2);
  assert.throws(() => integerField({ n: 1.5 }, 'n'), /integer/);
  assert.throws(() => integerField({ n: 11 }, 'n', { max: 10 }), /between/);
  assert.throws(() => integerField({ n: 0 }, 'n', { min: 1 }), /between/);
});

test('enumField only accepts allowed values', () => {
  assert.equal(enumField({ t: 'VIP' }, 't', ['VIP', 'REGULAR']), 'VIP');
  assert.equal(enumField({}, 't', ['VIP'], { required: false, fallback: 'VIP' }), 'VIP');
  assert.throws(() => enumField({ t: 'GOLD' }, 't', ['VIP']), /one of/);
  assert.throws(() => enumField({}, 't', ['VIP']), /required/);
});

test('dateField parses dates and rejects invalid ones', () => {
  const date = dateField({ when: '2030-01-01T10:00:00.000Z' }, 'when');
  assert.equal(date.toISOString(), '2030-01-01T10:00:00.000Z');
  assert.throws(() => dateField({ when: 'not-a-date' }, 'when'), /valid date/);
  assert.throws(() => dateField({}, 'when'), /required/);
});

test('parseId accepts positive integers only', () => {
  assert.equal(parseId('42'), 42);
  assert.throws(() => parseId('0'), /positive integer/);
  assert.throws(() => parseId('-1'), /positive integer/);
  assert.throws(() => parseId('1.5'), /positive integer/);
  assert.throws(() => parseId('abc'), /positive integer/);
});

test('pagination and sorting are whitelisted', () => {
  assert.deepEqual(parsePagination({}), { page: 1, pageSize: 10, offset: 0 });
  assert.deepEqual(parsePagination({ page: '3', pageSize: '5' }), {
    page: 3,
    pageSize: 5,
    offset: 10,
  });
  assert.throws(() => parsePagination({ page: 0 }), /page/);
  assert.throws(() => parsePagination({ pageSize: 51 }), /pageSize/);

  assert.deepEqual(parseSort({}, ['title'], 'title'), { field: 'title', order: 'asc' });
  assert.deepEqual(parseSort({ sort: 'title', order: 'DESC' }, ['title'], 'id'), {
    field: 'title',
    order: 'desc',
  });
  assert.throws(() => parseSort({ sort: 'password' }, ['title'], 'title'), /sort/);
  assert.throws(() => parseSort({ order: 'sideways' }, ['title'], 'title'), /order/);

  assert.deepEqual(paginationMeta(2, 10, 25), {
    page: 2,
    pageSize: 10,
    total: 25,
    totalPages: 3,
  });
  assert.equal(paginationMeta(1, 10, 0).totalPages, 1);
});
