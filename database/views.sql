-- ============================================================================
-- STFOMS — Database Views (MySQL 8.0+)
-- Purpose: Share reusable availability, occupancy, and revenue calculations with the API.
-- ============================================================================

USE stfoms;

-- ----------------------------------------------------------------------------
-- 1. vw_available_vehicles
--    Vehicles that are Active, have valid insurance & fitness certificates,
--    and are not currently on an In Progress trip or active maintenance.
--    Expiry dates include today; active maintenance includes due scheduled work.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE VIEW vw_available_vehicles AS
SELECT
  v.vehicle_id,
  v.registration_no,
  v.type,
  v.capacity,
  v.fuel_type,
  v.status,
  v.insurance_expiry,
  v.fitness_expiry
FROM vehicles v
WHERE v.status = 'Active'
  AND v.insurance_expiry >= CURRENT_DATE()
  AND v.fitness_expiry >= CURRENT_DATE()
  AND NOT EXISTS (
    SELECT 1
    FROM trips t
    WHERE t.vehicle_id = v.vehicle_id
      AND t.status = 'In Progress'
  )
  AND NOT EXISTS (
    SELECT 1
    FROM maintenance m
    WHERE m.vehicle_id = v.vehicle_id
      AND m.status IN ('Scheduled', 'In Progress')
      AND m.service_date <= CURRENT_DATE()
  );

-- ----------------------------------------------------------------------------
-- 2. vw_upcoming_trips
--    Upcoming scheduled or delayed trips with route, vehicle, driver, and
--    real-time seat availability.
--    Only confirmed bookings count as occupied seats.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE VIEW vw_upcoming_trips AS
SELECT
  t.trip_id,
  r.route_id,
  r.route_code,
  r.origin,
  r.destination,
  r.distance_km,
  t.departure,
  t.arrival,
  t.fare,
  t.status,
  v.vehicle_id,
  v.registration_no,
  v.type AS vehicle_type,
  v.capacity,
  d.driver_id,
  d.name AS driver_name,
  d.phone AS driver_phone,
  COUNT(b.booking_id) AS booked_seats,
  (v.capacity - COUNT(b.booking_id)) AS available_seats
FROM trips t
INNER JOIN routes r ON r.route_id = t.route_id
INNER JOIN vehicles v ON v.vehicle_id = t.vehicle_id
INNER JOIN drivers d ON d.driver_id = t.driver_id
LEFT JOIN bookings b
  ON b.trip_id = t.trip_id
  AND b.status = 'Confirmed'
WHERE t.departure >= NOW()
  AND t.status IN ('Scheduled', 'Delayed')
GROUP BY
  t.trip_id,
  r.route_id,
  r.route_code,
  r.origin,
  r.destination,
  r.distance_km,
  t.departure,
  t.arrival,
  t.fare,
  t.status,
  v.vehicle_id,
  v.registration_no,
  v.type,
  v.capacity,
  d.driver_id,
  d.name,
  d.phone;

-- ----------------------------------------------------------------------------
-- 3. vw_trip_occupancy
--    Seat occupancy and net confirmed revenue metrics for every trip.
--    The percentage uses confirmed seats; revenue excludes pending payments and subtracts refunds.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE VIEW vw_trip_occupancy AS
SELECT
  t.trip_id,
  r.route_id,
  r.route_code,
  r.origin,
  r.destination,
  t.departure,
  t.arrival,
  t.fare,
  t.status,
  v.vehicle_id,
  v.registration_no,
  v.type AS vehicle_type,
  v.capacity,
  COUNT(CASE WHEN b.status = 'Confirmed' THEN 1 END) AS booked_seats,
  (v.capacity - COUNT(CASE WHEN b.status = 'Confirmed' THEN 1 END)) AS available_seats,
  ROUND(
    (COUNT(CASE WHEN b.status = 'Confirmed' THEN 1 END) * 100.0) / v.capacity,
    2
  ) AS occupancy_pct,
  COALESCE(SUM(CASE WHEN b.payment_status <> 'Pending' THEN b.amount - b.refund_amount ELSE 0 END), 0.00) AS net_revenue
FROM trips t
INNER JOIN routes r ON r.route_id = t.route_id
INNER JOIN vehicles v ON v.vehicle_id = t.vehicle_id
LEFT JOIN bookings b ON b.trip_id = t.trip_id
GROUP BY
  t.trip_id,
  r.route_id,
  r.route_code,
  r.origin,
  r.destination,
  t.departure,
  t.arrival,
  t.fare,
  t.status,
  v.vehicle_id,
  v.registration_no,
  v.type,
  v.capacity;

-- ----------------------------------------------------------------------------
-- 4. vw_daily_revenue
--    Daily booking volume, gross collections, refunds, and net revenue.
--    Each row is grouped by booking date, with pending amounts excluded from collections.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE VIEW vw_daily_revenue AS
SELECT
  DATE(b.booked_at) AS revenue_date,
  COUNT(*) AS total_bookings,
  COUNT(CASE WHEN b.status = 'Confirmed' THEN 1 END) AS confirmed_bookings,
  COUNT(CASE WHEN b.status = 'Cancelled' THEN 1 END) AS cancelled_bookings,
  COALESCE(SUM(CASE WHEN b.payment_status <> 'Pending' THEN b.amount ELSE 0 END), 0.00) AS gross_amount,
  COALESCE(SUM(b.refund_amount), 0.00) AS total_refunds,
  COALESCE(
    SUM(CASE WHEN b.payment_status <> 'Pending' THEN b.amount - b.refund_amount ELSE 0 END),
    0.00
  ) AS net_revenue
FROM bookings b
GROUP BY DATE(b.booked_at)
ORDER BY revenue_date DESC;
