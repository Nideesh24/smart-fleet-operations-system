// Purpose: Schedule and manage trips while enforcing resource, document, and overlap rules.
import { Router } from 'express';
import { pool, withTransaction } from '../config/db.js';
import { authenticate, authorize, ROLES } from '../middleware/auth.js';
import { asyncHandler, HttpError } from '../middleware/errorHandler.js';
import {
  parsePositiveInt,
  requireDateTimeString,
  requireEnum,
  requireNumber,
} from '../utils/validators.js';

const router = Router();

const TRIP_STATUSES = ['Scheduled', 'In Progress', 'Completed', 'Delayed', 'Cancelled'];

function validateTripPayload(body) {
  const route_id = parsePositiveInt(body?.route_id, 'Route ID');
  const vehicle_id = parsePositiveInt(body?.vehicle_id, 'Vehicle ID');
  const driver_id = parsePositiveInt(body?.driver_id, 'Driver ID');
  const departure = requireDateTimeString(body?.departure, 'Departure');
  const arrival = requireDateTimeString(body?.arrival, 'Arrival');

  if (new Date(arrival.replace(' ', 'T')) <= new Date(departure.replace(' ', 'T'))) {
    throw new HttpError(400, 'Arrival time must be strictly after departure time.');
  }

  const fare = requireNumber(body?.fare, 'Fare', { min: 0, max: 1000000 });
  const status = body?.status
    ? requireEnum(body.status, TRIP_STATUSES, 'Trip status')
    : 'Scheduled';

  return { route_id, vehicle_id, driver_id, departure, arrival, fare, status };
}

/**
 * Enforce all STFOMS scheduling rules inside a transaction before creating or updating a trip.
 */
async function assertTripSchedulingRules(conn, data, excludeTripId = null) {
  const { route_id, vehicle_id, driver_id, departure, arrival } = data;
  const depDate = departure.slice(0, 10);
  const arrDate = arrival.slice(0, 10);

  // 1. Validate active route
  const [routes] = await conn.execute(
    `SELECT route_id, status FROM routes WHERE route_id = ? LIMIT 1`,
    [route_id]
  );
  if (!routes[0]) {
    throw new HttpError(404, 'Selected route does not exist.');
  }
  if (routes[0].status !== 'Active') {
    throw new HttpError(409, 'Selected route is inactive and cannot be scheduled.');
  }

  // 2. Validate vehicle status, maintenance, insurance expiry, and fitness expiry
  const [vehicles] = await conn.execute(
    `SELECT vehicle_id, registration_no, capacity, status, insurance_expiry, fitness_expiry
     FROM vehicles
     WHERE vehicle_id = ?
     LIMIT 1
     FOR UPDATE`,
    [vehicle_id]
  );
  const vehicle = vehicles[0];
  if (!vehicle) {
    throw new HttpError(404, 'Selected vehicle does not exist.');
  }
  if (vehicle.status === 'Under Maintenance') {
    throw new HttpError(
      409,
      `Vehicle ${vehicle.registration_no} is under maintenance and cannot be scheduled.`
    );
  }
  if (vehicle.status !== 'Active') {
    throw new HttpError(
      409,
      `Vehicle ${vehicle.registration_no} is ${vehicle.status} and cannot be scheduled.`
    );
  }

  const [todayRows] = await conn.execute(`SELECT CURRENT_DATE() AS today`);
  const today = String(todayRows[0].today).slice(0, 10);

  // Documents must still be valid today and through the trip's arrival date.
  if (vehicle.insurance_expiry < today || vehicle.insurance_expiry < arrDate) {
    throw new HttpError(
      409,
      `Vehicle ${vehicle.registration_no} insurance expires on ${vehicle.insurance_expiry} and is invalid for this trip.`
    );
  }
  if (vehicle.fitness_expiry < today || vehicle.fitness_expiry < arrDate) {
    throw new HttpError(
      409,
      `Vehicle ${vehicle.registration_no} fitness certificate expires on ${vehicle.fitness_expiry} and is invalid for this trip.`
    );
  }

  const [maintConflicts] = await conn.execute(
    `SELECT maintenance_id, service_date, status
     FROM maintenance
     WHERE vehicle_id = ?
       AND (
         status = 'In Progress'
         OR (status = 'Scheduled' AND (service_date <= CURRENT_DATE() OR (service_date >= ? AND service_date <= ?)))
       )
     LIMIT 1`,
    [vehicle_id, depDate, arrDate]
  );
  if (maintConflicts[0]) {
    throw new HttpError(
      409,
      `Vehicle ${vehicle.registration_no} has ${maintConflicts[0].status} maintenance scheduled (${maintConflicts[0].service_date}).`
    );
  }

  // 3. Validate driver availability and licence expiry
  const [drivers] = await conn.execute(
    `SELECT driver_id, name, licence_expiry, availability
     FROM drivers
     WHERE driver_id = ?
     LIMIT 1
     FOR UPDATE`,
    [driver_id]
  );
  const driver = drivers[0];
  if (!driver) {
    throw new HttpError(404, 'Selected driver does not exist.');
  }
  if (driver.availability === 'Suspended' || driver.availability === 'Off Duty') {
    throw new HttpError(
      409,
      `Driver ${driver.name} is currently ${driver.availability} and cannot be assigned.`
    );
  }
  // A driver whose licence expires before the trip ends is not eligible for assignment.
  if (driver.licence_expiry < today || driver.licence_expiry < arrDate) {
    throw new HttpError(
      409,
      `Driver ${driver.name}'s licence expires on ${driver.licence_expiry} and is invalid for this trip.`
    );
  }

  // 4. Reject overlapping vehicle trips
  // An interval overlaps when it starts before this trip ends and ends after it starts.
  const excludeClause = excludeTripId ? 'AND trip_id <> ?' : '';
  const vehicleOverlapParams = excludeTripId
    ? [vehicle_id, arrival, departure, excludeTripId]
    : [vehicle_id, arrival, departure];

  // Ignore cancelled trips and, during edits, the trip being updated.
  const [vehicleOverlaps] = await conn.execute(
    `SELECT trip_id, departure, arrival
     FROM trips
     WHERE vehicle_id = ?
       AND status <> 'Cancelled'
       AND departure < ?
       AND arrival > ?
       ${excludeClause}
     LIMIT 1`,
    vehicleOverlapParams
  );
  if (vehicleOverlaps[0]) {
    throw new HttpError(
      409,
      `Vehicle ${vehicle.registration_no} already has an overlapping trip (#${vehicleOverlaps[0].trip_id}) from ${vehicleOverlaps[0].departure} to ${vehicleOverlaps[0].arrival}.`
    );
  }

  // 5. Reject overlapping driver trips
  const driverOverlapParams = excludeTripId
    ? [driver_id, arrival, departure, excludeTripId]
    : [driver_id, arrival, departure];

  const [driverOverlaps] = await conn.execute(
    `SELECT trip_id, departure, arrival
     FROM trips
     WHERE driver_id = ?
       AND status <> 'Cancelled'
       AND departure < ?
       AND arrival > ?
       ${excludeClause}
     LIMIT 1`,
    driverOverlapParams
  );
  if (driverOverlaps[0]) {
    throw new HttpError(
      409,
      `Driver ${driver.name} already has an overlapping trip (#${driverOverlaps[0].trip_id}) from ${driverOverlaps[0].departure} to ${driverOverlaps[0].arrival}.`
    );
  }

  return vehicle;
}

async function fetchTripById(executor, tripId) {
  const [rows] = await executor.execute(
    `SELECT
       t.trip_id, t.route_id, t.vehicle_id, t.driver_id,
       t.departure, t.arrival, t.fare, t.status, t.created_at, t.updated_at,
       r.route_code, r.origin, r.destination, r.distance_km,
       v.registration_no, v.type AS vehicle_type, v.capacity,
       d.name AS driver_name, d.phone AS driver_phone,
       COUNT(CASE WHEN b.status = 'Confirmed' THEN 1 END) AS booked_seats,
       (v.capacity - COUNT(CASE WHEN b.status = 'Confirmed' THEN 1 END)) AS available_seats
     FROM trips t
     INNER JOIN routes r ON r.route_id = t.route_id
     INNER JOIN vehicles v ON v.vehicle_id = t.vehicle_id
     INNER JOIN drivers d ON d.driver_id = t.driver_id
     LEFT JOIN bookings b ON b.trip_id = t.trip_id
     WHERE t.trip_id = ?
     GROUP BY
       t.trip_id, t.route_id, t.vehicle_id, t.driver_id,
       t.departure, t.arrival, t.fare, t.status, t.created_at, t.updated_at,
       r.route_code, r.origin, r.destination, r.distance_km,
       v.registration_no, v.type, v.capacity, d.name, d.phone
     LIMIT 1`,
    [tripId]
  );
  return rows[0] || null;
}

router.use(authenticate);

/**
 * GET /api/trips
 * List trips with optional status, route, upcoming-only, and text-search filters.
 */
router.get(
  '/',
  asyncHandler(async (req, res) => {
    const conditions = [];
    const params = [];

    if (req.query.status) {
      const status = requireEnum(String(req.query.status), TRIP_STATUSES, 'Status');
      conditions.push('t.status = ?');
      params.push(status);
    }

    if (req.query.route_id) {
      conditions.push('t.route_id = ?');
      params.push(parsePositiveInt(req.query.route_id, 'Route ID'));
    }

    if (req.query.upcoming === 'true') {
      conditions.push("t.departure >= NOW() AND t.status IN ('Scheduled', 'Delayed')");
    }

    if (req.query.search) {
      const term = `%${String(req.query.search).trim()}%`;
      conditions.push(
        '(r.route_code LIKE ? OR r.origin LIKE ? OR r.destination LIKE ? OR v.registration_no LIKE ? OR d.name LIKE ?)'
      );
      params.push(term, term, term, term, term);
    }

    const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const [rows] = await pool.execute(
      `SELECT
         t.trip_id, t.route_id, t.vehicle_id, t.driver_id,
         t.departure, t.arrival, t.fare, t.status, t.created_at, t.updated_at,
         r.route_code, r.origin, r.destination, r.distance_km,
         v.registration_no, v.type AS vehicle_type, v.capacity,
         d.name AS driver_name, d.phone AS driver_phone,
         COUNT(CASE WHEN b.status = 'Confirmed' THEN 1 END) AS booked_seats,
         (v.capacity - COUNT(CASE WHEN b.status = 'Confirmed' THEN 1 END)) AS available_seats
       FROM trips t
       INNER JOIN routes r ON r.route_id = t.route_id
       INNER JOIN vehicles v ON v.vehicle_id = t.vehicle_id
       INNER JOIN drivers d ON d.driver_id = t.driver_id
       LEFT JOIN bookings b ON b.trip_id = t.trip_id
       ${whereClause}
       GROUP BY
         t.trip_id, t.route_id, t.vehicle_id, t.driver_id,
         t.departure, t.arrival, t.fare, t.status, t.created_at, t.updated_at,
         r.route_code, r.origin, r.destination, r.distance_km,
         v.registration_no, v.type, v.capacity, d.name, d.phone
       ORDER BY t.departure DESC`,
      params
    );

    res.json({ trips: rows });
  })
);

/**
 * GET /api/trips/:id
 * Return one trip with route, vehicle, driver, and confirmed seat totals.
 */
router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const tripId = parsePositiveInt(req.params.id, 'Trip ID');
    const trip = await fetchTripById(pool, tripId);
    if (!trip) {
      throw new HttpError(404, 'Trip not found.');
    }
    res.json({ trip });
  })
);

/**
 * POST /api/trips
 * Create a trip only after its route, vehicle, driver, documents, and schedule pass validation.
 */
router.post(
  '/',
  authorize(ROLES.ADMIN, ROLES.OPS_MANAGER),
  asyncHandler(async (req, res) => {
    const data = validateTripPayload(req.body);

    const created = await withTransaction(async (conn) => {
      if (data.status !== 'Cancelled') {
        await assertTripSchedulingRules(conn, data);
      }

      const [result] = await conn.execute(
        `INSERT INTO trips (route_id, vehicle_id, driver_id, departure, arrival, fare, status)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          data.route_id,
          data.vehicle_id,
          data.driver_id,
          data.departure,
          data.arrival,
          data.fare,
          data.status,
        ]
      );

      return fetchTripById(conn, result.insertId);
    });

    res.status(201).json({ trip: created });
  })
);

/**
 * PUT /api/trips/:id
 * Update a trip while rechecking scheduling rules and ensuring existing bookings fit capacity.
 */
router.put(
  '/:id',
  authorize(ROLES.ADMIN, ROLES.OPS_MANAGER),
  asyncHandler(async (req, res) => {
    const tripId = parsePositiveInt(req.params.id, 'Trip ID');
    const data = validateTripPayload(req.body);

    const updated = await withTransaction(async (conn) => {
      const [existing] = await conn.execute(
        `SELECT trip_id FROM trips WHERE trip_id = ? LIMIT 1 FOR UPDATE`,
        [tripId]
      );
      if (!existing[0]) {
        throw new HttpError(404, 'Trip not found.');
      }

      if (data.status !== 'Cancelled') {
        const vehicle = await assertTripSchedulingRules(conn, data, tripId);
        const [bookingCheck] = await conn.execute(
          `SELECT COUNT(*) AS confirmed_count, COALESCE(MAX(seat_no), 0) AS max_seat
           FROM bookings
           WHERE trip_id = ? AND status = 'Confirmed'`,
          [tripId]
        );
        if (
          bookingCheck[0].confirmed_count > vehicle.capacity ||
          bookingCheck[0].max_seat > vehicle.capacity
        ) {
          throw new HttpError(
            409,
            `Cannot assign vehicle ${vehicle.registration_no} (capacity ${vehicle.capacity}) because existing bookings exceed capacity.`
          );
        }
      }

      await conn.execute(
        `UPDATE trips
         SET route_id = ?, vehicle_id = ?, driver_id = ?, departure = ?, arrival = ?, fare = ?, status = ?
         WHERE trip_id = ?`,
        [
          data.route_id,
          data.vehicle_id,
          data.driver_id,
          data.departure,
          data.arrival,
          data.fare,
          data.status,
          tripId,
        ]
      );

      return fetchTripById(conn, tripId);
    });

    res.json({ trip: updated });
  })
);

/**
 * DELETE /api/trips/:id
 * Delete a trip unless linked bookings prevent removal.
 */
router.delete(
  '/:id',
  authorize(ROLES.ADMIN, ROLES.OPS_MANAGER),
  asyncHandler(async (req, res) => {
    const tripId = parsePositiveInt(req.params.id, 'Trip ID');
    const [result] = await pool.execute(`DELETE FROM trips WHERE trip_id = ?`, [tripId]);
    if (result.affectedRows === 0) {
      throw new HttpError(404, 'Trip not found.');
    }
    res.json({ message: 'Trip deleted successfully.' });
  })
);

export default router;
