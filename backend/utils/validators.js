// Purpose: Validate and normalize IDs, request fields, dates, and expiry status.
import { HttpError } from '../middleware/errorHandler.js';

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DATETIME_RE = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2})?$/;

/**
 * Parse and validate a positive integer ID (e.g. route `:id`).
 *
 * @param {unknown} value
 * @param {string} [label='ID']
 * @returns {number}
 */
export function parsePositiveInt(value, label = 'ID') {
  const num = Number(value);
  if (!Number.isInteger(num) || num <= 0) {
    throw new HttpError(400, `${label} must be a positive integer.`);
  }
  return num;
}

/**
 * Require a non-empty trimmed string within a maximum length.
 *
 * @param {unknown} value
 * @param {string} label
 * @param {number} [maxLen=255]
 * @returns {string}
 */
export function requireString(value, label, maxLen = 255) {
  if (typeof value !== 'string' || !value.trim()) {
    throw new HttpError(400, `${label} is required.`);
  }
  const trimmed = value.trim();
  if (trimmed.length > maxLen) {
    throw new HttpError(400, `${label} must be at most ${maxLen} characters.`);
  }
  return trimmed;
}

/**
 * Validate a number within [min, max].
 *
 * @param {unknown} value
 * @param {string} label
 * @param {{ min?: number, max?: number, integer?: boolean }} [opts]
 * @returns {number}
 */
export function requireNumber(value, label, { min = 0, max = Infinity, integer = false } = {}) {
  const num = Number(value);
  if (!Number.isFinite(num)) {
    throw new HttpError(400, `${label} must be a valid number.`);
  }
  if (integer && !Number.isInteger(num)) {
    throw new HttpError(400, `${label} must be an integer.`);
  }
  if (num < min || num > max) {
    throw new HttpError(400, `${label} must be between ${min} and ${max}.`);
  }
  return num;
}

/**
 * Validate an enum value against an allowed list.
 *
 * @param {unknown} value
 * @param {readonly string[]} allowed
 * @param {string} label
 * @returns {string}
 */
export function requireEnum(value, allowed, label) {
  if (typeof value !== 'string' || !allowed.includes(value)) {
    throw new HttpError(400, `${label} must be one of: ${allowed.join(', ')}.`);
  }
  return value;
}

/**
 * Validate an ISO YYYY-MM-DD date string.
 *
 * @param {unknown} value
 * @param {string} label
 * @returns {string}
 */
export function requireDateString(value, label) {
  if (typeof value !== 'string' || !ISO_DATE_RE.test(value.trim())) {
    throw new HttpError(400, `${label} must be in YYYY-MM-DD format.`);
  }
  const trimmed = value.trim();
  const parsed = new Date(`${trimmed}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== trimmed) {
    throw new HttpError(400, `${label} is not a valid calendar date.`);
  }
  return trimmed;
}

/**
 * Normalize YYYY-MM-DD HH:MM(:SS) or ISO datetime into MySQL DATETIME string.
 *
 * @param {unknown} value
 * @param {string} label
 * @returns {string}
 */
export function requireDateTimeString(value, label) {
  if (typeof value !== 'string') {
    throw new HttpError(400, `${label} must be a valid date-time string.`);
  }
  const normalized = value.trim().replace('T', ' ').replace(/\.\d+Z?$/, '').replace(/Z$/, '');
  if (!DATETIME_RE.test(normalized)) {
    throw new HttpError(400, `${label} must be in YYYY-MM-DD HH:MM:SS format.`);
  }
  const withSeconds = normalized.length === 16 ? `${normalized}:00` : normalized;
  const parsed = new Date(withSeconds.replace(' ', 'T'));
  if (Number.isNaN(parsed.getTime())) {
    throw new HttpError(400, `${label} is not a valid date-time.`);
  }
  return withSeconds;
}

/**
 * Compute expiry status flag and remaining days relative to today.
 *
 * @param {string | Date} dateValue
 * @param {number} [warningDays=30]
 * @returns {{ status: 'Expired' | 'Expiring Soon' | 'Valid', days_remaining: number }}
 */
export function getExpiryStatus(dateValue, warningDays = 30) {
  const dateStr = typeof dateValue === 'string'
    ? dateValue.slice(0, 10)
    : dateValue.toISOString().slice(0, 10);

  const now = new Date();
  const todayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const [year, month, day] = dateStr.split('-').map(Number);
  const targetUtc = Date.UTC(year, month - 1, day);
  const daysRemaining = Math.round((targetUtc - todayUtc) / 86400000);

  if (daysRemaining < 0) {
    return { status: 'Expired', days_remaining: daysRemaining };
  }
  if (daysRemaining <= warningDays) {
    return { status: 'Expiring Soon', days_remaining: daysRemaining };
  }
  return { status: 'Valid', days_remaining: daysRemaining };
}
