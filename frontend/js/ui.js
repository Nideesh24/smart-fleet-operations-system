/* ============================================================================
   STFOMS UI Utilities — Escaping, Formatting, App Shell, Toasts, Drawers
   Purpose: Provide shared rendering helpers and assemble role-aware page navigation.
   ============================================================================ */

import { canAccessPage, canWrite, getCurrentUser, logout, resolvePageUrl } from './auth.js';
import {
  bookingsApi,
  driversApi,
  reportsApi,
  routesApi,
  tripsApi,
  vehiclesApi,
} from './api.js';

export const APP_NAV_ITEMS = [
  { id: 'dashboard', label: 'Dashboard', href: './dashboard.html' },
  { id: 'vehicles', label: 'Vehicles', href: './vehicles.html' },
  { id: 'drivers', label: 'Drivers', href: './drivers.html' },
  { id: 'routes', label: 'Routes & Stops', href: './routes.html' },
  { id: 'trips', label: 'Trips', href: './trips.html' },
  { id: 'bookings', label: 'Bookings', href: './bookings.html' },
  { id: 'maintenance', label: 'Maintenance', href: './maintenance.html' },
  { id: 'reports', label: 'Reports', href: './reports.html' },
];

const NAV_ICON_SVG = {
  dashboard: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg>',
  vehicles: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 17h14l-1.5-7.2A2 2 0 0 0 15.55 8H8.45a2 2 0 0 0-1.95 1.8L5 17Z"/><path d="M7 17v2M17 17v2M5 13h14"/><circle cx="8" cy="16" r="1"/><circle cx="16" cy="16" r="1"/></svg>',
  drivers: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></svg>',
  routes: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="6" cy="18" r="2"/><circle cx="18" cy="6" r="2"/><path d="M8 18h3a3 3 0 0 0 3-3v-6a3 3 0 0 1 3-3"/></svg>',
  trips: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3h12v18H6z"/><path d="M9 7h6M9 11h6M9 15h6"/></svg>',
  bookings: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/></svg>',
  maintenance: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14.7 6.3a4 4 0 0 0-5-5l2.1 2.1-2.8 2.8-2.1-2.1a4 4 0 0 0 5 5l-7.1 7.1a2 2 0 1 0 2.8 2.8l7.1-7.1a4 4 0 0 0 5-5l-2.1 2.1-2.8-2.8Z"/></svg>',
  reports: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>',
};

/**
 * Escape HTML special characters on all rendered database strings to prevent XSS.
 * @param {unknown} value
 * @returns {string}
 */
export function escapeHtml(value) {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatNumber(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return '0';
  return new Intl.NumberFormat('en-IN').format(num);
}

export function formatCurrency(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return '₹0.00';
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(num);
}

export function formatDate(dateStr) {
  if (!dateStr) return '—';
  const clean = String(dateStr).slice(0, 10);
  const [y, m, d] = clean.split('-').map(Number);
  if (!y || !m || !d) return escapeHtml(dateStr);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(dt);
}

export function formatDateTime(dtStr) {
  if (!dtStr) return '—';
  const normalized = String(dtStr).replace(' ', 'T');
  const dt = new Date(normalized);
  if (Number.isNaN(dt.getTime())) return escapeHtml(dtStr);
  return new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(dt);
}

/**
 * Map operational status labels to semantic badge classes.
 */
export function getBadgeClass(status) {
  if (
    [
      'Valid',
      'Active',
      'Available',
      'Completed',
      'Confirmed',
      'Paid',
      'Low',
    ].includes(status)
  ) {
    return 'badge-success';
  }
  if (
    [
      'Expiring Soon',
      'Expiring Within 30 Days',
      'Scheduled',
      'Pending',
      'Medium',
      'Off Duty',
      'Delayed',
      'Partially Refunded',
    ].includes(status)
  ) {
    return 'badge-warning';
  }
  if (
    [
      'Expired',
      'Under Maintenance',
      'Maintenance',
      'Suspended',
      'Critical',
      'High',
      'Cancelled',
    ].includes(status)
  ) {
    return 'badge-danger';
  }
  if (['In Progress', 'On Trip', 'Refunded'].includes(status)) {
    return 'badge-info';
  }
  return '';
}

/**
 * Render role badge inside topbar for a specific module.
 */
export function applyRoleBadge(badgeEl, moduleName) {
  const user = getCurrentUser();
  if (!badgeEl || !user) return;
  const writable = moduleName ? canWrite(moduleName) : false;
  badgeEl.textContent = writable ? `${user.role} · Read/Write` : `${user.role} · Read-Only`;
  badgeEl.className = `badge ${writable ? 'badge-info' : ''}`;
  badgeEl.setAttribute('title', 'Active role');
}

/**
 * Trigger an RFC-4180 CSV download from an array of objects.
 */
export function exportCsv(filename, columns, rows) {
  const escapeCell = (val) => {
    const str = val === null || val === undefined ? '' : String(val);
    if (/[",\n\r]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const headerLine = columns.map((c) => escapeCell(c.label)).join(',');
  const bodyLines = rows.map((row) =>
    columns.map((c) => escapeCell(typeof c.value === 'function' ? c.value(row) : row[c.key])).join(',')
  );
  const csv = [headerLine, ...bodyLines].join('\r\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

/**
 * Ensure the toast container exists in the DOM.
 */
function ensureToastRegion() {
  let region = document.getElementById('toast-region');
  if (!region) {
    region = document.createElement('div');
    region.id = 'toast-region';
    region.className = 'toast-region';
    region.setAttribute('aria-live', 'polite');
    document.body.appendChild(region);
  }
  return region;
}

/**
 * Display a dismissible toast notification.
 * @param {{ type?: 'info'|'success'|'warning'|'danger', title: string, message?: string, duration?: number }} opts
 */
export function showToast({ type = 'info', title, message = '', duration = 4200 }) {
  const region = ensureToastRegion();
  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;
  toast.setAttribute('role', 'status');

  toast.innerHTML = `
    <div>
      <div class="toast-title">${escapeHtml(title)}</div>
      ${message ? `<div class="toast-msg">${escapeHtml(message)}</div>` : ''}
    </div>
    <button type="button" class="toast-close" aria-label="Dismiss notification">&times;</button>
  `;

  const removeToast = () => {
    if (toast.parentNode) toast.parentNode.removeChild(toast);
  };

  toast.querySelector('.toast-close')?.addEventListener('click', removeToast);
  region.appendChild(toast);

  if (duration > 0) {
    window.setTimeout(removeToast, duration);
  }
}

/**
 * Render an inline alert banner inside a target container.
 * @param {HTMLElement|null} container
 * @param {{ type?: 'danger'|'warning'|'success'|'info', message: string }} opts
 */
export function renderAlert(container, { type = 'danger', message }) {
  if (!container) return;
  container.innerHTML = `
    <div class="alert alert-${type}" role="alert">
      <span>${escapeHtml(message)}</span>
      <button type="button" class="toast-close" aria-label="Close alert">&times;</button>
    </div>
  `;
  container.querySelector('.toast-close')?.addEventListener('click', () => {
    container.innerHTML = '';
  });
}

export function clearAlert(container) {
  if (container) container.innerHTML = '';
}

/**
 * Render loading skeleton rows inside a table body.
 * @param {HTMLElement} tbody
 * @param {number} cols
 * @param {number} [rows=4]
 */
export function renderTableSkeleton(tbody, cols, rows = 4) {
  const cells = Array.from({ length: cols })
    .map(() => '<td><span class="skeleton skeleton-line"></span></td>')
    .join('');
  tbody.innerHTML = Array.from({ length: rows })
    .map(() => `<tr>${cells}</tr>`)
    .join('');
}

export function renderEmptyState(container, { title, description }) {
  container.innerHTML = `
    <div class="state-box">
      <div class="state-title">${escapeHtml(title)}</div>
      <div class="state-desc">${escapeHtml(description)}</div>
    </div>
  `;
}

export function renderErrorState(container, { title = 'Unable to load data', message, onRetry }) {
  container.innerHTML = `
    <div class="state-box">
      <div class="state-title">${escapeHtml(title)}</div>
      <div class="state-desc">${escapeHtml(message)}</div>
      ${onRetry ? '<button type="button" class="btn btn-sm" data-retry>Retry</button>' : ''}
    </div>
  `;
  if (onRetry) {
    container.querySelector('[data-retry]')?.addEventListener('click', onRetry);
  }
}

/**
 * Move the sliding active-indicator pill to align with the active nav item.
 */
export function positionNavPill(navEl) {
  if (!navEl) return;
  const pill = navEl.querySelector('.nav-active-pill');
  const active = navEl.querySelector('.nav-item.is-active');
  if (!pill || !active) {
    if (pill) pill.style.opacity = '0';
    return;
  }
  pill.style.transform = `translateY(${active.offsetTop}px)`;
  pill.style.height = `${active.offsetHeight}px`;
  pill.style.opacity = '1';
}

export function applyGlobalTheme(theme) {
  const nextTheme = theme === 'dark' ? 'dark' : 'light';
  document.documentElement.dataset.theme = nextTheme;
  localStorage.setItem('stfoms_theme', nextTheme);

  if (window.Chart) {
    const styles = getComputedStyle(document.documentElement);
    const text = styles.getPropertyValue('--text-muted').trim();
    const grid = styles.getPropertyValue('--border-hairline').trim();
    window.Chart.defaults.color = text;
    window.Chart.defaults.borderColor = grid;
  }

  document.querySelectorAll('[data-theme-toggle]').forEach((button) => {
    const icon = nextTheme === 'dark'
      ? '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.42 1.42M17.65 17.65l1.42 1.42M2 12h2M20 12h2M4.93 19.07l1.42-1.42M17.65 6.35l1.42-1.42"/></svg>'
      : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79Z"/></svg>';
    button.innerHTML = `${icon}<span>${nextTheme === 'dark' ? 'Light' : 'Dark'}</span>`;
    button.setAttribute('aria-label', `Switch to ${nextTheme === 'dark' ? 'light' : 'dark'} mode`);
  });
  window.dispatchEvent(new CustomEvent('stfoms:theme-change', { detail: { theme: nextTheme } }));
}

export function syncAppShellIdentity(user = getCurrentUser()) {
  if (!user) return;

  const nameEl = document.getElementById('sidebar-user-name');
  const roleEl = document.getElementById('sidebar-user-role');
  if (nameEl) nameEl.textContent = user.name || user.full_name || user.email || 'Authenticated User';
  if (roleEl) roleEl.textContent = user.role || 'Viewer';

  const sidebarFooter = document.querySelector('.sidebar-footer');
  if (sidebarFooter) {
    let avatar = sidebarFooter.querySelector('.profile-avatar');
    if (!avatar) {
      avatar = document.createElement('span');
      avatar.className = 'profile-avatar';
      avatar.setAttribute('aria-hidden', 'true');
      sidebarFooter.insertBefore(avatar, sidebarFooter.querySelector('.user-summary'));
    }
    avatar.textContent = (user.name || user.full_name || user.email || 'User')
      .split(/\s+/)
      .map((part) => part[0])
      .join('')
      .slice(0, 2)
      .toUpperCase();
  }

  const roleBadge = document.getElementById('role-access-badge');
  if (roleBadge) {
    roleBadge.textContent = user.role || 'Viewer';
    roleBadge.className = 'badge badge-info';
    roleBadge.setAttribute('title', 'Active role');
  }

  const navEl = document.getElementById('sidebar-nav');
  if (navEl) {
    const activeId = document.body?.dataset?.activeNav
      || APP_NAV_ITEMS.find((item) => window.location.pathname.endsWith(`/${item.href.replace('./', '')}`))?.id;
    const permittedItems = APP_NAV_ITEMS.filter((item) =>
      canAccessPage(item.href.split('/').pop(), user)
    );
    navEl.innerHTML = `<div class="nav-active-pill" aria-hidden="true"></div>${permittedItems.map((item) => `
      <a href="${escapeHtml(item.href)}"
         class="nav-item ${item.id === activeId ? 'is-active' : ''}"
         data-nav-id="${escapeHtml(item.id)}">
        <span class="nav-item-label">${NAV_ICON_SVG[item.id] || NAV_ICON_SVG.dashboard}<span>${escapeHtml(item.label)}</span></span>
      </a>
    `).join('')}`;
    requestAnimationFrame(() => positionNavPill(navEl));
  }
}

function ensureGlobalUiAuthReady(event) {
  const user = event?.detail?.user || getCurrentUser();
  if (user) syncAppShellIdentity(user);
}

function ensureGlobalUi() {
  const savedTheme = localStorage.getItem('stfoms_theme');
  applyGlobalTheme(savedTheme === 'dark' ? 'dark' : 'light');
  syncAppShellIdentity(getCurrentUser());
  window.removeEventListener('stfoms:auth-ready', ensureGlobalUiAuthReady);
  window.addEventListener('stfoms:auth-ready', ensureGlobalUiAuthReady);

  const topbarActions = document.querySelector('.topbar-actions');
  const currentUser = getCurrentUser();
  const roleBadge = document.getElementById('role-access-badge');
  if (roleBadge && currentUser) {
    roleBadge.textContent = currentUser.role;
    roleBadge.className = 'badge badge-info';
    roleBadge.setAttribute('title', 'Active role');
  }
  if (topbarActions && !document.querySelector('[data-theme-toggle]')) {
    const themeButton = document.createElement('button');
    themeButton.type = 'button';
    themeButton.className = 'btn btn-sm theme-toggle';
    themeButton.dataset.themeToggle = 'true';
    topbarActions.prepend(themeButton);
    themeButton.addEventListener('click', () => {
      applyGlobalTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
    });
    applyGlobalTheme(document.documentElement.dataset.theme || 'light');
  }

  if (topbarActions && !document.querySelector('[data-command-trigger]')) {
    const searchButton = document.createElement('button');
    searchButton.type = 'button';
    searchButton.className = 'btn btn-sm';
    searchButton.dataset.commandTrigger = 'true';
    searchButton.innerHTML = 'Search <span class="tabular-nums">Ctrl+K</span>';
    searchButton.addEventListener('click', () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true }));
    });
    topbarActions.prepend(searchButton);
  }

  if (topbarActions && !document.querySelector('[data-alert-trigger]')) {
    const alertButton = document.createElement('button');
    alertButton.type = 'button';
    alertButton.className = 'btn btn-sm';
    alertButton.dataset.alertTrigger = 'true';
    alertButton.textContent = 'Alerts';
    alertButton.addEventListener('click', async () => {
      try {
        const [expiryRes, summaryRes] = await Promise.all([
          reportsApi.documentExpiries(30),
          reportsApi.summary(),
        ]);
        const expiryCount = expiryRes.data?.length || 0;
        const maintenanceCount = Number(summaryRes.summary?.open_maintenance_jobs || 0);
        showToast({
          type: 'warning',
          title: 'Operational alerts',
          message: `${expiryCount} document alerts · ${maintenanceCount} open maintenance jobs`,
        });
      } catch (err) {
        showToast({ type: 'danger', title: 'Unable to load alerts', message: err?.message || '' });
      }
    });
    topbarActions.prepend(alertButton);
  }

  if (topbarActions && !document.querySelector('[data-quick-actions]')) {
    const actions = [];
    if (canWrite('trips')) actions.push(['Schedule Trip', './trips.html']);
    if (canWrite('bookings')) actions.push(['New Booking', './bookings.html']);
    if (canWrite('drivers')) actions.push(['Add Driver', './drivers.html']);
    if (canWrite('vehicles')) actions.push(['Add Vehicle', './vehicles.html']);
    if (canWrite('maintenance')) actions.push(['Log Maintenance', './maintenance.html']);
    if (actions.length) {
      const quick = document.createElement('div');
      quick.className = 'quick-actions';
      quick.dataset.quickActions = 'true';
      quick.innerHTML = `
        <button type="button" class="btn btn-primary btn-sm" data-quick-toggle aria-expanded="false">+ New</button>
        <div class="quick-actions-menu" data-quick-menu aria-hidden="true">
          ${actions.map(([label, href]) => `<a href="${escapeHtml(href)}">${escapeHtml(label)}</a>`).join('')}
        </div>
      `;
      topbarActions.prepend(quick);
      const toggle = quick.querySelector('[data-quick-toggle]');
      const menu = quick.querySelector('[data-quick-menu]');
      toggle.addEventListener('click', () => {
        const open = menu.classList.toggle('is-open');
        toggle.setAttribute('aria-expanded', String(open));
        menu.setAttribute('aria-hidden', String(!open));
      });
      document.addEventListener('click', (event) => {
        if (!quick.contains(event.target)) {
          menu.classList.remove('is-open');
          toggle.setAttribute('aria-expanded', 'false');
          menu.setAttribute('aria-hidden', 'true');
        }
      });
    }
  }

  if (!document.getElementById('command-palette')) {
    const palette = document.createElement('div');
    palette.id = 'command-palette';
    palette.className = 'command-palette-overlay';
    palette.setAttribute('aria-hidden', 'true');
    palette.innerHTML = `
      <div class="command-palette-panel" role="dialog" aria-modal="true" aria-label="Command palette">
        <div class="command-palette-search">
          <input id="command-palette-input" type="search" autocomplete="off" placeholder="Search pages and actions" aria-label="Search pages and actions">
          <kbd>Esc</kbd>
        </div>
        <div id="command-palette-results" class="command-palette-results" role="listbox"></div>
      </div>
    `;
    document.body.appendChild(palette);

    const input = palette.querySelector('#command-palette-input');
    const resultsEl = palette.querySelector('#command-palette-results');
    let activeIndex = 0;

    const commands = [
      ...APP_NAV_ITEMS.filter((item) => canAccessPage(item.href.split('/').pop()))
        .map((item) => ({ label: `Go to ${item.label}`, hint: 'Navigation', action: () => window.location.assign(item.href) })),
      { label: 'Toggle Dark Mode', hint: 'Appearance', action: () => applyGlobalTheme(
        document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'
      ) },
      { label: 'Sign Out', hint: 'Session', action: logout },
    ];

    function closePalette() {
      palette.classList.remove('is-open');
      palette.setAttribute('aria-hidden', 'true');
      input.value = '';
    }

    function openPalette() {
      palette.classList.add('is-open');
      palette.setAttribute('aria-hidden', 'false');
      activeIndex = 0;
      input.value = '';
      renderPalette();
      requestAnimationFrame(() => input.focus());
      Promise.allSettled([
        vehiclesApi.list(),
        driversApi.list(),
        routesApi.list(),
        tripsApi.list(),
        bookingsApi.list(),
      ]).then(([vehicles, drivers, routes, trips, bookings]) => {
        if (vehicles.status === 'fulfilled') {
          (vehicles.value.vehicles || []).slice(0, 12).forEach((item) =>
            commands.unshift({ label: item.registration_no || `Vehicle ${item.vehicle_id}`, hint: 'Vehicle', action: () => window.location.assign('./vehicles.html') })
          );
        }
        if (drivers.status === 'fulfilled') {
          (drivers.value.drivers || []).slice(0, 12).forEach((item) =>
            commands.unshift({ label: item.name || `Driver ${item.driver_id}`, hint: 'Driver', action: () => window.location.assign('./drivers.html') })
          );
        }
        if (routes.status === 'fulfilled') {
          (routes.value.routes || []).slice(0, 12).forEach((item) =>
            commands.unshift({ label: `${item.route_code} · ${item.origin} → ${item.destination}`, hint: 'Route', action: () => window.location.assign('./routes.html') })
          );
        }
        if (trips.status === 'fulfilled') {
          (trips.value.trips || []).slice(0, 12).forEach((item) =>
            commands.unshift({ label: `Trip #${item.trip_id}`, hint: 'Trip', action: () => window.location.assign('./trips.html') })
          );
        }
        if (bookings.status === 'fulfilled') {
          (bookings.value.bookings || []).slice(0, 12).forEach((item) =>
            commands.unshift({ label: `Booking #${item.booking_id} · ${item.passenger_name || ''}`, hint: 'Booking', action: () => window.location.assign('./bookings.html') })
          );
        }
        if (palette.classList.contains('is-open')) renderPalette();
      });
    }

    function renderPalette() {
      const query = input.value.trim().toLowerCase();
      const filtered = commands.filter((command) =>
        `${command.label} ${command.hint}`.toLowerCase().includes(query)
      );
      activeIndex = Math.min(activeIndex, Math.max(0, filtered.length - 1));
      resultsEl.innerHTML = filtered.length
        ? filtered.map((command, index) => `
          <button type="button" class="command-result ${index === activeIndex ? 'is-active' : ''}" role="option" data-command-index="${index}">
            <span>${escapeHtml(command.label)}</span>
            <small>${escapeHtml(command.hint)}</small>
          </button>
        `).join('')
        : '<div class="state-box"><div class="state-desc">No matching commands</div></div>';
      resultsEl.querySelectorAll('[data-command-index]').forEach((button) => {
        button.addEventListener('click', () => {
          const command = filtered[Number(button.dataset.commandIndex)];
          closePalette();
          command?.action();
        });
      });
    }

    input.addEventListener('input', () => { activeIndex = 0; renderPalette(); });
    input.addEventListener('keydown', (event) => {
      const visible = resultsEl.querySelectorAll('[data-command-index]');
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        activeIndex = Math.min(activeIndex + 1, visible.length - 1);
        renderPalette();
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        activeIndex = Math.max(activeIndex - 1, 0);
        renderPalette();
      } else if (event.key === 'Enter') {
        event.preventDefault();
        visible[activeIndex]?.click();
      } else if (event.key === 'Escape') {
        closePalette();
      }
    });
    palette.addEventListener('click', (event) => {
      if (event.target === palette) closePalette();
    });
    document.addEventListener('keydown', (event) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        palette.classList.contains('is-open') ? closePalette() : openPalette();
      }
      if (event.key === 'Escape' && palette.classList.contains('is-open')) closePalette();
    });
  }

  const genericDrawerId = 'stfoms-detail-drawer';
  if (!document.getElementById(genericDrawerId)) {
    const drawer = document.createElement('div');
    drawer.id = genericDrawerId;
    drawer.className = 'drawer-overlay';
    drawer.setAttribute('aria-hidden', 'true');
    drawer.setAttribute('role', 'dialog');
    drawer.setAttribute('aria-modal', 'true');
    drawer.innerHTML = `
      <div class="drawer-panel">
        <div class="drawer-header">
          <h2 class="card-title" data-drawer-title>Record Details</h2>
          <button type="button" class="btn btn-ghost btn-sm" data-drawer-close aria-label="Close drawer">Close</button>
        </div>
        <div class="drawer-body" data-drawer-body></div>
      </div>
    `;
    document.body.appendChild(drawer);
  }

  function bindGenericDrawers(root = document) {
    root.querySelectorAll('table.data-table tbody tr').forEach((row) => {
    if (row.dataset.genericDrawerBound === 'true') return;
    row.dataset.genericDrawerBound = 'true';
    row.classList.add('clickable-row');
    row.addEventListener('click', (event) => {
      if (event.target.closest('button, a, input, select')) return;
      const cells = [...row.cells].filter((cell) => cell.offsetParent !== null);
      if (!cells.length) return;
      const drawer = document.getElementById(genericDrawerId);
      const title = drawer?.querySelector('[data-drawer-title]');
      const body = drawer?.querySelector('[data-drawer-body]');
      if (!drawer || !title || !body) return;
      title.textContent = textOfRowLabel(cells);
      body.innerHTML = `<div class="detail-list">${cells.map((cell, index) => {
        const th = row.closest('table')?.querySelectorAll('thead th')[index];
        return `<div class="detail-row"><span class="detail-key">${escapeHtml(th?.textContent?.replace(/[↑↓]/g, '').trim() || `Field ${index + 1}`)}</span><span class="detail-val">${cell.innerHTML}</span></div>`;
      }).join('')}</div>`;
      drawer.classList.add('is-open');
      drawer.setAttribute('aria-hidden', 'false');
    });
    });
  }

  function ensureResponsiveContent(root = document) {
    root.querySelectorAll('table.data-table').forEach((table) => {
      if (table.parentElement?.closest('.table-wrap')) return;
      const wrapper = document.createElement('div');
      wrapper.className = 'table-wrap';
      table.parentNode?.insertBefore(wrapper, table);
      wrapper.appendChild(table);
    });

    root.querySelectorAll('canvas').forEach((canvas) => {
      if (canvas.parentElement?.closest('.chart-box')) return;
      const wrapper = document.createElement('div');
      wrapper.className = 'chart-box';
      canvas.parentNode?.insertBefore(wrapper, canvas);
      wrapper.appendChild(canvas);
    });
  }

  ensureResponsiveContent();
  bindGenericDrawers();

  const genericDrawer = document.getElementById(genericDrawerId);
  genericDrawer?.querySelector('[data-drawer-close]')?.addEventListener('click', () => {
    genericDrawer.classList.remove('is-open');
    genericDrawer.setAttribute('aria-hidden', 'true');
  });
  genericDrawer?.addEventListener('click', (event) => {
    if (event.target === genericDrawer) {
      genericDrawer.classList.remove('is-open');
      genericDrawer.setAttribute('aria-hidden', 'true');
    }
  });

  const tableObserver = new MutationObserver(() => {
    ensureResponsiveContent();
    bindGenericDrawers();
  });
  tableObserver.observe(document.body, { childList: true, subtree: true });
}

function textOfRowLabel(cells) {
  const candidate = cells.find((cell) => cell.textContent.trim());
  return candidate ? candidate.textContent.trim().slice(0, 80) : 'Record Details';
}

/**
 * Initialize the shared sidebar shell, sliding active indicator, collapsible sidebar,
 * and sign-out controls.
 *
 * @param {{ activeId?: string, navItems?: Array<{ id: string, label: string, href: string, badge?: string }> }} [config]
 */
export function initAppShell(config = {}) {
  ensureGlobalUi();
  const cachedUser = getCurrentUser();
  const user = config.user || cachedUser;
  const nameEl = document.getElementById('sidebar-user-name');
  const roleEl = document.getElementById('sidebar-user-role');
  if (user) {
    if (nameEl) nameEl.textContent = user.name || 'Authenticated User';
    if (roleEl) roleEl.textContent = user.role || '';
    const sidebarFooter = document.querySelector('.sidebar-footer');
    if (sidebarFooter && !sidebarFooter.querySelector('.profile-avatar')) {
      const avatar = document.createElement('span');
      avatar.className = 'profile-avatar';
      avatar.setAttribute('aria-hidden', 'true');
      avatar.textContent = (user.name || 'User')
        .split(/\s+/)
        .map((part) => part[0])
        .join('')
        .slice(0, 2)
        .toUpperCase();
      sidebarFooter.insertBefore(avatar, sidebarFooter.querySelector('.user-summary'));
    }
  }

  const navEl = document.getElementById('sidebar-nav');
  const configuredNavItems = Array.isArray(config.navItems) ? config.navItems : APP_NAV_ITEMS;
  // Hide links the current role cannot open; backend route authorization remains authoritative.
  const navItems = configuredNavItems.filter((item) => {
    const pageFile = item.href.split('/').pop();
    return canAccessPage(pageFile, user);
  });
  if (navEl && Array.isArray(navItems)) {
    const itemsHtml = navItems
      .map((item) => {
        const isActive = item.id === config.activeId;
        const icon = NAV_ICON_SVG[item.id] || NAV_ICON_SVG.dashboard;
        return `
          <a href="${escapeHtml(item.href)}"
             class="nav-item ${isActive ? 'is-active' : ''}"
             data-nav-id="${escapeHtml(item.id)}">
            <span class="nav-item-label">${icon}<span>${escapeHtml(item.label)}</span></span>
            ${item.badge ? `<span class="nav-badge" data-nav-badge="${escapeHtml(item.id)}">${escapeHtml(item.badge)}</span>` : ''}
          </a>
        `;
      })
      .join('');

    navEl.innerHTML = `<div class="nav-active-pill" aria-hidden="true"></div>${itemsHtml}`;

    requestAnimationFrame(() => positionNavPill(navEl));
    window.addEventListener('resize', () => positionNavPill(navEl));

    // Update sliding active pill when jumping between in-page anchor sections
    navEl.querySelectorAll('.nav-item').forEach((link) => {
      link.addEventListener('click', () => {
        const href = link.getAttribute('href') || '';
        if (href.startsWith('#') || href === resolvePageUrl('dashboard.html')) {
          navEl.querySelectorAll('.nav-item').forEach((n) => n.classList.remove('is-active'));
          link.classList.add('is-active');
          positionNavPill(navEl);
        }
        if (window.innerWidth <= 1180) closeSidebar(false);
      });
    });
  }

  // Sidebar controls
  const sidebar = document.getElementById('app-sidebar');
  const backdrop = document.getElementById('sidebar-backdrop');
  const openBtn = document.getElementById('mobile-menu-btn');
  const closeBtn = document.getElementById('mobile-close-btn');
  const drawerBreakpoint = 1180;
  const isDrawerViewport = () => window.innerWidth <= drawerBreakpoint;

  if (openBtn) {
    openBtn.textContent = '☰';
    openBtn.setAttribute('aria-label', 'Open navigation');
  }

  const titleGroup = document.querySelector('.topbar-title-group');
  if (titleGroup && !titleGroup.querySelector('.mobile-shell-brand')) {
    const brand = document.createElement('span');
    brand.className = 'mobile-shell-brand';
    brand.textContent = 'STFOMS';
    titleGroup.insertBefore(brand, titleGroup.firstChild);
  }

  if (sidebar && !document.getElementById('sidebar-collapse-btn')) {
    const collapseBtn = document.createElement('button');
    collapseBtn.type = 'button';
    collapseBtn.id = 'sidebar-collapse-btn';
    collapseBtn.className = 'btn btn-ghost btn-sm sidebar-collapse-btn';
    collapseBtn.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>';
    collapseBtn.setAttribute('aria-label', 'Collapse sidebar');
    collapseBtn.setAttribute('aria-controls', 'app-sidebar');
    collapseBtn.setAttribute('aria-expanded', 'true');
    collapseBtn.setAttribute('title', 'Collapse sidebar');
    document.querySelector('.sidebar-brand')?.appendChild(collapseBtn);
  }

  const sidebarPreference = localStorage.getItem('stfoms_sidebar_collapsed');
  const root = document.documentElement;
  const startsCollapsed = isDrawerViewport() || sidebarPreference === 'true';
  root.classList.toggle('sidebar-collapsed', startsCollapsed);
  root.classList.remove('sidebar-open');
  sidebar?.classList.remove('is-open');
  backdrop?.classList.remove('is-open');
  backdrop?.setAttribute('aria-hidden', 'true');
  openBtn?.setAttribute('aria-expanded', 'false');

  function openSidebar() {
    localStorage.setItem('stfoms_sidebar_collapsed', 'false');
    if (isDrawerViewport()) {
      root.classList.remove('sidebar-collapsed');
      root.classList.add('sidebar-open');
      sidebar?.classList.add('is-open');
      backdrop?.classList.add('is-open');
      backdrop?.setAttribute('aria-hidden', 'false');
    } else {
      root.classList.remove('sidebar-collapsed');
    }
    openBtn?.setAttribute('aria-expanded', String(isDrawerViewport()));
    openBtn?.setAttribute('aria-label', 'Close navigation');
    document.getElementById('sidebar-collapse-btn')?.setAttribute('aria-expanded', 'true');
    document.getElementById('sidebar-collapse-btn')?.setAttribute('aria-label', 'Collapse sidebar');
    document.getElementById('sidebar-collapse-btn')?.setAttribute('title', 'Collapse sidebar');
  }

  function closeSidebar(persist = true) {
    if (persist) localStorage.setItem('stfoms_sidebar_collapsed', 'true');
    if (isDrawerViewport() || persist) root.classList.add('sidebar-collapsed');
    root.classList.remove('sidebar-open');
    sidebar?.classList.remove('is-open');
    backdrop?.classList.remove('is-open');
    backdrop?.setAttribute('aria-hidden', 'true');
    openBtn?.setAttribute('aria-expanded', 'false');
    openBtn?.setAttribute('aria-label', 'Open navigation');
    document.getElementById('sidebar-collapse-btn')?.setAttribute('aria-expanded', 'false');
    document.getElementById('sidebar-collapse-btn')?.setAttribute('aria-label', 'Expand sidebar');
    document.getElementById('sidebar-collapse-btn')?.setAttribute('title', 'Expand sidebar');
  }

  openBtn?.addEventListener('click', () => {
    if (isDrawerViewport() && root.classList.contains('sidebar-open')) {
      closeSidebar();
    } else {
      openSidebar();
    }
  });
  closeBtn?.addEventListener('click', closeSidebar);
  document.getElementById('sidebar-collapse-btn')?.addEventListener('click', () => {
    if (isDrawerViewport()) {
      root.classList.contains('sidebar-open') ? closeSidebar() : openSidebar();
      return;
    }
    if (document.documentElement.classList.contains('sidebar-collapsed')) {
      openSidebar();
    } else {
      closeSidebar();
    }
  });
  backdrop?.addEventListener('click', closeSidebar);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && root.classList.contains('sidebar-open')) {
      closeSidebar();
    }
  });
  window.addEventListener('resize', () => {
    if (isDrawerViewport()) {
      closeSidebar(false);
    } else {
      root.classList.remove('sidebar-open');
      sidebar?.classList.remove('is-open');
      backdrop?.classList.remove('is-open');
      backdrop?.setAttribute('aria-hidden', 'true');
      root.classList.toggle('sidebar-collapsed', localStorage.getItem('stfoms_sidebar_collapsed') === 'true');
      openBtn?.setAttribute('aria-expanded', 'false');
      openBtn?.setAttribute('aria-label', 'Open navigation');
    }
    if (navEl) positionNavPill(navEl);
  });

  if (window.location.pathname.endsWith('/dashboard.html')
      && sessionStorage.getItem('stfoms_access_restricted') === 'true') {
    sessionStorage.removeItem('stfoms_access_restricted');
    showToast({ type: 'warning', title: 'Access restricted for your role' });
  }

  const logoutBtn = document.getElementById('logout-btn');
  logoutBtn?.addEventListener('click', () => {
    logout();
  });
}

/**
 * Create a reusable slide-over drawer controller.
 * @param {string} overlayId
 */
export function createDrawer(overlayId) {
  const overlay = document.getElementById(overlayId);
  const titleEl = overlay?.querySelector('[data-drawer-title]');
  const bodyEl = overlay?.querySelector('[data-drawer-body]');
  const closeBtn = overlay?.querySelector('[data-drawer-close]');

  function close() {
    overlay?.classList.remove('is-open');
    overlay?.setAttribute('aria-hidden', 'true');
  }

  function open({ title, html }) {
    if (!overlay) return;
    if (titleEl) titleEl.textContent = title;
    if (bodyEl) bodyEl.innerHTML = html;
    overlay.classList.add('is-open');
    overlay.setAttribute('aria-hidden', 'false');
  }

  closeBtn?.addEventListener('click', close);
  overlay?.addEventListener('click', (e) => {
    if (e.target === overlay) close();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && overlay?.classList.contains('is-open')) {
      close();
    }
  });

  return { open, close };
}
