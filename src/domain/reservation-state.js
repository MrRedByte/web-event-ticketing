/**
 * Explicit reservation state machine.
 *
 * HELD      --confirm--> CONFIRMED --cancel--> CANCELLED
 * HELD      --expire---> EXPIRED
 * HELD      --cancel---> CANCELLED
 * CONFIRMED is only reachable from HELD; EXPIRED and CANCELLED are terminal.
 */
export const RESERVATION_STATES = Object.freeze([
  'HELD',
  'CONFIRMED',
  'EXPIRED',
  'CANCELLED',
]);

const TRANSITIONS = Object.freeze({
  HELD: Object.freeze(['CONFIRMED', 'EXPIRED', 'CANCELLED']),
  CONFIRMED: Object.freeze(['CANCELLED']),
  EXPIRED: Object.freeze([]),
  CANCELLED: Object.freeze([]),
});

export function canTransition(from, to) {
  return Boolean(TRANSITIONS[from]?.includes(to));
}

export function allowedTransitions(from) {
  return [...(TRANSITIONS[from] ?? [])];
}

export function isTerminal(state) {
  return allowedTransitions(state).length === 0;
}

export const RESERVATION_ACTIONS = Object.freeze({
  confirm: 'CONFIRMED',
  expire: 'EXPIRED',
  cancel: 'CANCELLED',
});
