// Purpose: Find passengers, manage seat bookings and cancellations, and report trip revenue.
import { Router } from 'express';
import { pool, withTransaction } from '../config/db.js';
import { authenticate, authorize, ROLES } from '../middleware/auth.js';
import { asyncHandler, HttpError } from '../middleware/errorHandler.js';
import {
  parsePositiveInt,
  requireEnum,
  requireNumber,
  requireString,
} from '../utils/validators.js';

const router = Router();

const BOOKING_STATUSES = ['Confirmed', 'Cancelled'];
const PAYMENT_OPTIONS_ON_CREATE = ['Paid', 'Pending'];

/**
 * Resolve an existing passenger by ID or create/find by phone inside a transaction.
 */
async function resolvePassengerId(conn, body) {
  if (body?.passenger_id !== undefined && body.passenger_id !== null && body.passenger_id !== '') {
    const passengerId = parsePositiveInt(body.passenger_id, 'Passenger ID');
    const [rows] = await conn.execute(
      `SELECT passenger_id FROM passengers WHERE passenger_id = ? LIMIT 1`,
      [passengerId]
    );
    if (!rows[0]) {
      throw new HttpError(404, 'Passenger not found.');
    }
    return passengerId;
  }

  const p = body?.passenger || body;
  const name = requireString(p?.name, 'Passenger name', 100);
  const phone = requireString(p?.phone, 'Passenger phone', 20);
  const email =
    typeof p?.email === 'string' && p.email.trim()
      ? requireString(p.email, 'Passenger email', 150).toLowerCase()
      : null;

  const [existing] = await conn.execute(
    `SELECT passenger_id FROM passengers WHERE phone = ? LIMIT 1`,
    [phone]
  );
  if (existing[0]) {
    return existing[0].passenger_id;
  }

  const [inserted] = await conn.execute(
    `INSERT INTO passengers (name, phone, email) VALUES (?, ?, ?)`,
    [name, phone, email]
  );
  return inserted.insertId;
}

/**
 * Compute confirmed bookings total minus refunds for a trip.
 */
async function getTripRevenueSummary(executor, tripId) {
  // Pending payments are excluded from collections; recorded refunds reduce net revenue.
  const [rows] = await executor.execute(
    `SELECT
       COUNT(CASE WHEN status = 'Confirmed' THEN 1 END) AS confirmed_bookings,
       COALESCE(SUM(CASE WHEN payment_status <> 'Pending' THEN amount ELSE 0 END), 0.00) AS gross_amount,
       COALESCE(SUM(refund_amount), 0.00) AS total_refunds,
       COALESCE(SUM(CASE WHEN payment_status <> 'Pending' THEN amount - refund_amount ELSE 0 END), 0.00) AS net_revenue
     FROM bookings
     WHERE trip_id = ?`,
    [tripId]
  );
  return rows[0];
}

async function fetchBookingById(executor, bookingId) {
  const [rows] = await executor.execute(
    `SELECT
       b.booking_id, b.trip_id, b.passenger_id, b.seat_no,
       b.amount, b.refund_amount, b.payment_status, b.status,
       b.booked_at, b.cancelled_at,
       p.name AS passenger_name, p.phone AS passenger_phone, p.email AS passenger_email,
       t.departure, t.arrival, t.status AS trip_status,
       r.route_code, r.origin, r.destination,
       v.registration_no, v.capacity
     FROM bookings b
     INNER JOIN passengers p ON p.passenger_id = b.passenger_id
     INNER JOIN trips t ON t.trip_id = b.trip_id
     INNER JOIN routes r ON r.route_id = t.route_id
     INNER JOIN vehicles v ON v.vehicle_id = t.vehicle_id
     WHERE b.booking_id = ?
     LIMIT 1`,
    [bookingId]
  );
  return rows[0] || null;
}

router.use(authenticate);

/**
 * GET /api/bookings/passengers
 * Search or list registered passengers for booking selection.
 */
router.get(
  '/passengers',
  asyncHandler(async (req, res) => {
    const params = [];
    let whereClause = '';
    if (req.query.search) {
      const term = `%${String(req.query.search).trim()}%`;
      whereClause = 'WHERE name LIKE ? OR phone LIKE ? OR email LIKE ?';
      params.push(term, term, term);
    }
    const [rows] = await pool.execute(
      `SELECT passenger_id, name, phone, email, created_at
       FROM passengers
       ${whereClause}
       ORDER BY name ASC`,
      params
    );
    res.json({ passengers: rows });
  })
);

/**
 * GET /api/bookings/trip/:tripId/seats
 * Return vehicle capacity, occupied seats, and trip revenue summary for seat map UI.
 */
router.get(
  '/trip/:tripId/seats',
  asyncHandler(async (req, res) => {
    const tripId = parsePositiveInt(req.params.tripId, 'Trip ID');
    const [trips] = await pool.execute(
      `SELECT t.trip_id, t.fare, t.status, v.capacity, v.registration_no,
              r.route_code, r.origin, r.destination, t.departure
       FROM trips t
       INNER JOIN vehicles v ON v.vehicle_id = t.vehicle_id
       INNER JOIN routes r ON r.route_id = t.route_id
       WHERE t.trip_id = ?
       LIMIT 1`,
      [tripId]
    );

    if (!trips[0]) {
      throw new HttpError(404, 'Trip not found.');
    }

    const [occupied] = await pool.execute(
      `SELECT b.booking_id, b.seat_no, b.payment_status, p.name AS passenger_name
       FROM bookings b
       INNER JOIN passengers p ON p.passenger_id = b.passenger_id
       WHERE b.trip_id = ? AND b.status = 'Confirmed'
       ORDER BY b.seat_no ASC`,
      [tripId]
    );

    const revenue = await getTripRevenueSummary(pool, tripId);

    res.json({
      trip: trips[0],
      occupied_seats: occupied.map((row) => row.seat_no),
      seat_details: occupied,
      revenue,
    });
  })
);

/**
 * GET /api/bookings
 */
router.get(
  '/',
  asyncHandler(async (req, res) => {
    const conditions = [];
    const params = [];

    if (req.query.trip_id) {
      conditions.push('b.trip_id = ?');
      params.push(parsePositiveInt(req.query.trip_id, 'Trip ID'));
    }

    if (req.query.status) {
      const status = requireEnum(String(req.query.status), BOOKING_STATUSES, 'Booking status');
      conditions.push('b.status = ?');
      params.push(status);
    }

    if (req.query.search) {
      const term = `%${String(req.query.search).trim()}%`;
      conditions.push(
        '(p.name LIKE ? OR p.phone LIKE ? OR r.route_code LIKE ? OR v.registration_no LIKE ?)'
      );
      params.push(term, term, term, term);
    }

    const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const [rows] = await pool.execute(
      `SELECT
         b.booking_id, b.trip_id, b.passenger_id, b.seat_no,
         b.amount, b.refund_amount, b.payment_status, b.status,
         b.booked_at, b.cancelled_at,
         p.name AS passenger_name, p.phone AS passenger_phone, p.email AS passenger_email,
         t.departure, t.arrival, t.status AS trip_status,
         r.route_code, r.origin, r.destination,
         v.registration_no, v.capacity
       FROM bookings b
       INNER JOIN passengers p ON p.passenger_id = b.passenger_id
       INNER JOIN trips t ON t.trip_id = b.trip_id
       INNER JOIN routes r ON r.route_id = t.route_id
       INNER JOIN vehicles v ON v.vehicle_id = t.vehicle_id
       ${whereClause}
       ORDER BY b.booked_at DESC, b.booking_id DESC`,
      params
    );

    res.json({ bookings: rows });
  })
);

/**
 * GET /api/bookings/:id
 * Return a booking with its passenger, trip, route, and vehicle details.
 */
router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const bookingId = parsePositiveInt(req.params.id, 'Booking ID');
    const booking = await fetchBookingById(pool, bookingId);
    if (!booking) {
      throw new HttpError(404, 'Booking not found.');
    }
    res.json({ booking });
  })
);

/**
 * POST /api/bookings
 * Create a booking inside an explicit SQL transaction, preventing over-capacity
 * and duplicate seat allocations.
 */
router.post(
  '/',
  authorize(ROLES.ADMIN, ROLES.OPS_MANAGER, ROLES.BOOKING_EXEC),
  asyncHandler(async (req, res) => {
    const tripId = parsePositiveInt(req.body?.trip_id, 'Trip ID');
    const seatNo = requireNumber(req.body?.seat_no, 'Seat number', {
      min: 1,
      max: 100,
      integer: true,
    });
    const paymentStatus = req.body?.payment_status
      ? requireEnum(req.body.payment_status, PAYMENT_OPTIONS_ON_CREATE, 'Payment status')
      : 'Paid';

    const result = await withTransaction(async (conn) => {
      // Lock trip & vehicle capacity to serialize concurrent bookings for this trip
      const [trips] = await conn.execute(
        `SELECT t.trip_id, t.fare, t.status, v.capacity
         FROM trips t
         INNER JOIN vehicles v ON v.vehicle_id = t.vehicle_id
         WHERE t.trip_id = ?
         LIMIT 1
         FOR UPDATE`,
        [tripId]
      );
      const trip = trips[0];
      if (!trip) {
        throw new HttpError(404, 'Trip not found.');
      }
      if (trip.status === 'Cancelled' || trip.status === 'Completed') {
        throw new HttpError(409, `Cannot book seats on a ${trip.status} trip.`);
      }

      if (seatNo > trip.capacity) {
        throw new HttpError(
          400,
          `Seat #${seatNo} exceeds vehicle capacity (${trip.capacity} seats).`
        );
      }

      const [counts] = await conn.execute(
        `SELECT COUNT(*) AS occupied_count
         FROM bookings
         WHERE trip_id = ? AND status = 'Confirmed'
         FOR UPDATE`,
        [tripId]
      );
      if (counts[0].occupied_count >= trip.capacity) {
        throw new HttpError(409, 'This trip has reached full vehicle capacity.');
      }

      const [seatCheck] = await conn.execute(
        `SELECT booking_id
         FROM bookings
         WHERE trip_id = ? AND seat_no = ? AND status = 'Confirmed'
         LIMIT 1`,
        [tripId, seatNo]
      );
      if (seatCheck[0]) {
        // Confirmed seats are unique per trip; cancelled bookings no longer occupy a seat.
        throw new HttpError(409, `Seat #${seatNo} is already booked on this trip.`);
      }

      const passengerId = await resolvePassengerId(conn, req.body);

      const [inserted] = await conn.execute(
        `INSERT INTO bookings (trip_id, passenger_id, seat_no, amount, refund_amount, payment_status, status)
         VALUES (?, ?, ?, ?, 0.00, ?, 'Confirmed')`,
        [tripId, passengerId, seatNo, trip.fare, paymentStatus]
      );

      const booking = await fetchBookingById(conn, inserted.insertId);
      const revenue = await getTripRevenueSummary(conn, tripId);
      return { booking, revenue };
    });

    res.status(201).json(result);
  })
);

/**
 * Cancel a booking inside an explicit SQL transaction, releasing the seat
 * and recording refund adjustments.
 */
async function handleCancelBooking(req, res) {
  const bookingId = parsePositiveInt(req.params.id, 'Booking ID');

  const result = await withTransaction(async (conn) => {
    const [rows] = await conn.execute(
      `SELECT booking_id, trip_id, amount, refund_amount, payment_status, status
       FROM bookings
       WHERE booking_id = ?
       LIMIT 1
       FOR UPDATE`,
      [bookingId]
    );
    const existing = rows[0];
    if (!existing) {
      throw new HttpError(404, 'Booking not found.');
    }
    if (existing.status === 'Cancelled') {
      throw new HttpError(409, 'Booking is already cancelled.');
    }

    const totalAmount = Number(existing.amount);
    let refundAmount = 0;
    let nextPaymentStatus = 'Refunded';

    // Pending payments get no cash refund; paid bookings use the requested amount or default to full.
    if (existing.payment_status === 'Pending') {
      refundAmount = 0;
      nextPaymentStatus = 'Refunded';
    } else if (req.body?.refund_amount !== undefined && req.body.refund_amount !== null) {
      refundAmount = requireNumber(req.body.refund_amount, 'Refund amount', {
        min: 0,
        max: totalAmount,
      });
      nextPaymentStatus = refundAmount < totalAmount ? 'Partially Refunded' : 'Refunded';
    } else {
      refundAmount = totalAmount;
      nextPaymentStatus = 'Refunded';
    }

    await conn.execute(
      `UPDATE bookings
       SET status = 'Cancelled',
           refund_amount = ?,
           payment_status = ?,
           cancelled_at = NOW()
       WHERE booking_id = ?`,
      [refundAmount, nextPaymentStatus, bookingId]
    );

    const booking = await fetchBookingById(conn, bookingId);
    const revenue = await getTripRevenueSummary(conn, existing.trip_id);
    return { booking, revenue };
  });

  res.json(result);
}

router.patch(
  '/:id/cancel',
  authorize(ROLES.ADMIN, ROLES.OPS_MANAGER, ROLES.BOOKING_EXEC),
  asyncHandler(handleCancelBooking)
);

router.post(
  '/:id/cancel',
  authorize(ROLES.ADMIN, ROLES.OPS_MANAGER, ROLES.BOOKING_EXEC),
  asyncHandler(handleCancelBooking)
);

export default router;
