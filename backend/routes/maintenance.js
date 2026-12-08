// Purpose: Manage vehicle service records and keep fleet status in sync with active jobs.
import { Router } from 'express';
import { pool, withTransaction } from '../config/db.js';
import { authenticate, authorize, ROLES } from '../middleware/auth.js';
import { asyncHandler, HttpError } from '../middleware/errorHandler.js';
import {
  parsePositiveInt,
  requireDateString,
  requireEnum,
  requireNumber,
  requireString,
} from '../utils/validators.js';

const router = Router();

const PRIORITIES = ['Low', 'Medium', 'High', 'Critical'];
const MAINTENANCE_STATUSES = ['Scheduled', 'In Progress', 'Completed'];

function validateMaintenancePayload(body) {
  const vehicle_id = parsePositiveInt(body?.vehicle_id, 'Vehicle ID');
  const issue = requireString(body?.issue, 'Issue description', 255);
  const priority = body?.priority
    ? requireEnum(body.priority, PRIORITIES, 'Priority')
    : 'Medium';
  const service_date = requireDateString(body?.service_date, 'Service date');
  const completed_date =
    body?.completed_date !== undefined && body.completed_date !== null && body.completed_date !== ''
      ? requireDateString(body.completed_date, 'Completed date')
      : null;

  if (completed_date && completed_date < service_date) {
    throw new HttpError(400, 'Completed date cannot be earlier than service date.');
  }

  const cost =
    body?.cost !== undefined && body.cost !== null && body.cost !== ''
      ? requireNumber(body.cost, 'Cost', { min: 0, max: 10000000 })
      : 0;
  const status = body?.status
    ? requireEnum(body.status, MAINTENANCE_STATUSES, 'Maintenance status')
    : 'Scheduled';

  return { vehicle_id, issue, priority, service_date, completed_date, cost, status };
}

/**
 * Synchronize a vehicle's status with its active maintenance jobs:
 * - Sets 'Under Maintenance' when an 'In Progress' or due 'Scheduled' job exists.
 * - Restores 'Active' when all active maintenance jobs are completed/removed.
 */
async function syncVehicleMaintenanceStatus(conn, vehicleId) {
  const [activeJobs] = await conn.execute(
    `SELECT maintenance_id
     FROM maintenance
     WHERE vehicle_id = ?
       AND (
         status = 'In Progress'
         OR (status = 'Scheduled' AND service_date <= CURRENT_DATE())
       )
     LIMIT 1`,
    [vehicleId]
  );

  if (activeJobs[0]) {
    await conn.execute(
      `UPDATE vehicles
       SET status = 'Under Maintenance'
       WHERE vehicle_id = ? AND status <> 'Inactive'`,
      [vehicleId]
    );
  } else {
    await conn.execute(
      `UPDATE vehicles
       SET status = 'Active'
       WHERE vehicle_id = ? AND status = 'Under Maintenance'`,
      [vehicleId]
    );
  }
}

async function fetchMaintenanceById(executor, maintenanceId) {
  const [rows] = await executor.execute(
    `SELECT
       m.maintenance_id, m.vehicle_id, m.issue, m.priority,
       m.service_date, m.completed_date, m.cost, m.status,
       m.created_at, m.updated_at,
       v.registration_no, v.type AS vehicle_type, v.status AS vehicle_status
     FROM maintenance m
     INNER JOIN vehicles v ON v.vehicle_id = m.vehicle_id
     WHERE m.maintenance_id = ?
     LIMIT 1`,
    [maintenanceId]
  );
  return rows[0] || null;
}

router.use(authenticate);

/**
 * GET /api/maintenance
 * List service records with optional status, priority, and vehicle filters.
 */
router.get(
  '/',
  asyncHandler(async (req, res) => {
    const conditions = [];
    const params = [];

    if (req.query.status) {
      const status = requireEnum(String(req.query.status), MAINTENANCE_STATUSES, 'Status');
      conditions.push('m.status = ?');
      params.push(status);
    }

    if (req.query.priority) {
      const priority = requireEnum(String(req.query.priority), PRIORITIES, 'Priority');
      conditions.push('m.priority = ?');
      params.push(priority);
    }

    if (req.query.vehicle_id) {
      conditions.push('m.vehicle_id = ?');
      params.push(parsePositiveInt(req.query.vehicle_id, 'Vehicle ID'));
    }

    const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const [rows] = await pool.execute(
      `SELECT
         m.maintenance_id, m.vehicle_id, m.issue, m.priority,
         m.service_date, m.completed_date, m.cost, m.status,
         m.created_at, m.updated_at,
         v.registration_no, v.type AS vehicle_type, v.status AS vehicle_status
       FROM maintenance m
       INNER JOIN vehicles v ON v.vehicle_id = m.vehicle_id
       ${whereClause}
       ORDER BY m.service_date DESC, m.maintenance_id DESC`,
      params
    );

    res.json({ maintenance: rows });
  })
);

/**
 * GET /api/maintenance/:id
 * Return one service record together with its vehicle details.
 */
router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const maintenanceId = parsePositiveInt(req.params.id, 'Maintenance ID');
    const record = await fetchMaintenanceById(pool, maintenanceId);
    if (!record) {
      throw new HttpError(404, 'Maintenance record not found.');
    }
    res.json({ maintenance: record });
  })
);

/**
 * POST /api/maintenance
 * Create a service record and synchronize the vehicle status in the same transaction.
 */
router.post(
  '/',
  authorize(ROLES.ADMIN, ROLES.OPS_MANAGER, ROLES.MAINTENANCE_STAFF),
  asyncHandler(async (req, res) => {
    const data = validateMaintenancePayload(req.body);

    const created = await withTransaction(async (conn) => {
      const [vehicles] = await conn.execute(
        `SELECT vehicle_id FROM vehicles WHERE vehicle_id = ? LIMIT 1 FOR UPDATE`,
        [data.vehicle_id]
      );
      if (!vehicles[0]) {
        throw new HttpError(404, 'Vehicle not found.');
      }

      const [todayRows] = await conn.execute(`SELECT CURRENT_DATE() AS today`);
      const today = String(todayRows[0].today).slice(0, 10);
      const completedDate =
        data.status === 'Completed' ? data.completed_date || today : data.completed_date;

      const [result] = await conn.execute(
        `INSERT INTO maintenance
           (vehicle_id, issue, priority, service_date, completed_date, cost, status)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          data.vehicle_id,
          data.issue,
          data.priority,
          data.service_date,
          completedDate,
          data.cost,
          data.status,
        ]
      );

      await syncVehicleMaintenanceStatus(conn, data.vehicle_id);
      return fetchMaintenanceById(conn, result.insertId);
    });

    res.status(201).json({ maintenance: created });
  })
);

/**
 * PUT /api/maintenance/:id
 * Update a service record and resynchronize both old and new vehicle assignments.
 */
router.put(
  '/:id',
  authorize(ROLES.ADMIN, ROLES.OPS_MANAGER, ROLES.MAINTENANCE_STAFF),
  asyncHandler(async (req, res) => {
    const maintenanceId = parsePositiveInt(req.params.id, 'Maintenance ID');
    const data = validateMaintenancePayload(req.body);

    const updated = await withTransaction(async (conn) => {
      const [existing] = await conn.execute(
        `SELECT maintenance_id, vehicle_id FROM maintenance WHERE maintenance_id = ? LIMIT 1 FOR UPDATE`,
        [maintenanceId]
      );
      if (!existing[0]) {
        throw new HttpError(404, 'Maintenance record not found.');
      }

      const [vehicles] = await conn.execute(
        `SELECT vehicle_id FROM vehicles WHERE vehicle_id = ? LIMIT 1 FOR UPDATE`,
        [data.vehicle_id]
      );
      if (!vehicles[0]) {
        throw new HttpError(404, 'Vehicle not found.');
      }

      const [todayRows] = await conn.execute(`SELECT CURRENT_DATE() AS today`);
      const today = String(todayRows[0].today).slice(0, 10);
      const completedDate =
        data.status === 'Completed' ? data.completed_date || today : data.completed_date;

      await conn.execute(
        `UPDATE maintenance
         SET vehicle_id = ?, issue = ?, priority = ?, service_date = ?,
             completed_date = ?, cost = ?, status = ?
         WHERE maintenance_id = ?`,
        [
          data.vehicle_id,
          data.issue,
          data.priority,
          data.service_date,
          completedDate,
          data.cost,
          data.status,
          maintenanceId,
        ]
      );

      await syncVehicleMaintenanceStatus(conn, data.vehicle_id);
      if (existing[0].vehicle_id !== data.vehicle_id) {
        await syncVehicleMaintenanceStatus(conn, existing[0].vehicle_id);
      }

      return fetchMaintenanceById(conn, maintenanceId);
    });

    res.json({ maintenance: updated });
  })
);

/**
 * DELETE /api/maintenance/:id
 * Remove a service record and refresh its vehicle's maintenance status.
 */
router.delete(
  '/:id',
  authorize(ROLES.ADMIN, ROLES.OPS_MANAGER, ROLES.MAINTENANCE_STAFF),
  asyncHandler(async (req, res) => {
    const maintenanceId = parsePositiveInt(req.params.id, 'Maintenance ID');

    await withTransaction(async (conn) => {
      const [existing] = await conn.execute(
        `SELECT maintenance_id, vehicle_id FROM maintenance WHERE maintenance_id = ? LIMIT 1 FOR UPDATE`,
        [maintenanceId]
      );
      if (!existing[0]) {
        throw new HttpError(404, 'Maintenance record not found.');
      }

      await conn.execute(`DELETE FROM maintenance WHERE maintenance_id = ?`, [maintenanceId]);
      await syncVehicleMaintenanceStatus(conn, existing[0].vehicle_id);
    });

    res.json({ message: 'Maintenance record deleted successfully.' });
  })
);

export default router;
