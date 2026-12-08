// Purpose: Verify signed JWTs and enforce role-based access on protected routes.
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { HttpError } from './errorHandler.js';

export const ROLES = Object.freeze({
  ADMIN: 'Administrator',
  OPS_MANAGER: 'Operations Manager',
  BOOKING_EXEC: 'Booking Executive',
  MAINTENANCE_STAFF: 'Maintenance Staff',
  VIEWER: 'Viewer',
});

export const ALL_ROLES = Object.values(ROLES);

/**
 * Verify Bearer JWT token and attach `req.user`.
 */
export function authenticate(req, _res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return next(new HttpError(401, 'Authentication token is required.'));
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    return next(new HttpError(401, 'Authentication token is required.'));
  }

  try {
    // Only verified token claims are attached for downstream route and role checks.
    const payload = jwt.verify(token, env.jwt.secret);
    req.user = {
      user_id: payload.user_id,
      name: payload.name,
      email: payload.email,
      role: payload.role,
    };
    return next();
  } catch {
    return next(new HttpError(401, 'Invalid or expired authentication token.'));
  }
}

/**
 * Restrict route access to users matching one of the allowed roles.
 *
 * @param {...string} allowedRoles
 * @returns {import('express').RequestHandler}
 */
export function authorize(...allowedRoles) {
  return (req, _res, next) => {
    if (!req.user) {
      return next(new HttpError(401, 'Authentication required.'));
    }
    if (!allowedRoles.includes(req.user.role)) {
      // Authentication proves identity; this check separately enforces permission.
      return next(new HttpError(403, 'You do not have permission to perform this action.'));
    }
    return next();
  };
}
