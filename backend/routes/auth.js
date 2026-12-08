// Purpose: Handle login, current-user lookup, and administrator-managed user accounts.
import { Router } from 'express';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { pool } from '../config/db.js';
import { env } from '../config/env.js';
import { authenticate, authorize, ALL_ROLES, ROLES } from '../middleware/auth.js';
import { asyncHandler, HttpError } from '../middleware/errorHandler.js';
import { parsePositiveInt, requireEnum, requireString } from '../utils/validators.js';

const router = Router();

const USER_STATUSES = ['Active', 'Inactive'];

/**
 * POST /api/auth/login
 * Authenticate user credentials via bcrypt and issue a signed JWT.
 */
router.post(
  '/login',
  asyncHandler(async (req, res) => {
    const email = requireString(req.body?.email, 'Email', 150).toLowerCase();
    const password = requireString(req.body?.password, 'Password', 200);

    const [rows] = await pool.execute(
      `SELECT user_id, name, email, password_hash, role, status
       FROM users
       WHERE LOWER(email) = ?
       LIMIT 1`,
      [email]
    );

    const user = rows[0];
    if (!user) {
      throw new HttpError(401, 'Invalid email or password.');
    }

    const passwordValid = await bcrypt.compare(password, user.password_hash);
    if (!passwordValid) {
      throw new HttpError(401, 'Invalid email or password.');
    }

    if (user.status !== 'Active') {
      throw new HttpError(403, 'User account is inactive. Contact an administrator.');
    }

    const token = jwt.sign(
      {
        user_id: user.user_id,
        name: user.name,
        email: user.email,
        role: user.role,
      },
      env.jwt.secret,
      { expiresIn: env.jwt.expiresIn }
    );

    res.json({
      token,
      user: {
        user_id: user.user_id,
        name: user.name,
        email: user.email,
        role: user.role,
        status: user.status,
      },
    });
  })
);

/**
 * GET /api/auth/me
 * Return the authenticated user's profile from the JWT payload.
 */
router.get(
  '/me',
  authenticate,
  asyncHandler(async (req, res) => {
    const [rows] = await pool.execute(
      `SELECT user_id, name, email, role, status, created_at
       FROM users
       WHERE user_id = ?
       LIMIT 1`,
      [req.user.user_id]
    );

    if (!rows[0]) {
      throw new HttpError(404, 'User not found.');
    }
    res.json({ user: rows[0] });
  })
);

/**
 * GET /api/auth/users
 * Administrator-only list of system users (never exposes password_hash).
 */
router.get(
  '/users',
  authenticate,
  authorize(ROLES.ADMIN),
  asyncHandler(async (_req, res) => {
    const [rows] = await pool.execute(
      `SELECT user_id, name, email, role, status, created_at, updated_at
       FROM users
       ORDER BY user_id ASC`
    );
    res.json({ users: rows });
  })
);

/**
 * POST /api/auth/users
 * Administrator-only user creation with bcrypt password hashing.
 */
router.post(
  '/users',
  authenticate,
  authorize(ROLES.ADMIN),
  asyncHandler(async (req, res) => {
    const name = requireString(req.body?.name, 'Name', 100);
    const email = requireString(req.body?.email, 'Email', 150).toLowerCase();
    const password = requireString(req.body?.password, 'Password', 200);
    if (password.length < 8) {
      throw new HttpError(400, 'Password must be at least 8 characters long.');
    }
    const role = requireEnum(req.body?.role, ALL_ROLES, 'Role');
    const status = req.body?.status
      ? requireEnum(req.body.status, USER_STATUSES, 'Status')
      : 'Active';

    const passwordHash = await bcrypt.hash(password, 10);

    const [result] = await pool.execute(
      `INSERT INTO users (name, email, password_hash, role, status)
       VALUES (?, ?, ?, ?, ?)`,
      [name, email, passwordHash, role, status]
    );

    const [created] = await pool.execute(
      `SELECT user_id, name, email, role, status, created_at
       FROM users WHERE user_id = ?`,
      [result.insertId]
    );

    res.status(201).json({ user: created[0] });
  })
);

/**
 * PATCH /api/auth/users/:id
 * Administrator-only user role or status update.
 */
router.patch(
  '/users/:id',
  authenticate,
  authorize(ROLES.ADMIN),
  asyncHandler(async (req, res) => {
    const userId = parsePositiveInt(req.params.id, 'User ID');
    const name = requireString(req.body?.name, 'Name', 100);
    const role = requireEnum(req.body?.role, ALL_ROLES, 'Role');
    const status = requireEnum(req.body?.status, USER_STATUSES, 'Status');

    const [result] = await pool.execute(
      `UPDATE users
       SET name = ?, role = ?, status = ?
       WHERE user_id = ?`,
      [name, role, status, userId]
    );

    if (result.affectedRows === 0) {
      throw new HttpError(404, 'User not found.');
    }

    const [updated] = await pool.execute(
      `SELECT user_id, name, email, role, status, updated_at
       FROM users WHERE user_id = ?`,
      [userId]
    );
    res.json({ user: updated[0] });
  })
);

export default router;
