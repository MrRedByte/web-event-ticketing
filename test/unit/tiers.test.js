import test from 'node:test';
import assert from 'node:assert/strict';
import { TIERS, tierPrice, maxSeatsForTier, tierConfig } from '../../src/domain/tiers.js';

test('tier multipliers produce deterministic integer prices', () => {
  assert.equal(tierPrice(10000, 'REGULAR'), 10000);
  assert.equal(tierPrice(10000, 'VIP'), 15000);
  assert.equal(tierPrice(10000, 'REDUCED'), 5000);
  assert.equal(tierPrice(9999, 'VIP'), 14999);
  assert.equal(tierPrice(9999, 'REDUCED'), 5000);
  assert.equal(tierPrice(1, 'VIP'), 2);
});

test('tier limits are exposed', () => {
  assert.equal(maxSeatsForTier('VIP'), 6);
  assert.equal(maxSeatsForTier('REGULAR'), 4);
  assert.equal(maxSeatsForTier('REDUCED'), 2);
  assert.equal(TIERS.VIP.multiplier, 1.5);
});

test('unknown tier is rejected', () => {
  assert.throws(() => tierConfig('GOLD'), /Unknown membership tier/);
  assert.throws(() => tierPrice(100, 'GOLD'), /Unknown membership tier/);
  assert.throws(() => maxSeatsForTier(''), /Unknown membership tier/);
});
