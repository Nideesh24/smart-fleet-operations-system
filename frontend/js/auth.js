/* ============================================================================
   STFOMS Auth & RBAC Session Utilities
   Purpose: Store the session, map roles to pages, and guard protected frontend routes.
   ============================================================================ */

import { authApi } from './api.js';

const TOKEN_KEY = 'stfoms_token';
const USER_KEY = 'stfoms_user';

export const ROLES = Object.freeze({
  ADMIN: 'Administrator',
  OPS_MANAGER: 'Operations Manager',
  BOOKING_EXEC: 'Booking Executive',
  MAINTENANCE_STAFF: 'Maintenance Staff',
  VIEWER: 'Viewer',
});

// This matrix controls which workspace pages each role may open in the frontend.
export const ROLE_PAGE_PERMISSIONS = Object.freeze({
  [ROLES.ADMIN]: Object.freeze([
    'dashboard.html',
    'vehicles.html',
    'drivers.html',
    'routes.html',
    'trips.html',
    'bookings.html',
    'maintenance.html',
    'reports.html',
  ]),
  [ROLES.OPS_MANAGER]: Object.freeze([
    'dashboard.html',
    'vehicles.html',
    'drivers.html',
    'routes.html',
    'trips.html',
    'reports.html',
  ]),
  [ROLES.BOOKING_EXEC]: Object.freeze(['dashboard.html', 'trips.html', 'bookings.html']),
  [ROLES.MAINTENANCE_STAFF]: Object.freeze(['dashboard.html', 'vehicles.html', 'maintenance.html']),
  [ROLES.VIEWER]: Object.freeze(['dashboard.html', 'reports.html']),
});

/**
 * Resolve page URL cleanly regardless of whether caller is in `/` or `/pages/`.
 * @param {string} pageFile
 * @returns {string}
 */
export function resolvePageUrl(pageFile) {
  const inPagesDir = window.location.pathname.includes('/pages/');
  return inPagesDir ? `./${pageFile}` : `./pages/${pageFile}`;
}

export function getToken() {
  return localStorage.getItem(TOKEN_KEY);
}

export function getCurrentUser() {
  const raw = localStorage.getItem(USER_KEY);
  if (!raw) return null;
  try {
    const user = JSON.parse(raw);
    if (!user || typeof user !== 'object') return null;
    return {
      ...user,
      name: user.name || user.full_name || user.username || user.email || 'Authenticated User',
      role: user.role || 'Viewer',
    };
  } catch {
    return null;
  }
}

export function setSession({ token, user }) {
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(USER_KEY, JSON.stringify(user));
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('stfoms:auth-ready', { detail: { user } }));
  }
}

export function clearSession() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
}

export function isAuthenticated() {
  return Boolean(getToken() && getCurrentUser());
}

/**
 * Verify whether current user's role is included in allowedRoles.
 * @param {...string} allowedRoles
 * @returns {boolean}
 */
export function hasRole(...allowedRoles) {
  const user = getCurrentUser();
  return Boolean(user && allowedRoles.includes(user.role));
}

/**
 * Check whether a user may open a workspace page.
 * @param {string} pageFile
 * @param {object|null} [user=getCurrentUser()]
 * @returns {boolean}
 */
export function canAccessPage(pageFile, user = getCurrentUser()) {
  return Boolean(user && ROLE_PAGE_PERMISSIONS[user.role]?.includes(pageFile));
}

function redirectForRestrictedPage(pageFile, user) {
  if (!user || canAccessPage(pageFile, user)) return false;

  // Send users without dashboard access to sign-in; otherwise land on their dashboard.
  if (!canAccessPage('dashboard.html', user)) {
    clearSession();
    window.location.replace(resolvePageUrl('login.html'));
    return true;
  }

  sessionStorage.setItem('stfoms_access_restricted', 'true');
  window.location.replace(resolvePageUrl('dashboard.html'));
  return true;
}

/**
 * Match backend write-authorization rules for each module.
 * @param {'users'|'vehicles'|'drivers'|'routes'|'trips'|'bookings'|'maintenance'} moduleName
 * @returns {boolean}
 */
export function canWrite(moduleName) {
  const matrix = {
    users: [ROLES.ADMIN],
    vehicles: [ROLES.ADMIN, ROLES.OPS_MANAGER],
    drivers: [ROLES.ADMIN, ROLES.OPS_MANAGER],
    routes: [ROLES.ADMIN, ROLES.OPS_MANAGER],
    trips: [ROLES.ADMIN, ROLES.OPS_MANAGER],
    bookings: [ROLES.ADMIN, ROLES.OPS_MANAGER, ROLES.BOOKING_EXEC],
    maintenance: [ROLES.ADMIN, ROLES.OPS_MANAGER, ROLES.MAINTENANCE_STAFF],
  };
  const allowed = matrix[moduleName] || [];
  return hasRole(...allowed);
}

/**
 * Guard protected pages: verify local token and validate against GET /api/auth/me.
 * @returns {Promise<object|null>}
 */
export async function requireAuth() {
  if (!getToken()) {
    window.location.replace(resolvePageUrl('login.html'));
    return null;
  }

  const pageFile = window.location.pathname.split('/').pop().toLowerCase();
  const currentUser = getCurrentUser();
  if (redirectForRestrictedPage(pageFile, currentUser)) return null;

  // The backend revalidates the token and role; cached browser data is not trusted alone.
  try {
    const res = await authApi.me();
    if (res && res.user) {
      localStorage.setItem(USER_KEY, JSON.stringify(res.user));
      if (redirectForRestrictedPage(pageFile, res.user)) return null;
      window.dispatchEvent(new CustomEvent('stfoms:auth-ready', { detail: { user: res.user } }));
      return res.user;
    }
  } catch (err) {
    // Only clear & redirect on auth errors (401/403); if network is momentarily down,
    // allow page shell to render and display its inline API error state.
    if (err && (err.status === 401 || err.status === 403)) {
      clearSession();
      window.location.replace(resolvePageUrl('login.html'));
      return null;
    }
  }

  const user = getCurrentUser();
  if (redirectForRestrictedPage(pageFile, user)) return null;
  return user;
}

/**
 * Redirect away from login page if user already holds a valid session.
 */
export async function redirectIfAuthenticated() {
  if (!getToken()) return false;
  try {
    const res = await authApi.me();
    if (res && res.user) {
      localStorage.setItem(USER_KEY, JSON.stringify(res.user));
      window.location.replace(resolvePageUrl('dashboard.html'));
      return true;
    }
  } catch {
    clearSession();
  }
  return false;
}

export function logout() {
  clearSession();
  window.location.replace(resolvePageUrl('login.html'));
}

if (typeof document !== 'undefined') {
  document.addEventListener('click', (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const logoutControl = target.closest('#logout-btn, [data-logout]');
    if (!logoutControl) return;
    event.preventDefault();
    logout();
  });
}
