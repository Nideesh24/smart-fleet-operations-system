// Purpose: Manage route corridors and their ordered intermediate stops.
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

const ROUTE_STATUSES = ['Active', 'Inactive'];

function validateRoutePayload(body) {
  const route_code = requireString(body?.route_code, 'Route code', 20).toUpperCase();
  const origin = requireString(body?.origin, 'Origin', 100);
  const destination = requireString(body?.destination, 'Destination', 100);

  if (origin.toLowerCase() === destination.toLowerCase()) {
    throw new HttpError(400, 'Origin and destination must be different.');
  }

  const distance_km = requireNumber(body?.distance_km, 'Distance (km)', { min: 0.1, max: 50000 });
  const estimated_duration_mins = requireNumber(
    body?.estimated_duration_mins,
    'Estimated duration (mins)',
    { min: 1, max: 10000, integer: true }
  );
  const status = body?.status
    ? requireEnum(body.status, ROUTE_STATUSES, 'Route status')
    : 'Active';

  const rawStops = Array.isArray(body?.stops) ? body.stops : [];
  const seenNames = new Set();
  const seenOrders = new Set();

  const stops = rawStops.map((stop, index) => {
    const stop_name = requireString(stop?.stop_name, `Stop #${index + 1} name`, 100);
    const stop_order =
      stop?.stop_order !== undefined
        ? requireNumber(stop.stop_order, `Stop #${index + 1} order`, {
            min: 1,
            max: 500,
            integer: true,
          })
        : index + 1;
    const offset_minutes =
      stop?.offset_minutes !== undefined
        ? requireNumber(stop.offset_minutes, `Stop #${index + 1} offset minutes`, {
            min: 0,
            max: 10000,
            integer: true,
          })
        : 0;

    const nameKey = stop_name.toLowerCase();
    if (seenNames.has(nameKey)) {
      throw new HttpError(400, `Duplicate stop name "${stop_name}" on the same route.`);
    }
    if (seenOrders.has(stop_order)) {
      throw new HttpError(400, `Duplicate stop order ${stop_order} on the same route.`);
    }
    seenNames.add(nameKey);
    seenOrders.add(stop_order);

    return { stop_name, stop_order, offset_minutes };
  });

  stops.sort((a, b) => a.stop_order - b.stop_order);

  return { route_code, origin, destination, distance_km, estimated_duration_mins, status, stops };
}

/**
 * Fetch a route with its ordered stops using a given connection or pool.
 */
async function fetchRouteWithStops(executor, routeId) {
  const [routes] = await executor.execute(
    `SELECT route_id, route_code, origin, destination, distance_km,
            estimated_duration_mins, status, created_at
     FROM routes
     WHERE route_id = ?
     LIMIT 1`,
    [routeId]
  );

  if (!routes[0]) return null;

  const [stops] = await executor.execute(
    `SELECT stop_id, route_id, stop_name, stop_order, offset_minutes
     FROM stops
     WHERE route_id = ?
     ORDER BY stop_order ASC`,
    [routeId]
  );

  return { ...routes[0], stops };
}

async function replaceStops(conn, routeId, stops) {
  await conn.execute(`DELETE FROM stops WHERE route_id = ?`, [routeId]);
  for (const stop of stops) {
    await conn.execute(
      `INSERT INTO stops (route_id, stop_name, stop_order, offset_minutes)
       VALUES (?, ?, ?, ?)`,
      [routeId, stop.stop_name, stop.stop_order, stop.offset_minutes]
    );
  }
}

router.use(authenticate);

/**
 * GET /api/routes
 * Return all routes with nested `stops` ordered by `stop_order`.
 */
router.get(
  '/',
  asyncHandler(async (req, res) => {
    const conditions = [];
    const params = [];

    if (req.query.status) {
      const status = requireEnum(String(req.query.status), ROUTE_STATUSES, 'Status');
      conditions.push('status = ?');
      params.push(status);
    }

    if (req.query.search) {
      const term = `%${String(req.query.search).trim()}%`;
      conditions.push('(route_code LIKE ? OR origin LIKE ? OR destination LIKE ?)');
      params.push(term, term, term);
    }

    const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const [routeRows] = await pool.execute(
      `SELECT route_id, route_code, origin, destination, distance_km,
              estimated_duration_mins, status, created_at
       FROM routes
       ${whereClause}
       ORDER BY route_code ASC`,
      params
    );

    const [stopRows] = await pool.execute(
      `SELECT stop_id, route_id, stop_name, stop_order, offset_minutes
       FROM stops
       ORDER BY route_id ASC, stop_order ASC`
    );

    const stopsByRoute = new Map();
    for (const stop of stopRows) {
      if (!stopsByRoute.has(stop.route_id)) {
        stopsByRoute.set(stop.route_id, []);
      }
      stopsByRoute.get(stop.route_id).push(stop);
    }

    const routes = routeRows.map((route) => ({
      ...route,
      stops: stopsByRoute.get(route.route_id) || [],
    }));

    res.json({ routes });
  })
);

/**
 * GET /api/routes/:id
 * Return a route and its stops in route order.
 */
router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const routeId = parsePositiveInt(req.params.id, 'Route ID');
    const route = await fetchRouteWithStops(pool, routeId);
    if (!route) {
      throw new HttpError(404, 'Route not found.');
    }
    res.json({ route });
  })
);

/**
 * POST /api/routes
 * Create a route and all supplied stops together so partial writes are rolled back.
 */
router.post(
  '/',
  authorize(ROLES.ADMIN, ROLES.OPS_MANAGER),
  asyncHandler(async (req, res) => {
    const data = validateRoutePayload(req.body);

    const created = await withTransaction(async (conn) => {
      const [result] = await conn.execute(
        `INSERT INTO routes
           (route_code, origin, destination, distance_km, estimated_duration_mins, status)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [
          data.route_code,
          data.origin,
          data.destination,
          data.distance_km,
          data.estimated_duration_mins,
          data.status,
        ]
      );

      await replaceStops(conn, result.insertId, data.stops);
      return fetchRouteWithStops(conn, result.insertId);
    });

    res.status(201).json({ route: created });
  })
);

/**
 * PUT /api/routes/:id
 * Update a route and replace its stops only when a stops array is supplied.
 */
router.put(
  '/:id',
  authorize(ROLES.ADMIN, ROLES.OPS_MANAGER),
  asyncHandler(async (req, res) => {
    const routeId = parsePositiveInt(req.params.id, 'Route ID');
    const data = validateRoutePayload(req.body);

    const updated = await withTransaction(async (conn) => {
      const [result] = await conn.execute(
        `UPDATE routes
         SET route_code = ?, origin = ?, destination = ?, distance_km = ?,
             estimated_duration_mins = ?, status = ?
         WHERE route_id = ?`,
        [
          data.route_code,
          data.origin,
          data.destination,
          data.distance_km,
          data.estimated_duration_mins,
          data.status,
          routeId,
        ]
      );

      if (result.affectedRows === 0) {
        throw new HttpError(404, 'Route not found.');
      }

      if (Array.isArray(req.body?.stops)) {
        await replaceStops(conn, routeId, data.stops);
      }

      return fetchRouteWithStops(conn, routeId);
    });

    res.json({ route: updated });
  })
);

/**
 * DELETE /api/routes/:id
 * Delete a route unless database relationships prevent removing it.
 */
router.delete(
  '/:id',
  authorize(ROLES.ADMIN, ROLES.OPS_MANAGER),
  asyncHandler(async (req, res) => {
    const routeId = parsePositiveInt(req.params.id, 'Route ID');
    const [result] = await pool.execute(
      `DELETE FROM routes WHERE route_id = ?`,
      [routeId]
    );

    if (result.affectedRows === 0) {
      throw new HttpError(404, 'Route not found.');
    }
    res.json({ message: 'Route deleted successfully.' });
  })
);

export default router;
