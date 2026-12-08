// Purpose: List and manage fleet vehicles, including document-expiry status.
import { Router } from 'express';
import { pool } from '../config/db.js';
import { authenticate, authorize, ROLES } from '../middleware/auth.js';
import { asyncHandler, HttpError } from '../middleware/errorHandler.js';
import {
  getExpiryStatus,
  parsePositiveInt,
  requireDateString,
  requireEnum,
  requireNumber,
  requireString,
} from '../utils/validators.js';

const router = Router();

const VEHICLE_TYPES = ['Bus', 'Mini-Bus', 'Coach', 'Van', 'Shuttle'];
const FUEL_TYPES = ['Diesel', 'Petrol', 'CNG', 'Electric', 'Hybrid'];
const VEHICLE_STATUSES = ['Active', 'Under Maintenance', 'Inactive'];

/**
 * Map friendly status aliases to the database ENUM values.
 */
function normalizeVehicleStatus(raw) {
  if (raw === 'Maintenance') return 'Under Maintenance';
  if (raw === 'Available') return 'Active';
  return raw;
}

/**
 * Attach computed insurance and fitness expiry flags to a vehicle row.
 */
function decorateVehicle(vehicle) {
  const insurance = getExpiryStatus(vehicle.insurance_expiry);
  const fitness = getExpiryStatus(vehicle.fitness_expiry);
  return {
    ...vehicle,
    insurance_status: insurance.status,
    insurance_days_remaining: insurance.days_remaining,
    fitness_status: fitness.status,
    fitness_days_remaining: fitness.days_remaining,
    has_expiry_warning: insurance.status !== 'Valid' || fitness.status !== 'Valid',
  };
}

function validateVehiclePayload(body) {
  const registration_no = requireString(body?.registration_no, 'Registration number', 20).toUpperCase();
  const type = requireEnum(body?.type, VEHICLE_TYPES, 'Vehicle type');
  const capacity = requireNumber(body?.capacity, 'Capacity', { min: 1, max: 100, integer: true });
  const fuel_type = body?.fuel_type
    ? requireEnum(body.fuel_type, FUEL_TYPES, 'Fuel type')
    : 'Diesel';
  const rawStatus = body?.status ? normalizeVehicleStatus(body.status) : 'Active';
  const status = requireEnum(rawStatus, VEHICLE_STATUSES, 'Vehicle status');
  const insurance_expiry = requireDateString(body?.insurance_expiry, 'Insurance expiry');
  const fitness_expiry = requireDateString(body?.fitness_expiry, 'Fitness expiry');

  return { registration_no, type, capacity, fuel_type, status, insurance_expiry, fitness_expiry };
}

router.use(authenticate);

/**
 * GET /api/vehicles
 * List vehicles with optional status or search filter and expiry status flags.
 */
router.get(
  '/',
  asyncHandler(async (req, res) => {
    const conditions = [];
    const params = [];

    if (req.query.status) {
      const status = requireEnum(
        normalizeVehicleStatus(String(req.query.status)),
        VEHICLE_STATUSES,
        'Status'
      );
      conditions.push('status = ?');
      params.push(status);
    }

    if (req.query.search) {
      const term = `%${String(req.query.search).trim()}%`;
      conditions.push('(registration_no LIKE ? OR type LIKE ? OR fuel_type LIKE ?)');
      params.push(term, term, term);
    }

    const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const [rows] = await pool.execute(
      `SELECT vehicle_id, registration_no, type, capacity, fuel_type, status,
              insurance_expiry, fitness_expiry, created_at, updated_at
       FROM vehicles
       ${whereClause}
       ORDER BY vehicle_id DESC`,
      params
    );

    res.json({ vehicles: rows.map(decorateVehicle) });
  })
);

/**
 * GET /api/vehicles/:id
 * Return one vehicle with insurance and fitness expiry flags.
 */
router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const vehicleId = parsePositiveInt(req.params.id, 'Vehicle ID');
    const [rows] = await pool.execute(
      `SELECT vehicle_id, registration_no, type, capacity, fuel_type, status,
              insurance_expiry, fitness_expiry, created_at, updated_at
       FROM vehicles
       WHERE vehicle_id = ?
       LIMIT 1`,
      [vehicleId]
    );

    if (!rows[0]) {
      throw new HttpError(404, 'Vehicle not found.');
    }
    res.json({ vehicle: decorateVehicle(rows[0]) });
  })
);

/**
 * POST /api/vehicles
 * Create a vehicle after validating its identity, capacity, status, and document dates.
 */
router.post(
  '/',
  authorize(ROLES.ADMIN, ROLES.OPS_MANAGER),
  asyncHandler(async (req, res) => {
    const data = validateVehiclePayload(req.body);
    const [result] = await pool.execute(
      `INSERT INTO vehicles
         (registration_no, type, capacity, fuel_type, status, insurance_expiry, fitness_expiry)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        data.registration_no,
        data.type,
        data.capacity,
        data.fuel_type,
        data.status,
        data.insurance_expiry,
        data.fitness_expiry,
      ]
    );

    const [created] = await pool.execute(
      `SELECT vehicle_id, registration_no, type, capacity, fuel_type, status,
              insurance_expiry, fitness_expiry, created_at, updated_at
       FROM vehicles WHERE vehicle_id = ?`,
      [result.insertId]
    );

    res.status(201).json({ vehicle: decorateVehicle(created[0]) });
  })
);

/**
 * PUT /api/vehicles/:id
 * Replace a vehicle's editable details after applying the same payload checks as creation.
 */
router.put(
  '/:id',
  authorize(ROLES.ADMIN, ROLES.OPS_MANAGER),
  asyncHandler(async (req, res) => {
    const vehicleId = parsePositiveInt(req.params.id, 'Vehicle ID');
    const data = validateVehiclePayload(req.body);

    const [result] = await pool.execute(
      `UPDATE vehicles
       SET registration_no = ?, type = ?, capacity = ?, fuel_type = ?,
           status = ?, insurance_expiry = ?, fitness_expiry = ?
       WHERE vehicle_id = ?`,
      [
        data.registration_no,
        data.type,
        data.capacity,
        data.fuel_type,
        data.status,
        data.insurance_expiry,
        data.fitness_expiry,
        vehicleId,
      ]
    );

    if (result.affectedRows === 0) {
      throw new HttpError(404, 'Vehicle not found.');
    }

    const [updated] = await pool.execute(
      `SELECT vehicle_id, registration_no, type, capacity, fuel_type, status,
              insurance_expiry, fitness_expiry, created_at, updated_at
       FROM vehicles WHERE vehicle_id = ?`,
      [vehicleId]
    );

    res.json({ vehicle: decorateVehicle(updated[0]) });
  })
);

/**
 * DELETE /api/vehicles/:id
 * Delete a vehicle unless database relationships prevent removing it.
 */
router.delete(
  '/:id',
  authorize(ROLES.ADMIN, ROLES.OPS_MANAGER),
  asyncHandler(async (req, res) => {
    const vehicleId = parsePositiveInt(req.params.id, 'Vehicle ID');
    const [result] = await pool.execute(
      `DELETE FROM vehicles WHERE vehicle_id = ?`,
      [vehicleId]
    );

    if (result.affectedRows === 0) {
      throw new HttpError(404, 'Vehicle not found.');
    }
    res.json({ message: 'Vehicle deleted successfully.' });
  })
);

export default router;
