import test from 'node:test';
import assert from 'node:assert/strict';
import {
  RESERVATION_STATES,
  allowedTransitions,
  canTransition,
  isTerminal,
} from '../../src/domain/reservation-state.js';

test('the reservation state machine exposes four states', () => {
  assert.deepEqual(RESERVATION_STATES, ['HELD', 'CONFIRMED', 'EXPIRED', 'CANCELLED']);
});

test('allowed transitions are explicit', () => {
  assert.deepEqual(allowedTransitions('HELD'), ['CONFIRMED', 'EXPIRED', 'CANCELLED']);
  assert.deepEqual(allowedTransitions('CONFIRMED'), ['CANCELLED']);
  assert.deepEqual(allowedTransitions('EXPIRED'), []);
  assert.deepEqual(allowedTransitions('CANCELLED'), []);
  assert.deepEqual(allowedTransitions('UNKNOWN'), []);
});

test('valid transitions are accepted', () => {
  assert.equal(canTransition('HELD', 'CONFIRMED'), true);
  assert.equal(canTransition('HELD', 'EXPIRED'), true);
  assert.equal(canTransition('HELD', 'CANCELLED'), true);
  assert.equal(canTransition('CONFIRMED', 'CANCELLED'), true);
});

test('invalid and repeated transitions are rejected', () => {
  assert.equal(canTransition('CONFIRMED', 'EXPIRED'), false);
  assert.equal(canTransition('CONFIRMED', 'HELD'), false);
  assert.equal(canTransition('EXPIRED', 'CONFIRMED'), false);
  assert.equal(canTransition('CANCELLED', 'CONFIRMED'), false);
  assert.equal(canTransition('CANCELLED', 'CANCELLED'), false);
  assert.equal(canTransition('HELD', 'HELD'), false);
});

test('terminal states are detected', () => {
  assert.equal(isTerminal('EXPIRED'), true);
  assert.equal(isTerminal('CANCELLED'), true);
  assert.equal(isTerminal('HELD'), false);
  assert.equal(isTerminal('CONFIRMED'), false);
});
