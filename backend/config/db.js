// Purpose: Create the shared MySQL pool and provide transaction handling.
import mysql from 'mysql2/promise';
import { env } from './env.js';

/**
 * Shared MySQL connection pool configured via environment variables.
 */
export const pool = mysql.createPool({
  host: env.db.host,
  port: env.db.port,
  user: env.db.user,
  password: env.db.password,
  database: env.db.database,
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
