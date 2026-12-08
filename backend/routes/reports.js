// Purpose: Provide authenticated operational KPIs and six read-only analytical reports.
import { Router } from 'express';
import { pool } from '../config/db.js';
import { authenticate } from '../middleware/auth.js';
import { asyncHandler } from '../middleware/errorHandler.js';
import { requireNumber } from '../utils/validators.js';

const router = Router();

router.use(authenticate);

/**
 * GET /api/reports/summary
 * Operations dashboard KPI totals and counts.
 */
router.get(
  '/summary',
  asyncHandler(async (_req, res) => {
    const [fleetRows] = await pool.execute(
      `SELECT
         COUNT(*) AS total_vehicles,
         COUNT(CASE WHEN status = 'Active' THEN 1 END) AS active_vehicles,
         COUNT(CASE WHEN status = 'Under Maintenance' THEN 1 END) AS under_maintenance_vehicles,
         COUNT(CASE WHEN status = 'Inactive' THEN 1 END) AS inactive_vehicles
       FROM vehicles`
    );

    const [availableRows] = await pool.execute(
      `SELECT COUNT(*) AS available_vehicles FROM vw_available_vehicles`
    );

    const [driverRows] = await pool.execute(
      `SELECT
         COUNT(*) AS total_drivers,
         COUNT(CASE WHEN availability = 'Available' THEN 1 END) AS available_drivers
       FROM drivers`
    );

    const [tripRows] = await pool.execute(
      `SELECT
         COUNT(CASE WHEN departure >= NOW() AND status IN ('Scheduled', 'Delayed') THEN 1 END) AS upcoming_trips,
         COUNT(CASE WHEN status = 'In Progress' THEN 1 END) AS active_trips,
         COUNT(CASE WHEN status = 'Delayed' THEN 1 END) AS delayed_trips,
         COUNT(CASE WHEN status = 'Completed' THEN 1 END) AS completed_trips
       FROM trips`
    );

    const [bookingRows] = await pool.execute(
      `SELECT
         COUNT(CASE WHEN status = 'Confirmed' THEN 1 END) AS confirmed_bookings,
         COUNT(CASE WHEN status = 'Cancelled' THEN 1 END) AS cancelled_bookings,
         COALESCE(SUM(CASE WHEN payment_status <> 'Pending' THEN amount ELSE 0 END), 0.00) AS gross_revenue,
         COALESCE(SUM(refund_amount), 0.00) AS total_refunds,
         COALESCE(
           SUM(CASE WHEN payment_status <> 'Pending' THEN amount - refund_amount ELSE 0 END),
           0.00
         ) AS net_revenue
       FROM bookings`
    );

    const [maintenanceRows] = await pool.execute(
      `SELECT
         COUNT(CASE WHEN status IN ('Scheduled', 'In Progress') THEN 1 END) AS open_maintenance_jobs,
         COALESCE(SUM(cost), 0.00) AS total_maintenance_cost
       FROM maintenance`
    );

    const [expiryRows] = await pool.execute(
      `SELECT COUNT(*) AS expiring_documents_count
       FROM (
         SELECT vehicle_id FROM vehicles WHERE insurance_expiry <= DATE_ADD(CURRENT_DATE(), INTERVAL 30 DAY)
         UNION ALL
         SELECT vehicle_id FROM vehicles WHERE fitness_expiry <= DATE_ADD(CURRENT_DATE(), INTERVAL 30 DAY)
         UNION ALL
         SELECT driver_id FROM drivers WHERE licence_expiry <= DATE_ADD(CURRENT_DATE(), INTERVAL 30 DAY)
       ) AS alerts`
    );

    res.json({
      summary: {
        ...fleetRows[0],
        available_vehicles: availableRows[0].available_vehicles,
        ...driverRows[0],
        ...tripRows[0],
        ...bookingRows[0],
        ...maintenanceRows[0],
        expiring_documents_count: expiryRows[0].expiring_documents_count,
      },
    });
  })
);

/**
 * GET /api/reports/route-trips
 * Report 1: Route-wise trip count.
 * The left join keeps routes with no trips; conditional counts split each trip status.
 */
router.get(
  '/route-trips',
  asyncHandler(async (_req, res) => {
    const [rows] = await pool.execute(
      `SELECT
         r.route_id,
         r.route_code,
         r.origin,
         r.destination,
         r.distance_km,
         COUNT(t.trip_id) AS total_trips,
         COUNT(CASE WHEN t.status = 'Scheduled' THEN 1 END) AS scheduled_trips,
         COUNT(CASE WHEN t.status = 'In Progress' THEN 1 END) AS active_trips,
         COUNT(CASE WHEN t.status = 'Completed' THEN 1 END) AS completed_trips,
         COUNT(CASE WHEN t.status = 'Delayed' THEN 1 END) AS delayed_trips,
         COUNT(CASE WHEN t.status = 'Cancelled' THEN 1 END) AS cancelled_trips,
         ROUND(COALESCE(AVG(t.fare), 0.00), 2) AS avg_fare
       FROM routes r
       LEFT JOIN trips t ON t.route_id = r.route_id
       GROUP BY r.route_id, r.route_code, r.origin, r.destination, r.distance_km
       ORDER BY total_trips DESC, r.route_code ASC`
    );
    res.json({ data: rows });
  })
);

/**
 * GET /api/reports/trip-occupancy
 * Report 2: Trip occupancy percentage.
 * Reads the shared view so confirmed seats, capacity, occupancy, and net revenue stay aligned.
 */
router.get(
  '/trip-occupancy',
  asyncHandler(async (_req, res) => {
    const [rows] = await pool.execute(
      `SELECT
         trip_id,
         route_id,
         route_code,
         origin,
         destination,
         departure,
         arrival,
         fare,
         status,
         registration_no,
         vehicle_type,
         capacity,
         booked_seats,
         available_seats,
         occupancy_pct,
         net_revenue
       FROM vw_trip_occupancy
       ORDER BY departure DESC`
    );
    res.json({ data: rows });
  })
);

/**
 * GET /api/reports/revenue
 * Report 3: Daily and monthly revenue net of refunds.
 * Both groupings exclude pending collections and subtract recorded refunds from paid amounts.
 */
router.get(
  '/revenue',
  asyncHandler(async (_req, res) => {
    const [daily] = await pool.execute(
      `SELECT
         revenue_date,
         total_bookings,
         confirmed_bookings,
         cancelled_bookings,
         gross_amount,
         total_refunds,
         net_revenue
       FROM vw_daily_revenue
       ORDER BY revenue_date ASC`
    );

    const [monthly] = await pool.execute(
      `SELECT
         DATE_FORMAT(booked_at, '%Y-%m') AS revenue_month,
         COUNT(*) AS total_bookings,
         COUNT(CASE WHEN status = 'Confirmed' THEN 1 END) AS confirmed_bookings,
         COUNT(CASE WHEN status = 'Cancelled' THEN 1 END) AS cancelled_bookings,
         COALESCE(SUM(CASE WHEN payment_status <> 'Pending' THEN amount ELSE 0 END), 0.00) AS gross_amount,
         COALESCE(SUM(refund_amount), 0.00) AS total_refunds,
         COALESCE(
           SUM(CASE WHEN payment_status <> 'Pending' THEN amount - refund_amount ELSE 0 END),
           0.00
         ) AS net_revenue
       FROM bookings
       GROUP BY DATE_FORMAT(booked_at, '%Y-%m')
       ORDER BY revenue_month ASC`
    );

    res.json({ daily, monthly });
  })
);

/**
 * GET /api/reports/maintenance-cost
 * Report 4: Vehicle maintenance cost.
 * The left join includes vehicles without service jobs; open jobs are scheduled or in progress.
 */
router.get(
  '/maintenance-cost',
  asyncHandler(async (_req, res) => {
    const [rows] = await pool.execute(
      `SELECT
         v.vehicle_id,
         v.registration_no,
         v.type AS vehicle_type,
         v.status AS vehicle_status,
         COUNT(m.maintenance_id) AS maintenance_count,
         COUNT(CASE WHEN m.status IN ('Scheduled', 'In Progress') THEN 1 END) AS open_jobs,
         COALESCE(SUM(m.cost), 0.00) AS total_maintenance_cost,
         ROUND(COALESCE(AVG(m.cost), 0.00), 2) AS avg_maintenance_cost,
         MAX(m.service_date) AS last_service_date
       FROM vehicles v
       LEFT JOIN maintenance m ON m.vehicle_id = v.vehicle_id
       GROUP BY v.vehicle_id, v.registration_no, v.type, v.status
       ORDER BY total_maintenance_cost DESC, v.registration_no ASC`
    );
    res.json({ data: rows });
  })
);

/**
 * GET /api/reports/driver-workload
 * Report 5: Driver workload.
 * Cancelled trips remain counted as assignments but add no distance or driving hours.
 */
router.get(
  '/driver-workload',
  asyncHandler(async (_req, res) => {
    const [rows] = await pool.execute(
      `SELECT
         d.driver_id,
         d.name AS driver_name,
         d.licence_no,
         d.availability,
         COUNT(t.trip_id) AS total_assigned_trips,
         COUNT(CASE WHEN t.status = 'Completed' THEN 1 END) AS completed_trips,
         COUNT(CASE WHEN t.status IN ('Scheduled', 'Delayed', 'In Progress') THEN 1 END) AS active_or_upcoming_trips,
         COALESCE(SUM(CASE WHEN t.status <> 'Cancelled' THEN r.distance_km ELSE 0 END), 0.00) AS total_distance_km,
         ROUND(
           COALESCE(
             SUM(CASE WHEN t.status <> 'Cancelled' THEN TIMESTAMPDIFF(MINUTE, t.departure, t.arrival) ELSE 0 END) / 60.0,
             0.00
           ),
           2
         ) AS total_driving_hours
       FROM drivers d
       LEFT JOIN trips t ON t.driver_id = d.driver_id
       LEFT JOIN routes r ON r.route_id = t.route_id
       GROUP BY d.driver_id, d.name, d.licence_no, d.availability
       ORDER BY total_assigned_trips DESC, total_driving_hours DESC`
    );
    res.json({ data: rows });
  })
);

/**
 * GET /api/reports/document-expiries
 * Report 6: Upcoming document expiries within N days (default 30).
 * A validated day window includes already-expired documents and all three supported document types.
 */
router.get(
  '/document-expiries',
  asyncHandler(async (req, res) => {
    const days = req.query.days !== undefined
      ? requireNumber(req.query.days, 'Days', { min: 1, max: 365, integer: true })
      : 30;

    const [rows] = await pool.execute(
      `SELECT
         entity_type,
         entity_id,
         entity_label,
         document_type,
         expiry_date,
         DATEDIFF(expiry_date, CURRENT_DATE()) AS days_remaining,
         CASE
           WHEN expiry_date < CURRENT_DATE() THEN 'Expired'
           ELSE 'Expiring Within 30 Days'
         END AS alert_status
       FROM (
         SELECT
           'Vehicle' AS entity_type,
           v.vehicle_id AS entity_id,
           v.registration_no AS entity_label,
           'Insurance' AS document_type,
           v.insurance_expiry AS expiry_date
         FROM vehicles v
         WHERE v.insurance_expiry <= DATE_ADD(CURRENT_DATE(), INTERVAL ? DAY)

         UNION ALL

         SELECT
           'Vehicle' AS entity_type,
           v.vehicle_id AS entity_id,
           v.registration_no AS entity_label,
           'Fitness Certificate' AS document_type,
           v.fitness_expiry AS expiry_date
         FROM vehicles v
         WHERE v.fitness_expiry <= DATE_ADD(CURRENT_DATE(), INTERVAL ? DAY)

         UNION ALL

         SELECT
           'Driver' AS entity_type,
           d.driver_id AS entity_id,
           CONCAT(d.name, ' (', d.licence_no, ')') AS entity_label,
           'Driving Licence' AS document_type,
           d.licence_expiry AS expiry_date
         FROM drivers d
         WHERE d.licence_expiry <= DATE_ADD(CURRENT_DATE(), INTERVAL ? DAY)
       ) AS expiries
       ORDER BY expiry_date ASC, entity_type ASC`,
      [days, days, days]
    );

    res.json({ data: rows, window_days: days });
  })
);

export default router;
