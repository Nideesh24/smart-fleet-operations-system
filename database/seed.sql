-- ============================================================================
-- STFOMS — Seed Data (MySQL 8.0+)
-- Purpose: Populate a demo workspace with users, fleet, routes, trips, bookings, and maintenance.
-- Demo password for all 5 seed users: Password@123
-- ============================================================================

USE stfoms;

-- ----------------------------------------------------------------------------
-- 1. Users (5 Roles)
-- ----------------------------------------------------------------------------
INSERT INTO users (name, email, password_hash, role, status) VALUES
  ('Aarav Mehta',    'admin@stfoms.local',       '$2a$10$axx0FqfFZ6aVlhg88i0SleBGYyLw0jW0muLoKmWcs8UfPNuN/EP32', 'Administrator',      'Active'),
  ('Priya Nair',     'ops@stfoms.local',         '$2a$10$kzgFlHJ2VjUAwom8q3XWq.DE62nv7aS5AG93ikbgcl8nEFC/o0pGG', 'Operations Manager', 'Active'),
  ('Rohan Kulkarni', 'booking@stfoms.local',     '$2a$10$wdwyVu/vNinsIg.IpN0ev.hzYD2veHnzRH6M5CtsBgP2WGvfP1Gpe', 'Booking Executive',  'Active'),
  ('Vikram Shetty',  'maintenance@stfoms.local', '$2a$10$Smt9wJGd3YNc70x4ukBF5uwRId9fTqsHG1c2TM/A89GUdnJY6SiO.', 'Maintenance Staff',  'Active'),
  ('Sneha Iyer',     'viewer@stfoms.local',      '$2a$10$V6QDZKcl42qRX9okSPVtZuG5sjsjbiuEfcArxZOLkBCrSZko4sNB6', 'Viewer',             'Active');

-- ----------------------------------------------------------------------------
-- 2. Vehicles (10 Vehicles)
-- Includes 2 vehicles expiring within 30 days and 1 expired/inactive vehicle
-- ----------------------------------------------------------------------------
INSERT INTO vehicles (registration_no, type, capacity, fuel_type, status, insurance_expiry, fitness_expiry) VALUES
  ('KA-01-FA-1001', 'Coach',    45, 'Diesel',   'Active',            DATE_ADD(CURRENT_DATE(), INTERVAL 180 DAY), DATE_ADD(CURRENT_DATE(), INTERVAL 210 DAY)),
  ('KA-01-FA-1002', 'Bus',      40, 'Diesel',   'Active',            DATE_ADD(CURRENT_DATE(), INTERVAL 12 DAY),  DATE_ADD(CURRENT_DATE(), INTERVAL 150 DAY)),
  ('KA-01-FA-1003', 'Bus',      36, 'CNG',      'Active',            DATE_ADD(CURRENT_DATE(), INTERVAL 240 DAY), DATE_ADD(CURRENT_DATE(), INTERVAL 95 DAY)),
  ('KA-01-FA-1004', 'Coach',    48, 'Diesel',   'Active',            DATE_ADD(CURRENT_DATE(), INTERVAL 120 DAY), DATE_ADD(CURRENT_DATE(), INTERVAL 220 DAY)),
  ('KA-05-FB-2001', 'Mini-Bus', 28, 'Diesel',   'Active',            DATE_ADD(CURRENT_DATE(), INTERVAL 90 DAY),  DATE_ADD(CURRENT_DATE(), INTERVAL 160 DAY)),
  ('KA-05-FB-2002', 'Bus',      32, 'Electric', 'Active',            DATE_ADD(CURRENT_DATE(), INTERVAL 300 DAY), DATE_ADD(CURRENT_DATE(), INTERVAL 300 DAY)),
  ('KA-03-FC-3001', 'Mini-Bus', 24, 'CNG',      'Active',            DATE_ADD(CURRENT_DATE(), INTERVAL 140 DAY), DATE_ADD(CURRENT_DATE(), INTERVAL 25 DAY)),
  ('KA-03-FC-3002', 'Coach',    42, 'Diesel',   'Under Maintenance', DATE_ADD(CURRENT_DATE(), INTERVAL 110 DAY), DATE_ADD(CURRENT_DATE(), INTERVAL 130 DAY)),
  ('KA-02-FD-4001', 'Shuttle',  16, 'Hybrid',   'Active',            DATE_ADD(CURRENT_DATE(), INTERVAL 200 DAY), DATE_ADD(CURRENT_DATE(), INTERVAL 18 DAY)),
  ('KA-04-FE-5001', 'Van',      20, 'Petrol',   'Inactive',          DATE_SUB(CURRENT_DATE(), INTERVAL 5 DAY),   DATE_ADD(CURRENT_DATE(), INTERVAL 45 DAY));

-- ----------------------------------------------------------------------------
-- 3. Drivers (8 Drivers)
-- Includes 1 driver with licence expiring within 30 days and 1 suspended
-- ----------------------------------------------------------------------------
INSERT INTO drivers (name, phone, email, licence_no, licence_expiry, availability) VALUES
  ('Suresh Gowda',   '+91-98450-11001', 'suresh.gowda@stfoms.local',  'KA01-2018-004121', DATE_ADD(CURRENT_DATE(), INTERVAL 420 DAY), 'On Trip'),
  ('Mahesh Patil',   '+91-98450-11002', 'mahesh.patil@stfoms.local',  'KA01-2019-008342', DATE_ADD(CURRENT_DATE(), INTERVAL 365 DAY), 'On Trip'),
  ('Karthik Rao',    '+91-98450-11003', 'karthik.rao@stfoms.local',   'KA05-2017-001923', DATE_ADD(CURRENT_DATE(), INTERVAL 290 DAY), 'Available'),
  ('Dinesh Verma',   '+91-98450-11004', 'dinesh.verma@stfoms.local',  'KA03-2020-005514', DATE_ADD(CURRENT_DATE(), INTERVAL 510 DAY), 'Available'),
  ('Imran Khan',     '+91-98450-11005', 'imran.khan@stfoms.local',    'KA02-2016-007725', DATE_ADD(CURRENT_DATE(), INTERVAL 210 DAY), 'Available'),
  ('Rajesh Kumar',   '+91-98450-11006', 'rajesh.kumar@stfoms.local',  'KA04-2018-003386', DATE_ADD(CURRENT_DATE(), INTERVAL 20 DAY),  'Available'),
  ('Prakash Joshi',  '+91-98450-11007', 'prakash.joshi@stfoms.local', 'KA01-2021-009147', DATE_ADD(CURRENT_DATE(), INTERVAL 600 DAY), 'Off Duty'),
  ('Nagaraj Shetty', '+91-98450-11008', 'nagaraj.shetty@stfoms.local','KA05-2015-002298', DATE_SUB(CURRENT_DATE(), INTERVAL 10 DAY),  'Suspended');

-- ----------------------------------------------------------------------------
-- 4. Routes (6 Routes)
-- ----------------------------------------------------------------------------
INSERT INTO routes (route_code, origin, destination, distance_km, estimated_duration_mins, status) VALUES
  ('RT-101', 'Bengaluru', 'Mysuru',     145.00, 180, 'Active'),
  ('RT-102', 'Bengaluru', 'Chennai',    346.00, 390, 'Active'),
  ('RT-103', 'Bengaluru', 'Hyderabad',  575.00, 540, 'Active'),
  ('RT-104', 'Mysuru',    'Madikeri',   118.00, 165, 'Active'),
  ('RT-105', 'Chennai',   'Puducherry', 155.00, 195, 'Active'),
  ('RT-106', 'Bengaluru', 'Mangaluru',  352.00, 420, 'Active');

-- ----------------------------------------------------------------------------
-- 5. Stops (Intermediate & Terminal Stops for all 6 Routes)
-- ----------------------------------------------------------------------------
INSERT INTO stops (route_id, stop_name, stop_order, offset_minutes) VALUES
  -- RT-101: Bengaluru -> Mysuru
  (1, 'Bengaluru Majestic', 1, 0),
  (1, 'Ramanagara',         2, 55),
  (1, 'Mandya',             3, 115),
  (1, 'Mysuru Central',     4, 180),
  -- RT-102: Bengaluru -> Chennai
  (2, 'Bengaluru Silk Board', 1, 0),
  (2, 'Hosur',                2, 50),
  (2, 'Krishnagiri',          3, 110),
  (2, 'Vellore',              4, 240),
  (2, 'Chennai Koyambedu',    5, 390),
  -- RT-103: Bengaluru -> Hyderabad
  (3, 'Bengaluru Hebbal', 1, 0),
  (3, 'Devanahalli',      2, 45),
  (3, 'Anantapur',        3, 210),
  (3, 'Kurnool',          4, 345),
  (3, 'Hyderabad MGBS',   5, 540),
  -- RT-104: Mysuru -> Madikeri
  (4, 'Mysuru Suburban', 1, 0),
  (4, 'Hunsur',          2, 50),
  (4, 'Kushalnagar',     3, 110),
  (4, 'Madikeri Depot',  4, 165),
  -- RT-105: Chennai -> Puducherry
  (5, 'Chennai CMBT',       1, 0),
  (5, 'Mahabalipuram',      2, 70),
  (5, 'Kalpakkam',          3, 110),
  (5, 'Puducherry Central', 4, 195),
  -- RT-106: Bengaluru -> Mangaluru
  (6, 'Bengaluru Yeshwantpur', 1, 0),
  (6, 'Hassan',                2, 165),
  (6, 'Sakleshpur',            3, 225),
  (6, 'Uppinangady',           4, 330),
  (6, 'Mangaluru Central',     5, 420);

-- ----------------------------------------------------------------------------
-- 6. Trips (20 Non-Overlapping Trips)
-- ----------------------------------------------------------------------------
INSERT INTO trips (route_id, vehicle_id, driver_id, departure, arrival, fare, status) VALUES
  -- Completed trips (previous & current month)
  (1, 1, 1, TIMESTAMP(DATE_SUB(CURRENT_DATE(), INTERVAL 32 DAY), '06:00:00'), TIMESTAMP(DATE_SUB(CURRENT_DATE(), INTERVAL 32 DAY), '09:00:00'),  350.00, 'Completed'),
  (2, 2, 2, TIMESTAMP(DATE_SUB(CURRENT_DATE(), INTERVAL 30 DAY), '07:00:00'), TIMESTAMP(DATE_SUB(CURRENT_DATE(), INTERVAL 30 DAY), '13:30:00'),  750.00, 'Completed'),
  (3, 3, 3, TIMESTAMP(DATE_SUB(CURRENT_DATE(), INTERVAL 25 DAY), '20:00:00'), TIMESTAMP(DATE_SUB(CURRENT_DATE(), INTERVAL 24 DAY), '05:00:00'), 1100.00, 'Completed'),
  (4, 4, 4, TIMESTAMP(DATE_SUB(CURRENT_DATE(), INTERVAL 18 DAY), '08:00:00'), TIMESTAMP(DATE_SUB(CURRENT_DATE(), INTERVAL 18 DAY), '10:45:00'),  320.00, 'Completed'),
  (5, 5, 5, TIMESTAMP(DATE_SUB(CURRENT_DATE(), INTERVAL 14 DAY), '09:00:00'), TIMESTAMP(DATE_SUB(CURRENT_DATE(), INTERVAL 14 DAY), '12:15:00'),  380.00, 'Completed'),
  (6, 6, 6, TIMESTAMP(DATE_SUB(CURRENT_DATE(), INTERVAL 10 DAY), '21:00:00'), TIMESTAMP(DATE_SUB(CURRENT_DATE(), INTERVAL 9 DAY),  '04:00:00'),  850.00, 'Completed'),
  (1, 7, 7, TIMESTAMP(DATE_SUB(CURRENT_DATE(), INTERVAL 5 DAY),  '10:00:00'), TIMESTAMP(DATE_SUB(CURRENT_DATE(), INTERVAL 5 DAY),  '13:00:00'),  350.00, 'Completed'),
  (2, 9, 1, TIMESTAMP(DATE_SUB(CURRENT_DATE(), INTERVAL 2 DAY),  '06:30:00'), TIMESTAMP(DATE_SUB(CURRENT_DATE(), INTERVAL 2 DAY),  '13:00:00'),  750.00, 'Completed'),
  -- Cancelled trip
  (4, 5, 5, TIMESTAMP(DATE_SUB(CURRENT_DATE(), INTERVAL 1 DAY),  '14:00:00'), TIMESTAMP(DATE_SUB(CURRENT_DATE(), INTERVAL 1 DAY),  '16:45:00'),  320.00, 'Cancelled'),
  -- In Progress trips (today)
  (1, 1, 1, DATE_SUB(NOW(), INTERVAL 1 HOUR), DATE_ADD(NOW(), INTERVAL 2 HOUR),  350.00, 'In Progress'),
  (2, 2, 2, DATE_SUB(NOW(), INTERVAL 2 HOUR), DATE_ADD(NOW(), INTERVAL 4 HOUR),  750.00, 'In Progress'),
  -- Upcoming Scheduled & Delayed trips
  (3, 3, 3, TIMESTAMP(DATE_ADD(CURRENT_DATE(), INTERVAL 1 DAY), '20:00:00'), TIMESTAMP(DATE_ADD(CURRENT_DATE(), INTERVAL 2 DAY), '05:00:00'), 1100.00, 'Scheduled'),
  (4, 4, 4, TIMESTAMP(DATE_ADD(CURRENT_DATE(), INTERVAL 1 DAY), '07:30:00'), TIMESTAMP(DATE_ADD(CURRENT_DATE(), INTERVAL 1 DAY), '10:15:00'),  320.00, 'Delayed'),
  (5, 5, 5, TIMESTAMP(DATE_ADD(CURRENT_DATE(), INTERVAL 2 DAY), '08:00:00'), TIMESTAMP(DATE_ADD(CURRENT_DATE(), INTERVAL 2 DAY), '11:15:00'),  380.00, 'Scheduled'),
  (6, 6, 6, TIMESTAMP(DATE_ADD(CURRENT_DATE(), INTERVAL 2 DAY), '21:30:00'), TIMESTAMP(DATE_ADD(CURRENT_DATE(), INTERVAL 3 DAY), '04:30:00'),  850.00, 'Scheduled'),
  (1, 7, 7, TIMESTAMP(DATE_ADD(CURRENT_DATE(), INTERVAL 3 DAY), '09:00:00'), TIMESTAMP(DATE_ADD(CURRENT_DATE(), INTERVAL 3 DAY), '12:00:00'),  350.00, 'Scheduled'),
  (2, 1, 1, TIMESTAMP(DATE_ADD(CURRENT_DATE(), INTERVAL 4 DAY), '06:00:00'), TIMESTAMP(DATE_ADD(CURRENT_DATE(), INTERVAL 4 DAY), '12:30:00'),  750.00, 'Scheduled'),
  (3, 2, 2, TIMESTAMP(DATE_ADD(CURRENT_DATE(), INTERVAL 5 DAY), '19:30:00'), TIMESTAMP(DATE_ADD(CURRENT_DATE(), INTERVAL 6 DAY), '04:30:00'), 1100.00, 'Scheduled'),
  (5, 9, 4, TIMESTAMP(DATE_ADD(CURRENT_DATE(), INTERVAL 6 DAY), '10:00:00'), TIMESTAMP(DATE_ADD(CURRENT_DATE(), INTERVAL 6 DAY), '13:15:00'),  380.00, 'Scheduled'),
  (6, 4, 3, TIMESTAMP(DATE_ADD(CURRENT_DATE(), INTERVAL 7 DAY), '21:00:00'), TIMESTAMP(DATE_ADD(CURRENT_DATE(), INTERVAL 8 DAY), '04:00:00'),  850.00, 'Scheduled');

-- ----------------------------------------------------------------------------
-- 7. Passengers (15 Passengers)
-- ----------------------------------------------------------------------------
INSERT INTO passengers (name, phone, email) VALUES
  ('Ananya Sharma',   '+91-99001-20001', 'ananya.sharma@example.com'),
  ('Siddharth Rao',   '+91-99001-20002', 'siddharth.rao@example.com'),
  ('Meera Krishnan',  '+91-99001-20003', 'meera.krishnan@example.com'),
  ('Arjun Deshmukh',  '+91-99001-20004', 'arjun.deshmukh@example.com'),
  ('Kavya Menon',     '+91-99001-20005', 'kavya.menon@example.com'),
  ('Nikhil Verma',    '+91-99001-20006', 'nikhil.verma@example.com'),
  ('Divya Hegde',     '+91-99001-20007', 'divya.hegde@example.com'),
  ('Rahul Kapoor',    '+91-99001-20008', 'rahul.kapoor@example.com'),
  ('Pooja Kulkarni',  '+91-99001-20009', 'pooja.kulkarni@example.com'),
  ('Varun Subramanian','+91-99001-20010','varun.s@example.com'),
  ('Neha Bhat',       '+91-99001-20011', 'neha.bhat@example.com'),
  ('Aditya Joshi',    '+91-99001-20012', 'aditya.joshi@example.com'),
  ('Shruti Nambiar',  '+91-99001-20013', 'shruti.nambiar@example.com'),
  ('Karan Malhotra',  '+91-99001-20014', 'karan.malhotra@example.com'),
  ('Tanvi Agarwal',   '+91-99001-20015', 'tanvi.agarwal@example.com');

-- ----------------------------------------------------------------------------
-- 8. Bookings (30 Bookings: Confirmed, Pending, Refunded, Partially Refunded)
-- ----------------------------------------------------------------------------
INSERT INTO bookings (trip_id, passenger_id, seat_no, amount, refund_amount, payment_status, status, booked_at, cancelled_at) VALUES
  (1,  1,  1,  350.00,   0.00, 'Paid',               'Confirmed', TIMESTAMP(DATE_SUB(CURRENT_DATE(), INTERVAL 33 DAY), '10:15:00'), NULL),
  (1,  2,  2,  350.00,   0.00, 'Paid',               'Confirmed', TIMESTAMP(DATE_SUB(CURRENT_DATE(), INTERVAL 33 DAY), '11:05:00'), NULL),
  (2,  3,  1,  750.00,   0.00, 'Paid',               'Confirmed', TIMESTAMP(DATE_SUB(CURRENT_DATE(), INTERVAL 31 DAY), '09:30:00'), NULL),
  (2,  4,  2,  750.00,   0.00, 'Paid',               'Confirmed', TIMESTAMP(DATE_SUB(CURRENT_DATE(), INTERVAL 31 DAY), '14:20:00'), NULL),
  (3,  5,  3, 1100.00,   0.00, 'Paid',               'Confirmed', TIMESTAMP(DATE_SUB(CURRENT_DATE(), INTERVAL 26 DAY), '12:00:00'), NULL),
  (3,  6,  4, 1100.00,1100.00, 'Refunded',           'Cancelled', TIMESTAMP(DATE_SUB(CURRENT_DATE(), INTERVAL 26 DAY), '12:30:00'), TIMESTAMP(DATE_SUB(CURRENT_DATE(), INTERVAL 25 DAY), '15:00:00')),
  (4,  7,  1,  320.00,   0.00, 'Paid',               'Confirmed', TIMESTAMP(DATE_SUB(CURRENT_DATE(), INTERVAL 19 DAY), '16:40:00'), NULL),
  (4,  8,  2,  320.00,   0.00, 'Paid',               'Confirmed', TIMESTAMP(DATE_SUB(CURRENT_DATE(), INTERVAL 19 DAY), '18:10:00'), NULL),
  (5,  9,  5,  380.00,   0.00, 'Paid',               'Confirmed', TIMESTAMP(DATE_SUB(CURRENT_DATE(), INTERVAL 15 DAY), '10:00:00'), NULL),
  (5,  10, 6,  380.00,   0.00, 'Paid',               'Confirmed', TIMESTAMP(DATE_SUB(CURRENT_DATE(), INTERVAL 15 DAY), '11:45:00'), NULL),
  (6,  11, 1,  850.00,   0.00, 'Paid',               'Confirmed', TIMESTAMP(DATE_SUB(CURRENT_DATE(), INTERVAL 11 DAY), '13:15:00'), NULL),
  (6,  12, 2,  850.00, 680.00, 'Partially Refunded', 'Cancelled', TIMESTAMP(DATE_SUB(CURRENT_DATE(), INTERVAL 11 DAY), '14:00:00'), TIMESTAMP(DATE_SUB(CURRENT_DATE(), INTERVAL 10 DAY), '10:30:00')),
  (7,  13, 3,  350.00,   0.00, 'Paid',               'Confirmed', TIMESTAMP(DATE_SUB(CURRENT_DATE(), INTERVAL 6 DAY),  '09:50:00'), NULL),
  (7,  14, 4,  350.00,   0.00, 'Paid',               'Confirmed', TIMESTAMP(DATE_SUB(CURRENT_DATE(), INTERVAL 6 DAY),  '15:10:00'), NULL),
  (8,  15, 1,  750.00,   0.00, 'Paid',               'Confirmed', TIMESTAMP(DATE_SUB(CURRENT_DATE(), INTERVAL 3 DAY),  '17:00:00'), NULL),
  (9,  1,  2,  320.00, 320.00, 'Refunded',           'Cancelled', TIMESTAMP(DATE_SUB(CURRENT_DATE(), INTERVAL 2 DAY),  '10:00:00'), TIMESTAMP(DATE_SUB(CURRENT_DATE(), INTERVAL 1 DAY),  '09:00:00')),
  (10, 2,  1,  350.00,   0.00, 'Paid',               'Confirmed', TIMESTAMP(DATE_SUB(CURRENT_DATE(), INTERVAL 1 DAY),  '12:30:00'), NULL),
  (10, 3,  2,  350.00,   0.00, 'Paid',               'Confirmed', TIMESTAMP(DATE_SUB(CURRENT_DATE(), INTERVAL 1 DAY),  '14:15:00'), NULL),
  (11, 4,  1,  750.00,   0.00, 'Paid',               'Confirmed', TIMESTAMP(DATE_SUB(CURRENT_DATE(), INTERVAL 1 DAY),  '18:45:00'), NULL),
  (12, 5,  1, 1100.00,   0.00, 'Paid',               'Confirmed', NOW(), NULL),
  (12, 6,  2, 1100.00,   0.00, 'Paid',               'Confirmed', NOW(), NULL),
  (12, 7,  3, 1100.00,   0.00, 'Pending',            'Confirmed', NOW(), NULL),
  (13, 8,  4,  320.00,   0.00, 'Paid',               'Confirmed', NOW(), NULL),
  (14, 9,  1,  380.00,   0.00, 'Paid',               'Confirmed', NOW(), NULL),
  (14, 10, 2,  380.00, 380.00, 'Refunded',           'Cancelled', NOW(), NOW()),
  (15, 11, 5,  850.00,   0.00, 'Paid',               'Confirmed', NOW(), NULL),
  (16, 12, 6,  350.00,   0.00, 'Paid',               'Confirmed', NOW(), NULL),
  (17, 13, 7,  750.00,   0.00, 'Paid',               'Confirmed', NOW(), NULL),
  (18, 14, 8, 1100.00,   0.00, 'Pending',            'Confirmed', NOW(), NULL),
  (20, 15, 9,  850.00,   0.00, 'Paid',               'Confirmed', NOW(), NULL);

-- ----------------------------------------------------------------------------
-- 9. Maintenance (6 Maintenance Records)
-- ----------------------------------------------------------------------------
INSERT INTO maintenance (vehicle_id, issue, priority, service_date, completed_date, cost, status) VALUES
  (1, 'Routine 40,000 km engine oil & filter service',    'Low',      DATE_SUB(CURRENT_DATE(), INTERVAL 40 DAY), DATE_SUB(CURRENT_DATE(), INTERVAL 39 DAY),  8500.00, 'Completed'),
  (2, 'Front brake pad replacement & alignment',         'Medium',   DATE_SUB(CURRENT_DATE(), INTERVAL 22 DAY), DATE_SUB(CURRENT_DATE(), INTERVAL 21 DAY), 14200.00, 'Completed'),
  (4, 'HVAC compressor belt replacement',                'High',     DATE_SUB(CURRENT_DATE(), INTERVAL 12 DAY), DATE_SUB(CURRENT_DATE(), INTERVAL 11 DAY), 19800.00, 'Completed'),
  (6, 'Battery thermal management diagnostic check',     'Medium',   DATE_SUB(CURRENT_DATE(), INTERVAL 6 DAY),  DATE_SUB(CURRENT_DATE(), INTERVAL 5 DAY),   6400.00, 'Completed'),
  (8, 'Clutch plate assembly overhaul & gearbox leak',   'Critical', DATE_SUB(CURRENT_DATE(), INTERVAL 1 DAY),  NULL,                                     32500.00, 'In Progress'),
  (3, 'CNG cylinder hydro-testing & valve inspection',   'Low',      DATE_ADD(CURRENT_DATE(), INTERVAL 14 DAY), NULL,                                      9500.00, 'Scheduled');
