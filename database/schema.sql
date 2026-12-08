-- ============================================================================
-- STFOMS — Smart Transport & Fleet Operations Management System
-- Database Schema (MySQL 8.0+)
-- Purpose: Define the fleet, operations, identity, booking, and maintenance tables.
-- ============================================================================

CREATE DATABASE IF NOT EXISTS stfoms
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE stfoms;

SET FOREIGN_KEY_CHECKS = 0;

DROP TABLE IF EXISTS maintenance;
DROP TABLE IF EXISTS bookings;
DROP TABLE IF EXISTS passengers;
DROP TABLE IF EXISTS trips;
DROP TABLE IF EXISTS stops;
DROP TABLE IF EXISTS routes;
DROP TABLE IF EXISTS drivers;
DROP TABLE IF EXISTS vehicles;
DROP TABLE IF EXISTS users;

SET FOREIGN_KEY_CHECKS = 1;

-- ----------------------------------------------------------------------------
-- 1. Users
-- ----------------------------------------------------------------------------
CREATE TABLE users (
  user_id       INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name          VARCHAR(100) NOT NULL,
  email         VARCHAR(150) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  role          ENUM(
                  'Administrator',
                  'Operations Manager',
                  'Booking Executive',
                  'Maintenance Staff',
                  'Viewer'
                ) NOT NULL,
  status        ENUM('Active', 'Inactive') NOT NULL DEFAULT 'Active',
  created_at    TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,

  -- Keep account email addresses unique so each login maps to one user.
  CONSTRAINT uq_users_email UNIQUE (email)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 2. Vehicles
-- ----------------------------------------------------------------------------
CREATE TABLE vehicles (
  vehicle_id       INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  registration_no  VARCHAR(20) NOT NULL,
  type             ENUM('Bus', 'Mini-Bus', 'Coach', 'Van', 'Shuttle') NOT NULL,
  capacity         INT UNSIGNED NOT NULL,
  fuel_type        ENUM('Diesel', 'Petrol', 'CNG', 'Electric', 'Hybrid') NOT NULL DEFAULT 'Diesel',
  status           ENUM('Active', 'Under Maintenance', 'Inactive') NOT NULL DEFAULT 'Active',
  insurance_expiry DATE NOT NULL,
  fitness_expiry   DATE NOT NULL,
  created_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,

  -- Prevent duplicate vehicle registrations and reject capacities outside the supported range.
  CONSTRAINT uq_vehicles_registration_no UNIQUE (registration_no),
  CONSTRAINT chk_vehicles_capacity CHECK (capacity > 0 AND capacity <= 100),

  -- Speed up registration lookups and fleet-status filters.
  INDEX idx_vehicles_registration_no (registration_no),
  INDEX idx_vehicles_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 3. Drivers
-- ----------------------------------------------------------------------------
CREATE TABLE drivers (
  driver_id      INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name           VARCHAR(100) NOT NULL,
  phone          VARCHAR(20) NOT NULL,
  email          VARCHAR(150) NULL,
  licence_no     VARCHAR(40) NOT NULL,
  licence_expiry DATE NOT NULL,
  availability   ENUM('Available', 'On Trip', 'Off Duty', 'Suspended') NOT NULL DEFAULT 'Available',
  created_at     TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at     TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,

  -- Licence numbers and phone numbers identify one driver each.
  CONSTRAINT uq_drivers_licence_no UNIQUE (licence_no),
  CONSTRAINT uq_drivers_phone UNIQUE (phone),

  -- Support availability filters and upcoming licence-expiry checks.
  INDEX idx_drivers_availability (availability),
  INDEX idx_drivers_licence_expiry (licence_expiry)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 4. Routes
-- ----------------------------------------------------------------------------
CREATE TABLE routes (
  route_id                INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  route_code              VARCHAR(20) NOT NULL,
  origin                  VARCHAR(100) NOT NULL,
  destination             VARCHAR(100) NOT NULL,
  distance_km             DECIMAL(7, 2) NOT NULL,
  estimated_duration_mins INT UNSIGNED NOT NULL,
  status                  ENUM('Active', 'Inactive') NOT NULL DEFAULT 'Active',
  created_at              TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,

  -- Route codes are unique, and route distance, duration, and endpoints must be valid.
  CONSTRAINT uq_routes_route_code UNIQUE (route_code),
  CONSTRAINT chk_routes_distance CHECK (distance_km > 0),
  CONSTRAINT chk_routes_duration CHECK (estimated_duration_mins > 0),
  CONSTRAINT chk_routes_endpoints CHECK (origin <> destination)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 5. Stops (Intermediate & Terminal Stops per Route)
-- ----------------------------------------------------------------------------
CREATE TABLE stops (
  stop_id        INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  route_id       INT UNSIGNED NOT NULL,
  stop_name      VARCHAR(100) NOT NULL,
  stop_order     INT UNSIGNED NOT NULL,
  offset_minutes INT UNSIGNED NOT NULL DEFAULT 0,

  -- Stops belong to a route and must have distinct names and positions on that route.
  CONSTRAINT fk_stops_route
    FOREIGN KEY (route_id) REFERENCES routes (route_id)
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT uq_stops_route_order UNIQUE (route_id, stop_order),
  CONSTRAINT uq_stops_route_name UNIQUE (route_id, stop_name),
  CONSTRAINT chk_stops_order CHECK (stop_order > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 6. Trips
-- ----------------------------------------------------------------------------
CREATE TABLE trips (
  trip_id    INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  route_id   INT UNSIGNED NOT NULL,
  vehicle_id INT UNSIGNED NOT NULL,
  driver_id  INT UNSIGNED NOT NULL,
  departure  DATETIME NOT NULL,
  arrival    DATETIME NOT NULL,
  fare       DECIMAL(10, 2) NOT NULL,
  status     ENUM('Scheduled', 'In Progress', 'Completed', 'Delayed', 'Cancelled') NOT NULL DEFAULT 'Scheduled',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,

  -- Trips must reference existing resources and have a forward schedule and non-negative fare.
  CONSTRAINT fk_trips_route
    FOREIGN KEY (route_id) REFERENCES routes (route_id)
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_trips_vehicle
    FOREIGN KEY (vehicle_id) REFERENCES vehicles (vehicle_id)
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_trips_driver
    FOREIGN KEY (driver_id) REFERENCES drivers (driver_id)
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT chk_trips_times CHECK (arrival > departure),
  CONSTRAINT chk_trips_fare CHECK (fare >= 0),

  -- Support departure/status filters and vehicle/driver schedule-overlap lookups.
  INDEX idx_trips_departure (departure),
  INDEX idx_trips_route_id (route_id),
  INDEX idx_trips_vehicle_schedule (vehicle_id, departure, arrival),
  INDEX idx_trips_driver_schedule (driver_id, departure, arrival),
  INDEX idx_trips_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 7. Passengers
-- ----------------------------------------------------------------------------
CREATE TABLE passengers (
  passenger_id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name         VARCHAR(100) NOT NULL,
  phone        VARCHAR(20) NOT NULL,
  email        VARCHAR(150) NULL,
  created_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,

  -- Avoid duplicate passenger contact details where supplied.
  CONSTRAINT uq_passengers_phone UNIQUE (phone),
  CONSTRAINT uq_passengers_email UNIQUE (email)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 8. Bookings
-- ----------------------------------------------------------------------------
CREATE TABLE bookings (
  booking_id     INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  trip_id        INT UNSIGNED NOT NULL,
  passenger_id   INT UNSIGNED NOT NULL,
  seat_no        INT UNSIGNED NOT NULL,
  amount         DECIMAL(10, 2) NOT NULL,
  refund_amount  DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
  payment_status ENUM('Paid', 'Pending', 'Refunded', 'Partially Refunded') NOT NULL DEFAULT 'Paid',
  status         ENUM('Confirmed', 'Cancelled') NOT NULL DEFAULT 'Confirmed',
  -- Enforces unique seat allocation only for active (Confirmed) bookings
  active_seat_no INT UNSIGNED GENERATED ALWAYS AS (
                   CASE WHEN status = 'Confirmed' THEN seat_no ELSE NULL END
                 ) STORED,
  booked_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  cancelled_at   DATETIME NULL,

  -- Preserve referenced trips/passengers; validate seat and money values at the database boundary.
  CONSTRAINT fk_bookings_trip
    FOREIGN KEY (trip_id) REFERENCES trips (trip_id)
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_bookings_passenger
    FOREIGN KEY (passenger_id) REFERENCES passengers (passenger_id)
    ON DELETE RESTRICT ON UPDATE CASCADE,
  -- The generated column makes this unique key apply only while a booking is confirmed.
  CONSTRAINT uq_bookings_trip_active_seat UNIQUE (trip_id, active_seat_no),
  CONSTRAINT chk_bookings_seat_no CHECK (seat_no > 0),
  CONSTRAINT chk_bookings_amount CHECK (amount >= 0),
  CONSTRAINT chk_bookings_refund CHECK (refund_amount >= 0 AND refund_amount <= amount),

  -- Support booking-state, chronological, and passenger-related queries.
  INDEX idx_bookings_status (status),
  INDEX idx_bookings_booked_at (booked_at),
  INDEX idx_bookings_passenger (passenger_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 9. Maintenance
-- ----------------------------------------------------------------------------
CREATE TABLE maintenance (
  maintenance_id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  vehicle_id     INT UNSIGNED NOT NULL,
  issue          VARCHAR(255) NOT NULL,
  priority       ENUM('Low', 'Medium', 'High', 'Critical') NOT NULL DEFAULT 'Medium',
  service_date   DATE NOT NULL,
  completed_date DATE NULL,
  cost           DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
  status         ENUM('Scheduled', 'In Progress', 'Completed') NOT NULL DEFAULT 'Scheduled',
  created_at     TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at     TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,

  -- Keep service records attached to vehicles and require valid costs and completion dates.
  CONSTRAINT fk_maintenance_vehicle
    FOREIGN KEY (vehicle_id) REFERENCES vehicles (vehicle_id)
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT chk_maintenance_cost CHECK (cost >= 0),
  CONSTRAINT chk_maintenance_dates CHECK (completed_date IS NULL OR completed_date >= service_date),

  -- Support per-vehicle active-job checks and service-date reports.
  INDEX idx_maintenance_vehicle_status (vehicle_id, status),
  INDEX idx_maintenance_service_date (service_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
