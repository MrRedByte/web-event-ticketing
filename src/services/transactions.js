import { Transaction } from 'sequelize';

export const ACTIVE_SLOT = 1;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function isBusy(error) {
  const message = String(error?.message ?? '');
  return message.includes('SQLITE_BUSY') || message.includes('database is locked');
}

/**
 * Sequelize opens a separate SQLite connection for every transaction, so concurrent
 * BEGIN IMMEDIATE attempts contend on the database write lock. This process-level
 * mutex serializes write transactions (the single-process deployment model), keeping
 * latency predictable. The unique active-seat index remains the authoritative guard.
 */
let writeQueue = Promise.resolve();

async function withWriteLock(work) {
  const previous = writeQueue;
  let release;
  writeQueue = new Promise((resolve) => {
    release = resolve;
  });
  await previous.catch(() => {});
  try {
    return await work();
  } finally {
    release();
  }
}

export async function withImmediateTransaction(sequelize, work) {
  return withWriteLock(async () => {
    let lastError;
    for (let attempt = 0; attempt < 5; attempt += 1) {
      try {
        return await sequelize.transaction({ type: Transaction.TYPES.IMMEDIATE }, work);
      } catch (error) {
        lastError = error;
        if (!isBusy(error) || attempt === 4) throw error;
        await sleep(25 * (attempt + 1));
      }
    }
    throw lastError;
  });
}
