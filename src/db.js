import fs from 'node:fs';
import path from 'node:path';
import { Sequelize } from 'sequelize';

export function createSequelize(dbPath) {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  return new Sequelize({
    dialect: 'sqlite',
    storage: dbPath,
    logging: false,
    // SQLite has a single writer. Sequelize's SQLite dialect uses one default
    // connection plus one connection per transaction; write transactions are
    // serialized explicitly in src/services/transactions.js.
    pool: { max: 1, min: 1, idle: 10000, acquire: 30000 },
  });
}

export async function prepareDatabase(sequelize) {
  await sequelize.authenticate();
  await sequelize.query('PRAGMA foreign_keys = ON;');
  await sequelize.query('PRAGMA busy_timeout = 5000;');
  if (sequelize.options.storage !== ':memory:') {
    await sequelize.query('PRAGMA journal_mode = WAL;');
  }
}

/**
 * Database-boundary guarantees that complement the unique active-seat index:
 * audit rows are append-only even if a future route tries to modify them.
 */
export async function installDatabaseInvariants(sequelize) {
  await sequelize.query(`
    CREATE TRIGGER IF NOT EXISTS audit_logs_no_update
    BEFORE UPDATE ON audit_logs
    BEGIN
      SELECT RAISE(ABORT, 'audit_logs is append-only');
    END;
  `);
  await sequelize.query(`
    CREATE TRIGGER IF NOT EXISTS audit_logs_no_delete
    BEFORE DELETE ON audit_logs
    BEGIN
      SELECT RAISE(ABORT, 'audit_logs is append-only');
    END;
  `);
}
