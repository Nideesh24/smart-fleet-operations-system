/* ============================================================================
   STFOMS API Client — Fetch Wrapper for /api/* Endpoints
   Purpose: Attach session tokens to API calls and expose typed-by-convention endpoint helpers.
   ============================================================================ */

const TOKEN_STORAGE_KEY = 'stfoms_token';

/**
 * Resolve the backend API base URL cleanly across local dev servers and Vercel production.
 * @returns {string}
 */
export function getApiBaseUrl() {
  if (typeof window !== 'undefined') {
    if (window.STFOMS_API_BASE) {
      return window.STFOMS_API_BASE.replace(/\/+$/, '');
    }
    const stored = localStorage.getItem('stfoms_api_base');
    if (stored) {
      return stored.replace(/\/+$/, '');
    }
    const { protocol, hostname, port } = window.location;
    const isLocalHost = hostname === 'localhost' || hostname === '127.0.0.1';
    if (protocol.startsWith('http') && (!isLocalHost || port === '4000')) {
      return '/api';
    }
    const targetHost = hostname === '127.0.0.1' ? '127.0.0.1' : 'localhost';
    return `http://${targetHost}:4000/api`;
  }
  return 'http://localhost:4000/api';
}

/**
 * Structured API error preserving HTTP status and backend message.
 */
export class ApiError extends Error {
  /**
   * @param {number} status
   * @param {string} message
   * @param {unknown} [details]
   */
  constructor(status, message, details = undefined) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.details = details;
  }
}

/**
 * Execute a JSON request against the STFOMS Express API.
 * Automatically attaches Bearer JWT and translates errors cleanly.
 *
 * @param {string} path
 * @param {{ method?: string, body?: unknown, skipAuthRedirect?: boolean, signal?: AbortSignal }} [options]
 * @returns {Promise<any>}
 */
export async function apiRequest(path, options = {}) {
  const { method = 'GET', body, skipAuthRedirect = false, signal } = options;
  const headers = { Accept: 'application/json' };

  const token = localStorage.getItem(TOKEN_STORAGE_KEY);
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const fetchOptions = {
    method,
    headers,
    signal,
  };

  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    fetchOptions.body = JSON.stringify(body);
  }

  let response;
  try {
    response = await fetch(`${getApiBaseUrl()}${path}`, fetchOptions);
  } catch (networkErr) {
    if (networkErr && networkErr.name === 'AbortError') {
      throw networkErr;
    }
    throw new ApiError(
      0,
      'Unable to reach the STFOMS API server. Verify the backend is running on port 4000.'
    );
  }

  let data = null;
  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    data = await response.json().catch(() => null);
  }

  if (!response.ok) {
    if (response.status === 401 && !skipAuthRedirect) {
      localStorage.removeItem(TOKEN_STORAGE_KEY);
      localStorage.removeItem('stfoms_user');
      const loginPath = window.location.pathname.includes('/pages/')
        ? './login.html'
        : './pages/login.html';
      if (!window.location.pathname.endsWith('login.html')) {
        window.location.replace(loginPath);
      }
    }
    const message =
      (data && data.error) || `Request failed with status ${response.status}.`;
    throw new ApiError(response.status, message, data?.details);
  }

  return data;
}

export const authApi = {
  login: (email, password) =>
    apiRequest('/auth/login', {
      method: 'POST',
      body: { email, password },
      skipAuthRedirect: true,
    }),
  me: () => apiRequest('/auth/me'),
};

export const reportsApi = {
  summary: (signal) => apiRequest('/reports/summary', { signal }),
  routeTrips: (signal) => apiRequest('/reports/route-trips', { signal }),
  tripOccupancy: (signal) => apiRequest('/reports/trip-occupancy', { signal }),
  revenue: (signal) => apiRequest('/reports/revenue', { signal }),
  maintenanceCost: (signal) => apiRequest('/reports/maintenance-cost', { signal }),
  driverWorkload: (signal) => apiRequest('/reports/driver-workload', { signal }),
  documentExpiries: (days = 30, signal) =>
    apiRequest(`/reports/document-expiries?days=${encodeURIComponent(days)}`, { signal }),
};

export const vehiclesApi = {
  list: (params = '', signal) => apiRequest(`/vehicles${params}`, { signal }),
  get: (id, signal) => apiRequest(`/vehicles/${encodeURIComponent(id)}`, { signal }),
  create: (body) => apiRequest('/vehicles', { method: 'POST', body }),
  update: (id, body) => apiRequest(`/vehicles/${encodeURIComponent(id)}`, { method: 'PUT', body }),
  remove: (id) => apiRequest(`/vehicles/${encodeURIComponent(id)}`, { method: 'DELETE' }),
};

export const driversApi = {
  list: (params = '', signal) => apiRequest(`/drivers${params}`, { signal }),
  get: (id, signal) => apiRequest(`/drivers/${encodeURIComponent(id)}`, { signal }),
  create: (body) => apiRequest('/drivers', { method: 'POST', body }),
  update: (id, body) => apiRequest(`/drivers/${encodeURIComponent(id)}`, { method: 'PUT', body }),
  remove: (id) => apiRequest(`/drivers/${encodeURIComponent(id)}`, { method: 'DELETE' }),
};

export const routesApi = {
  list: (params = '', signal) => apiRequest(`/routes${params}`, { signal }),
  get: (id, signal) => apiRequest(`/routes/${encodeURIComponent(id)}`, { signal }),
  create: (body) => apiRequest('/routes', { method: 'POST', body }),
  update: (id, body) => apiRequest(`/routes/${encodeURIComponent(id)}`, { method: 'PUT', body }),
  remove: (id) => apiRequest(`/routes/${encodeURIComponent(id)}`, { method: 'DELETE' }),
};

export const tripsApi = {
  list: (params = '', signal) => apiRequest(`/trips${params}`, { signal }),
  get: (id, signal) => apiRequest(`/trips/${encodeURIComponent(id)}`, { signal }),
  create: (body) => apiRequest('/trips', { method: 'POST', body }),
  update: (id, body) => apiRequest(`/trips/${encodeURIComponent(id)}`, { method: 'PUT', body }),
  remove: (id) => apiRequest(`/trips/${encodeURIComponent(id)}`, { method: 'DELETE' }),
};

export const bookingsApi = {
  list: (params = '', signal) => apiRequest(`/bookings${params}`, { signal }),
  get: (id, signal) => apiRequest(`/bookings/${encodeURIComponent(id)}`, { signal }),
  passengers: (params = '', signal) => apiRequest(`/bookings/passengers${params}`, { signal }),
  tripSeats: (tripId, signal) =>
    apiRequest(`/bookings/trip/${encodeURIComponent(tripId)}/seats`, { signal }),
  create: (body) => apiRequest('/bookings', { method: 'POST', body }),
  cancel: (id, body = {}) =>
    apiRequest(`/bookings/${encodeURIComponent(id)}/cancel`, { method: 'PATCH', body }),
};

export const maintenanceApi = {
  list: (params = '', signal) => apiRequest(`/maintenance${params}`, { signal }),
  get: (id, signal) => apiRequest(`/maintenance/${encodeURIComponent(id)}`, { signal }),
  create: (body) => apiRequest('/maintenance', { method: 'POST', body }),
  update: (id, body) => apiRequest(`/maintenance/${encodeURIComponent(id)}`, { method: 'PUT', body }),
  remove: (id) => apiRequest(`/maintenance/${encodeURIComponent(id)}`, { method: 'DELETE' }),
};