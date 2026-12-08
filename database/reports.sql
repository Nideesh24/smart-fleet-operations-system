-- ============================================================================
-- STFOMS — Required Reporting Queries (MySQL 8.0+)
-- Purpose: Provide six standalone SQL queries for operational and financial analysis.
-- ============================================================================

USE stfoms;

-- ----------------------------------------------------------------------------
-- Report 1: Route-wise Trip Count
-- Summarises scheduled, completed, delayed, and cancelled trips per route.
-- The left join retains routes with no trips; average fare is calculated over matching trips.
-- ----------------------------------------------------------------------------
SELECT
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
GROUP BY
  r.route_id,
  r.route_code,
  r.origin,
  r.destination,
  r.distance_km
ORDER BY total_trips DESC, r.route_code ASC;

-- ----------------------------------------------------------------------------
-- Report 2: Trip Occupancy Percentage
-- Shows booked seats, capacity, available seats, and occupancy % per trip.
-- Only confirmed bookings occupy seats; cancelled bookings remain excluded from the count.
-- ----------------------------------------------------------------------------
SELECT
  t.trip_id,
  r.route_code,
  CONCAT(r.origin, ' -> ', r.destination) AS route_name,
  t.departure,
  t.status AS trip_status,
  v.registration_no,
  v.capacity,
  COUNT(CASE WHEN b.status = 'Confirmed' THEN 1 END) AS booked_seats,
  (v.capacity - COUNT(CASE WHEN b.status = 'Confirmed' THEN 1 END)) AS available_seats,
  ROUND(
    (COUNT(CASE WHEN b.status = 'Confirmed' THEN 1 END) * 100.0) / v.capacity,
    2
  ) AS occupancy_pct
FROM trips t
INNER JOIN routes r ON r.route_id = t.route_id
INNER JOIN vehicles v ON v.vehicle_id = t.vehicle_id
LEFT JOIN bookings b ON b.trip_id = t.trip_id
GROUP BY
  t.trip_id,
  r.route_code,
  r.origin,
  r.destination,
  t.departure,
  t.status,
  v.registration_no,
  v.capacity
ORDER BY t.departure DESC;

-- ----------------------------------------------------------------------------
-- Report 3A: Daily Revenue (Net of Refunds)
-- Groups bookings by booking date; pending payments add no gross or net revenue.
-- ----------------------------------------------------------------------------
SELECT
  DATE(b.booked_at) AS revenue_date,
  COUNT(*) AS total_bookings,
  COUNT(CASE WHEN b.status = 'Confirmed' THEN 1 END) AS confirmed_bookings,
  COUNT(CASE WHEN b.status = 'Cancelled' THEN 1 END) AS cancelled_bookings,
  COALESCE(SUM(CASE WHEN b.payment_status <> 'Pending' THEN b.amount ELSE 0 END), 0.00) AS gross_revenue,
  COALESCE(SUM(b.refund_amount), 0.00) AS total_refunds,
  COALESCE(
    SUM(CASE WHEN b.payment_status <> 'Pending' THEN b.amount - b.refund_amount ELSE 0 END),
    0.00
  ) AS net_revenue
FROM bookings b
GROUP BY DATE(b.booked_at)
ORDER BY revenue_date DESC;

-- ----------------------------------------------------------------------------
-- Report 3B: Monthly Revenue (Net of Refunds)
-- Uses the same payment and refund rules as the daily query, grouped by calendar month.
-- ----------------------------------------------------------------------------
SELECT
  DATE_FORMAT(b.booked_at, '%Y-%m') AS revenue_month,
  COUNT(*) AS total_bookings,
  COUNT(CASE WHEN b.status = 'Confirmed' THEN 1 END) AS confirmed_bookings,
  COUNT(CASE WHEN b.status = 'Cancelled' THEN 1 END) AS cancelled_bookings,
  COALESCE(SUM(CASE WHEN b.payment_status <> 'Pending' THEN b.amount ELSE 0 END), 0.00) AS gross_revenue,
  COALESCE(SUM(b.refund_amount), 0.00) AS total_refunds,
  COALESCE(
    SUM(CASE WHEN b.payment_status <> 'Pending' THEN b.amount - b.refund_amount ELSE 0 END),
    0.00
  ) AS net_revenue
FROM bookings b
GROUP BY DATE_FORMAT(b.booked_at, '%Y-%m')
ORDER BY revenue_month DESC;

-- ----------------------------------------------------------------------------
-- Report 4: Vehicle Maintenance Cost
-- Aggregates maintenance count, total spend, average cost, and open jobs.
-- The left join keeps vehicles with no service history in the report.
-- ----------------------------------------------------------------------------
SELECT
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
GROUP BY
  v.vehicle_id,
  v.registration_no,
  v.type,
  v.status
ORDER BY total_maintenance_cost DESC, v.registration_no ASC;

-- ----------------------------------------------------------------------------
-- Report 5: Driver Workload
-- Tracks assigned trips, completed/upcoming splits, distance, and drive hours.
-- Cancelled trips count as assignments but are excluded from distance and driving-hour totals.
-- ----------------------------------------------------------------------------
SELECT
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
GROUP BY
  d.driver_id,
  d.name,
  d.licence_no,
  d.availability
ORDER BY total_assigned_trips DESC, total_driving_hours DESC;

-- ----------------------------------------------------------------------------
-- Report 6: Upcoming Document Expiries (Within 30 Days or Already Expired)
-- Checks vehicle insurance, vehicle fitness, and driver licences.
-- Days remaining are relative to today; each document type is combined into one ordered result.
-- ----------------------------------------------------------------------------
SELECT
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
  WHERE v.insurance_expiry <= DATE_ADD(CURRENT_DATE(), INTERVAL 30 DAY)

  UNION ALL

  SELECT
    'Vehicle' AS entity_type,
    v.vehicle_id AS entity_id,
    v.registration_no AS entity_label,
    'Fitness Certificate' AS document_type,
    v.fitness_expiry AS expiry_date
  FROM vehicles v
  WHERE v.fitness_expiry <= DATE_ADD(CURRENT_DATE(), INTERVAL 30 DAY)

  UNION ALL

  SELECT
    'Driver' AS entity_type,
    d.driver_id AS entity_id,
    CONCAT(d.name, ' (', d.licence_no, ')') AS entity_label,
    'Driving Licence' AS document_type,
    d.licence_expiry AS expiry_date
  FROM drivers d
  WHERE d.licence_expiry <= DATE_ADD(CURRENT_DATE(), INTERVAL 30 DAY)
) AS expiries
ORDER BY expiry_date ASC, entity_type ASC;
