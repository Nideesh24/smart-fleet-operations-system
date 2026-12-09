// Purpose: Create the shared MySQL pool and provide transaction handling.
import mysql from 'mysql2/promise';
import { env } from './env.js';

const isLocalDb =
  env.db.host === 'localhost' || env.db.host === '127.0.0.1';

/**
 * Shared MySQL connection pool configured via environment variables.
 */
export const pool = mysql.createPool({
  host: env.db.host,
  port: env.db.port,
  user: env.db.user,
  password: env.db.password,
  database: env.db.database,
  ssl:
    isLocalDb || process.env.DB_SSL === 'false'
      ? undefined
      : {
          minVersion: 'TLSv1.2',
          rejectUnauthorized: true,
        },
  waitForConnections: true,
  connectionLimit: env.db.connectionLimit,
  queueLimit: 0,
  dateStrings: true,
  allowPublicKeyRetrieval: true,
});

/**
 * Execute an asynchronous callback inside an explicit SQL transaction.
 * Automatically commits on success and rolls back on any thrown error.
 *
 * @template T
 * @param {(conn: import('mysql2/promise').PoolConnection) => Promise<T>} callback
 * @returns {Promise<T>}
 */
export async function withTransaction(callback) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const result = await callback(conn);
    await conn.commit();
    return result;
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}