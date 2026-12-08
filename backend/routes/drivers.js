// Purpose: List and manage drivers while exposing licence-expiry status.
import { Router } from 'express';
import { pool } from '../config/db.js';
import { authenticate, authorize, ROLES } from '../middleware/auth.js';
import { asyncHandler, HttpError } from '../middleware/errorHandler.js';
import {
  getExpiryStatus,
  parsePositiveInt,
  requireDateString,
  requireEnum,
  requireString,
} from '../utils/validators.js';

const router = Router();

const DRIVER_AVAILABILITIES = ['Available', 'On Trip', 'Off Duty', 'Suspended'];

/**
 * Attach computed licence expiry flags to a driver row.
 */
function decorateDriver(driver) {
  const licence = getExpiryStatus(driver.licence_expiry);
  return {
    ...driver,
    licence_status: licence.status,
    licence_days_remaining: licence.days_remaining,
    has_expiry_warning: licence.status !== 'Valid',
  };
}

function validateDriverPayload(body) {
  const name = requireString(body?.name, 'Driver name', 100);
  const phone = requireString(body?.phone, 'Phone number', 20);
  const email =
    typeof body?.email === 'string' && body.email.trim()
      ? requireString(body.email, 'Email', 150).toLowerCase()
      : null;
  const licence_no = requireString(body?.licence_no, 'Licence number', 40).toUpperCase();
  const licence_expiry = requireDateString(body?.licence_expiry, 'Licence expiry');
  const availability = body?.availability
    ? requireEnum(body.availability, DRIVER_AVAILABILITIES, 'Availability')
    : 'Available';

  return { name, phone, email, licence_no, licence_expiry, availability };
}

router.use(authenticate);

/**
 * GET /api/drivers
 * List drivers with optional availability/search filters and active-trip counts.
 */
router.get(
  '/',
  asyncHandler(async (req, res) => {
    const conditions = [];
    const params = [];

    if (req.query.availability) {
      const availability = requireEnum(
        String(req.query.availability),
        DRIVER_AVAILABILITIES,
        'Availability'
      );
      conditions.push('d.availability = ?');
      params.push(availability);
    }

    if (req.query.search) {
      const term = `%${String(req.query.search).trim()}%`;
      conditions.push('(d.name LIKE ? OR d.licence_no LIKE ? OR d.phone LIKE ?)');
      params.push(term, term, term);
    }

    const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const [rows] = await pool.execute(
      `SELECT d.driver_id, d.name, d.phone, d.email, d.licence_no, d.licence_expiry,
              d.availability, d.created_at, d.updated_at,
              COUNT(CASE WHEN t.status IN ('Scheduled', 'In Progress', 'Delayed') THEN 1 END) AS active_trip_count
       FROM drivers d
       LEFT JOIN trips t ON t.driver_id = d.driver_id
       ${whereClause}
       GROUP BY d.driver_id, d.name, d.phone, d.email, d.licence_no, d.licence_expiry,
                d.availability, d.created_at, d.updated_at
       ORDER BY d.driver_id DESC`,
      params
    );

    res.json({ drivers: rows.map(decorateDriver) });
  })
);

/**
 * GET /api/drivers/:id
 * Return one driver with computed licence-expiry status.
 */
router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const driverId = parsePositiveInt(req.params.id, 'Driver ID');
    const [rows] = await pool.execute(
      `SELECT driver_id, name, phone, email, licence_no, licence_expiry,
              availability, created_at, updated_at
       FROM drivers
       WHERE driver_id = ?
       LIMIT 1`,
      [driverId]
    );

    if (!rows[0]) {
      throw new HttpError(404, 'Driver not found.');
    }
    res.json({ driver: decorateDriver(rows[0]) });
  })
);

/**
 * POST /api/drivers
 * Create a driver after validating contact details, licence data, and availability.
 */
router.post(
  '/',
  authorize(ROLES.ADMIN, ROLES.OPS_MANAGER),
  asyncHandler(async (req, res) => {
    const data = validateDriverPayload(req.body);
    const [result] = await pool.execute(
      `INSERT INTO drivers (name, phone, email, licence_no, licence_expiry, availability)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [data.name, data.phone, data.email, data.licence_no, data.licence_expiry, data.availability]
    );

    const [created] = await pool.execute(
      `SELECT driver_id, name, phone, email, licence_no, licence_expiry,
              availability, created_at, updated_at
       FROM drivers WHERE driver_id = ?`,
      [result.insertId]
    );
    res.status(201).json({ driver: decorateDriver(created[0]) });
  })
);

/**
 * PUT /api/drivers/:id
 * Replace a driver's editable fields after applying the creation validations.
 */
router.put(
  '/:id',
  authorize(ROLES.ADMIN, ROLES.OPS_MANAGER),
  asyncHandler(async (req, res) => {
    const driverId = parsePositiveInt(req.params.id, 'Driver ID');
    const data = validateDriverPayload(req.body);

    const [result] = await pool.execute(
      `UPDATE drivers
       SET name = ?, phone = ?, email = ?, licence_no = ?, licence_expiry = ?, availability = ?
       WHERE driver_id = ?`,
      [
        data.name,
        data.phone,
        data.email,
        data.licence_no,
        data.licence_expiry,
        data.availability,
        driverId,
      ]
    );

    if (result.affectedRows === 0) {
      throw new HttpError(404, 'Driver not found.');
    }

    const [updated] = await pool.execute(
      `SELECT driver_id, name, phone, email, licence_no, licence_expiry,
              availability, created_at, updated_at
       FROM drivers WHERE driver_id = ?`,
      [driverId]
    );
    res.json({ driver: decorateDriver(updated[0]) });
  })
);

/**
 * DELETE /api/drivers/:id
 * Delete a driver unless existing trip relationships prevent it.
 */
router.delete(
  '/:id',
  authorize(ROLES.ADMIN, ROLES.OPS_MANAGER),
  asyncHandler(async (req, res) => {
    const driverId = parsePositiveInt(req.params.id, 'Driver ID');
    const [result] = await pool.execute(
      `DELETE FROM drivers WHERE driver_id = ?`,
      [driverId]
    );

    if (result.affectedRows === 0) {
      throw new HttpError(404, 'Driver not found.');
    }
    res.json({ message: 'Driver deleted successfully.' });
  })
);

export default router;
