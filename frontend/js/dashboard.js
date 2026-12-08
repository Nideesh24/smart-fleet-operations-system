/* ============================================================================
   STFOMS Operations Dashboard Controller
   Connects live to /api/reports/* and /api/maintenance
   Purpose: Calculate operational KPI summaries and render live fleet, occupancy, and revenue charts.
   ============================================================================ */

import { driversApi, maintenanceApi, reportsApi, vehiclesApi } from './api.js';
import { canWrite, requireAuth } from './auth.js';
import {
  clearAlert,
  createDrawer,
  escapeHtml,
  formatCurrency,
  formatDate,
  formatNumber,
  initAppShell,
  renderAlert,
  renderEmptyState,
  renderErrorState,
  renderTableSkeleton,
  showToast,
} from './ui.js';

const CHART_PALETTE = {
  cobalt: '#1D4ED8',
  slate: '#71717A',
  lightGrey: '#E5E7EB',
  hairline: '#F4F4F5',
  ink: '#0A0A0A',
  white: '#FFFFFF',
};

const state = {
  charts: {
    fleet: null,
    occupancy: null,
    revenue: null,
  },
  alerts: [],
  activeFilter: 'all',
  abortController: null,
};

const kpiGrid = document.getElementById('kpi-grid');
const alertBanner = document.getElementById('dashboard-alert');
const lastUpdatedEl = document.getElementById('last-updated');
const roleBadgeEl = document.getElementById('role-access-badge');
const refreshBtn = document.getElementById('refresh-dashboard-btn');
const refreshBtnLabel = document.getElementById('refresh-btn-label');
const actionTableContainer = document.getElementById('action-table-container');
const filterButtons = document.querySelectorAll('[data-filter]');
const detailDrawer = createDrawer('detail-drawer');

function setRefreshing(isLoading) {
  refreshBtn.disabled = isLoading;
  if (isLoading) {
    refreshBtnLabel.innerHTML = '<span class="spinner" aria-hidden="true"></span> Loading';
  } else {
    refreshBtnLabel.textContent = 'Refresh';
  }
}

function renderKpiSkeletons() {
  const labels = ['Active Vehicles', 'Scheduled Trips', 'Fleet Occupancy', 'Net Revenue'];
  kpiGrid.innerHTML = labels
    .map(
      (label) => `
      <article class="kpi-card">
        <span class="kpi-label">${label}</span>
        <span class="skeleton skeleton-value"></span>
        <span class="skeleton skeleton-line"></span>
      </article>
    `
    )
    .join('');
}

function renderKpiCards(summary, occupancyRows) {
  // Fleet occupancy is the ratio of confirmed seats to capacity across the returned trips.
  const totalSeats = occupancyRows.reduce((acc, row) => acc + Number(row.capacity || 0), 0);
  const bookedSeats = occupancyRows.reduce((acc, row) => acc + Number(row.booked_seats || 0), 0);
  const fleetOccupancyPct = totalSeats > 0 ? ((bookedSeats / totalSeats) * 100).toFixed(1) : '0.0';

  const cards = [
    {
      label: 'Active Vehicles',
      value: formatNumber(summary.active_vehicles),
      meta: `${formatNumber(summary.available_vehicles)} available today · ${formatNumber(summary.total_vehicles)} total fleet`,
    },
    {
      label: 'Scheduled Trips',
      value: formatNumber(summary.upcoming_trips),
      meta: `${formatNumber(summary.active_trips)} in progress · ${formatNumber(summary.delayed_trips)} delayed`,
    },
    {
      label: 'Fleet Occupancy',
      value: `${fleetOccupancyPct}%`,
      meta: `${formatNumber(bookedSeats)} / ${formatNumber(totalSeats)} seats across ${formatNumber(occupancyRows.length)} trips`,
    },
    {
      label: 'Net Revenue',
      value: formatCurrency(summary.net_revenue),
      meta: `Gross ${formatCurrency(summary.gross_revenue)} · Refunds ${formatCurrency(summary.total_refunds)}`,
    },
  ];

  kpiGrid.innerHTML = cards
    .map(
      (card) => `
      <article class="kpi-card">
        <span class="kpi-label">${escapeHtml(card.label)}</span>
        <span class="kpi-value tabular-nums">${escapeHtml(card.value)}</span>
        <span class="kpi-meta">${escapeHtml(card.meta)}</span>
      </article>
    `
    )
    .join('');
}

function getBaseTooltipConfig() {
  return {
    backgroundColor: CHART_PALETTE.ink,
    titleColor: CHART_PALETTE.white,
    bodyColor: CHART_PALETTE.white,
    borderColor: CHART_PALETTE.ink,
    borderWidth: 1,
    padding: 10,
    cornerRadius: 6,
    displayColors: true,
    boxWidth: 8,
    boxHeight: 8,
    titleFont: { family: 'Inter, sans-serif', size: 12, weight: '600' },
    bodyFont: { family: 'Inter, sans-serif', size: 12, weight: '400' },
  };
}

function destroyChart(key) {
  if (state.charts[key]) {
    state.charts[key].destroy();
    state.charts[key] = null;
  }
}

function ensureCanvas(wrapId, canvasId, ariaLabel) {
  const wrap = document.getElementById(wrapId);
  if (!wrap) return null;
  let canvas = document.getElementById(canvasId);
  if (!canvas) {
    wrap.innerHTML = `<canvas id="${canvasId}" aria-label="${escapeHtml(ariaLabel)}"></canvas>`;
    canvas = document.getElementById(canvasId);
  }
  return canvas;
}

function renderFleetChart(summary) {
  // Compare active, under-maintenance, and inactive vehicle counts in a doughnut chart.
  destroyChart('fleet');
  const active = Number(summary.active_vehicles || 0);
  const maintenance = Number(summary.under_maintenance_vehicles || 0);
  const inactive = Number(summary.inactive_vehicles || 0);

  if (active + maintenance + inactive === 0) {
    renderEmptyState(document.getElementById('fleet-chart-wrap'), {
      title: 'No vehicles recorded',
      description: 'Fleet allocation appears once vehicles are registered.',
    });
    return;
  }

  const canvas = ensureCanvas(
    'fleet-chart-wrap',
    'fleet-status-chart',
    'Fleet status doughnut chart'
  );
  if (!canvas) return;
  if (typeof window.Chart === 'undefined') {
    renderErrorState(document.getElementById('fleet-chart-wrap'), {
      title: 'Chart library unavailable',
      message: 'Chart.js could not be loaded from CDN.',
    });
    return;
  }

  state.charts.fleet = new window.Chart(canvas, {
    type: 'doughnut',
    data: {
      labels: ['Active', 'Under Maintenance', 'Inactive'],
      datasets: [
        {
          data: [active, maintenance, inactive],
          backgroundColor: [CHART_PALETTE.cobalt, CHART_PALETTE.slate, CHART_PALETTE.lightGrey],
          borderColor: CHART_PALETTE.white,
          borderWidth: 2,
          hoverOffset: 2,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      cutout: '72%',
      plugins: {
        legend: {
          position: 'bottom',
          labels: {
            color: CHART_PALETTE.slate,
            usePointStyle: true,
            pointStyle: 'rectRounded',
            boxWidth: 8,
            boxHeight: 8,
            padding: 16,
            font: { family: 'Inter, sans-serif', size: 12 },
          },
        },
        tooltip: getBaseTooltipConfig(),
      },
    },
  });
}

function renderOccupancyChart(occupancyRows) {
  // Combine booked and total seats by route before plotting each route's occupancy percentage.
  destroyChart('occupancy');

  if (!occupancyRows.length) {
    renderEmptyState(document.getElementById('occupancy-chart-wrap'), {
      title: 'No scheduled trips',
      description: 'Route occupancy appears once trips and bookings exist.',
    });
    return;
  }

  // Aggregate booked seats vs capacity by route_code
  const byRoute = new Map();
  for (const row of occupancyRows) {
    const code = row.route_code || `Route ${row.route_id}`;
    const entry = byRoute.get(code) || {
      booked: 0,
      capacity: 0,
      label: `${row.origin} → ${row.destination}`,
    };
    entry.booked += Number(row.booked_seats || 0);
    entry.capacity += Number(row.capacity || 0);
    byRoute.set(code, entry);
  }

  const labels = Array.from(byRoute.keys());
  const values = labels.map((code) => {
    const item = byRoute.get(code);
    return item.capacity > 0 ? Number(((item.booked / item.capacity) * 100).toFixed(1)) : 0;
  });

  const canvas = ensureCanvas(
    'occupancy-chart-wrap',
    'route-occupancy-chart',
    'Route occupancy bar chart'
  );
  if (!canvas) return;
  if (typeof window.Chart === 'undefined') {
    renderErrorState(document.getElementById('occupancy-chart-wrap'), {
      title: 'Chart library unavailable',
      message: 'Chart.js could not be loaded from CDN.',
    });
    return;
  }

  state.charts.occupancy = new window.Chart(canvas, {
    type: 'bar',
    data: {
      labels,
      datasets: [
        {
          label: 'Occupancy %',
          data: values,
          backgroundColor: CHART_PALETTE.cobalt,
          borderRadius: 4,
          barPercentage: 0.55,
          categoryPercentage: 0.72,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          ...getBaseTooltipConfig(),
          callbacks: {
            title: (items) => {
              const code = items[0]?.label;
              const info = byRoute.get(code);
              return info ? `${code} · ${info.label}` : code;
            },
            label: (ctx) => {
              const info = byRoute.get(ctx.label);
              return ` ${ctx.parsed.y}% (${info.booked}/${info.capacity} seats)`;
            },
          },
        },
      },
      scales: {
        x: {
          grid: { display: false },
          border: { color: CHART_PALETTE.lightGrey },
          ticks: {
            color: CHART_PALETTE.slate,
            font: { family: 'Inter, sans-serif', size: 11.5 },
          },
        },
        y: {
          beginAtZero: true,
          suggestedMax: 100,
          grid: { color: CHART_PALETTE.hairline },
          border: { display: false },
          ticks: {
            color: CHART_PALETTE.slate,
            font: { family: 'Inter, sans-serif', size: 11.5 },
            callback: (val) => `${val}%`,
          },
        },
      },
    },
  });
}

function renderRevenueChart(dailyRows) {
  // Plot the most recent 14 daily net-revenue totals, after refunds have been deducted.
  destroyChart('revenue');

  if (!dailyRows.length) {
    renderEmptyState(document.getElementById('revenue-chart-wrap'), {
      title: 'No revenue history',
      description: 'Daily net revenue will plot once bookings are recorded.',
    });
    return;
  }

  const recent = dailyRows.slice(-14);
  const labels = recent.map((row) => formatDate(row.revenue_date));
  const values = recent.map((row) => Number(row.net_revenue || 0));

  const canvas = ensureCanvas(
    'revenue-chart-wrap',
    'daily-revenue-chart',
    'Daily net revenue line chart'
  );
  if (!canvas) return;
  if (typeof window.Chart === 'undefined') {
    renderErrorState(document.getElementById('revenue-chart-wrap'), {
      title: 'Chart library unavailable',
      message: 'Chart.js could not be loaded from CDN.',
    });
    return;
  }

  state.charts.revenue = new window.Chart(canvas, {
    type: 'line',
    data: {
      labels,
      datasets: [
        {
          label: 'Net Revenue',
          data: values,
          borderColor: CHART_PALETTE.cobalt,
          backgroundColor: CHART_PALETTE.cobalt,
          borderWidth: 2,
          fill: false,
          tension: 0.25,
          pointRadius: 3,
          pointHoverRadius: 5,
          pointBackgroundColor: CHART_PALETTE.white,
          pointBorderColor: CHART_PALETTE.cobalt,
          pointBorderWidth: 2,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          ...getBaseTooltipConfig(),
          callbacks: {
            label: (ctx) => ` Net Revenue: ${formatCurrency(ctx.parsed.y)}`,
          },
        },
      },
      scales: {
        x: {
          grid: { display: false },
          border: { color: CHART_PALETTE.lightGrey },
          ticks: {
            color: CHART_PALETTE.slate,
            maxRotation: 0,
            autoSkip: true,
            maxTicksLimit: 6,
            font: { family: 'Inter, sans-serif', size: 11.5 },
          },
        },
        y: {
          beginAtZero: true,
          grid: { color: CHART_PALETTE.hairline },
          border: { display: false },
          ticks: {
            color: CHART_PALETTE.slate,
            font: { family: 'Inter, sans-serif', size: 11.5 },
            callback: (val) => `₹${formatNumber(val)}`,
          },
        },
      },
    },
  });
}

function buildActionAlerts(expiries, maintenanceList) {
  const docAlerts = expiries.map((item) => {
    const days = Number(item.days_remaining);
    const isExpired = days < 0;
    return {
      kind: 'expiry',
      entityType: item.entity_type,
      entityId: item.entity_id,
      category: item.document_type,
      subject: item.entity_label,
      detail: `${item.entity_type} compliance renewal required`,
      dueText: isExpired
        ? `Expired ${Math.abs(days)}d ago (${formatDate(item.expiry_date)})`
        : `${days}d remaining (${formatDate(item.expiry_date)})`,
      statusLabel: isExpired ? 'Expired' : 'Expiring Soon',
      badgeClass: isExpired ? 'badge-danger' : 'badge-warning',
      sortWeight: isExpired ? 0 : 1,
      sortDate: item.expiry_date,
    };
  });

  const maintAlerts = maintenanceList
    .filter((job) => job.status !== 'Completed')
    .map((job) => {
      const isInProgress = job.status === 'In Progress';
      const isCritical = job.priority === 'Critical' || job.priority === 'High';
      return {
        kind: 'maintenance',
        entityType: 'Maintenance',
        entityId: job.maintenance_id,
        category: 'Maintenance',
        subject: `${job.registration_no} (${job.vehicle_type})`,
        detail: job.issue,
        dueText: `${formatDate(job.service_date)} · ${job.priority} priority`,
        statusLabel: job.status,
        badgeClass: isInProgress || isCritical ? 'badge-danger' : 'badge-info',
        sortWeight: isInProgress ? 0 : 2,
        sortDate: job.service_date,
      };
    });

  return [...docAlerts, ...maintAlerts].sort((a, b) => {
    if (a.sortWeight !== b.sortWeight) return a.sortWeight - b.sortWeight;
    return String(a.sortDate).localeCompare(String(b.sortDate));
  });
}

function getStatusBadgeClass(status) {
  if (status === 'Valid' || status === 'Active' || status === 'Available' || status === 'Completed') {
    return 'badge-success';
  }
  if (status === 'Expiring Soon' || status === 'Scheduled') {
    return 'badge-warning';
  }
  if (status === 'Expired' || status === 'Under Maintenance' || status === 'Suspended' || status === 'Critical') {
    return 'badge-danger';
  }
  if (status === 'In Progress') {
    return 'badge-info';
  }
  return '';
}

async function openAlertDetail(alertItem) {
  detailDrawer.open({
    title: `${alertItem.category} · ${alertItem.subject}`,
    html: '<div class="state-box"><span class="spinner"></span><p class="state-desc">Loading record details...</p></div>',
  });

  try {
    let rowsHtml = '';
    if (alertItem.entityType === 'Vehicle') {
      const { vehicle } = await vehiclesApi.get(alertItem.entityId);
      rowsHtml = `
        <div class="detail-list">
          <div class="detail-row"><span class="detail-key">Registration</span><span class="detail-val tabular-nums">${escapeHtml(vehicle.registration_no)}</span></div>
          <div class="detail-row"><span class="detail-key">Type &amp; Fuel</span><span class="detail-val">${escapeHtml(vehicle.type)} · ${escapeHtml(vehicle.fuel_type)}</span></div>
          <div class="detail-row"><span class="detail-key">Capacity</span><span class="detail-val tabular-nums">${escapeHtml(vehicle.capacity)} seats</span></div>
          <div class="detail-row"><span class="detail-key">Fleet Status</span><span class="detail-val"><span class="badge ${getStatusBadgeClass(vehicle.status)}">${escapeHtml(vehicle.status)}</span></span></div>
          <div class="detail-row"><span class="detail-key">Insurance Expiry</span><span class="detail-val tabular-nums">${escapeHtml(formatDate(vehicle.insurance_expiry))} · <span class="badge ${getStatusBadgeClass(vehicle.insurance_status)}">${escapeHtml(vehicle.insurance_status)}</span></span></div>
          <div class="detail-row"><span class="detail-key">Fitness Expiry</span><span class="detail-val tabular-nums">${escapeHtml(formatDate(vehicle.fitness_expiry))} · <span class="badge ${getStatusBadgeClass(vehicle.fitness_status)}">${escapeHtml(vehicle.fitness_status)}</span></span></div>
        </div>
      `;
    } else if (alertItem.entityType === 'Driver') {
      const { driver } = await driversApi.get(alertItem.entityId);
      rowsHtml = `
        <div class="detail-list">
          <div class="detail-row"><span class="detail-key">Driver Name</span><span class="detail-val">${escapeHtml(driver.name)}</span></div>
          <div class="detail-row"><span class="detail-key">Licence No</span><span class="detail-val tabular-nums">${escapeHtml(driver.licence_no)}</span></div>
          <div class="detail-row"><span class="detail-key">Phone</span><span class="detail-val tabular-nums">${escapeHtml(driver.phone)}</span></div>
          <div class="detail-row"><span class="detail-key">Availability</span><span class="detail-val"><span class="badge ${getStatusBadgeClass(driver.availability)}">${escapeHtml(driver.availability)}</span></span></div>
          <div class="detail-row"><span class="detail-key">Licence Expiry</span><span class="detail-val tabular-nums">${escapeHtml(formatDate(driver.licence_expiry))} · <span class="badge ${getStatusBadgeClass(driver.licence_status)}">${escapeHtml(driver.licence_status)}</span></span></div>
        </div>
      `;
    } else {
      const { maintenance } = await maintenanceApi.get(alertItem.entityId);
      rowsHtml = `
        <div class="detail-list">
          <div class="detail-row"><span class="detail-key">Vehicle</span><span class="detail-val tabular-nums">${escapeHtml(maintenance.registration_no)} (${escapeHtml(maintenance.vehicle_type)})</span></div>
          <div class="detail-row"><span class="detail-key">Issue</span><span class="detail-val">${escapeHtml(maintenance.issue)}</span></div>
          <div class="detail-row"><span class="detail-key">Priority</span><span class="detail-val"><span class="badge ${getStatusBadgeClass(maintenance.priority)}">${escapeHtml(maintenance.priority)}</span></span></div>
          <div class="detail-row"><span class="detail-key">Job Status</span><span class="detail-val"><span class="badge ${getStatusBadgeClass(maintenance.status)}">${escapeHtml(maintenance.status)}</span></span></div>
          <div class="detail-row"><span class="detail-key">Service Date</span><span class="detail-val tabular-nums">${escapeHtml(formatDate(maintenance.service_date))}</span></div>
          <div class="detail-row"><span class="detail-key">Estimated Cost</span><span class="detail-val tabular-nums">${escapeHtml(formatCurrency(maintenance.cost))}</span></div>
        </div>
      `;
    }

    detailDrawer.open({
      title: `${alertItem.category} · ${alertItem.subject}`,
      html: `
        <div class="alert alert-info">
          <span>${escapeHtml(alertItem.dueText)}</span>
        </div>
        ${rowsHtml}
      `,
    });
  } catch (err) {
    detailDrawer.open({
      title: `${alertItem.category} · ${alertItem.subject}`,
      html: `<div class="alert alert-danger"><span>${escapeHtml(err?.message || 'Unable to load details.')}</span></div>`,
    });
  }
}

function renderActionTable() {
  const expiryCount = state.alerts.filter((a) => a.kind === 'expiry').length;
  const maintCount = state.alerts.filter((a) => a.kind === 'maintenance').length;

  document.getElementById('count-all').textContent = String(state.alerts.length);
  document.getElementById('count-expiry').textContent = String(expiryCount);
  document.getElementById('count-maintenance').textContent = String(maintCount);

  const badge = document.querySelector('[data-nav-badge="action-required"]');
  if (badge) badge.textContent = String(state.alerts.length);

  const filtered =
    state.activeFilter === 'all'
      ? state.alerts
      : state.alerts.filter((a) => a.kind === state.activeFilter);

  if (!filtered.length) {
    actionTableContainer.innerHTML = '';
    const emptyBox = document.createElement('div');
    actionTableContainer.appendChild(emptyBox);
    renderEmptyState(emptyBox, {
      title: 'No action items',
      description: 'All fleet documents are valid beyond 30 days and no active maintenance alerts remain.',
    });
    return;
  }

  actionTableContainer.innerHTML = `
    <table class="data-table">
      <thead>
        <tr>
          <th>Category</th>
          <th>Subject</th>
          <th>Detail / Issue</th>
          <th>Due / Window</th>
          <th>Status</th>
          <th class="text-right">Action</th>
        </tr>
      </thead>
      <tbody id="action-tbody">
        ${filtered
          .map(
            (item, idx) => `
          <tr>
            <td>${escapeHtml(item.category)}</td>
            <td class="tabular-nums" style="font-weight: 500;">${escapeHtml(item.subject)}</td>
            <td class="text-muted">${escapeHtml(item.detail)}</td>
            <td class="tabular-nums">${escapeHtml(item.dueText)}</td>
            <td><span class="badge ${item.badgeClass}">${escapeHtml(item.statusLabel)}</span></td>
            <td class="text-right">
              <button type="button" class="btn btn-sm" data-inspect-idx="${idx}">Inspect</button>
            </td>
          </tr>
        `
          )
          .join('')}
      </tbody>
    </table>
  `;

  actionTableContainer.querySelectorAll('[data-inspect-idx]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.inspectIdx);
      const item = filtered[idx];
      if (item) openAlertDetail(item);
    });
  });
}

async function loadDashboard({ manual = false } = {}) {
  if (state.abortController) {
    state.abortController.abort();
  }
  state.abortController = new AbortController();
  const { signal } = state.abortController;

  clearAlert(alertBanner);
  setRefreshing(true);

  if (!manual) {
    renderKpiSkeletons();
    const tbody = document.getElementById('action-tbody');
    if (tbody) renderTableSkeleton(tbody, 6, 4);
  }

  try {
    const [summaryRes, occupancyRes, revenueRes, expiriesRes, maintenanceRes] = await Promise.all([
      reportsApi.summary(signal),
      reportsApi.tripOccupancy(signal),
      reportsApi.revenue(signal),
      reportsApi.documentExpiries(30, signal),
      maintenanceApi.list('', signal),
    ]);

    const summary = summaryRes.summary || {};
    const occupancyRows = occupancyRes.data || [];
    const dailyRevenue = revenueRes.daily || [];
    const expiries = expiriesRes.data || [];
    const maintenanceList = maintenanceRes.maintenance || [];

    renderKpiCards(summary, occupancyRows);
    renderFleetChart(summary);
    renderOccupancyChart(occupancyRows);
    renderRevenueChart(dailyRevenue);

    state.alerts = buildActionAlerts(expiries, maintenanceList);
    renderActionTable();

    const nowTime = new Intl.DateTimeFormat('en-IN', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }).format(new Date());
    lastUpdatedEl.textContent = `Live SQL data · Updated ${nowTime}`;

    if (manual) {
      showToast({
        type: 'success',
        title: 'Dashboard refreshed',
        message: 'KPIs, charts, and compliance alerts updated from MySQL.',
      });
    }
  } catch (err) {
    if (err && err.name === 'AbortError') return;
    const message = err?.message || 'Unable to load dashboard reports.';
    renderAlert(alertBanner, { type: 'danger', message });
    lastUpdatedEl.textContent = 'Sync failed — check API connection';

    renderErrorState(actionTableContainer, {
      title: 'Failed to load alerts',
      message,
      onRetry: () => loadDashboard({ manual: true }),
    });
  } finally {
    setRefreshing(false);
  }
}

filterButtons.forEach((btn) => {
  btn.addEventListener('click', () => {
    state.activeFilter = btn.dataset.filter || 'all';
    filterButtons.forEach((b) => {
      const active = b === btn;
      b.classList.toggle('is-active', active);
      b.setAttribute('aria-selected', String(active));
    });
    renderActionTable();
  });
});

refreshBtn.addEventListener('click', () => {
  loadDashboard({ manual: true });
});

window.addEventListener('stfoms:theme-change', () => {
  const styles = getComputedStyle(document.documentElement);
  CHART_PALETTE.cobalt = styles.getPropertyValue('--accent-primary').trim() || CHART_PALETTE.cobalt;
  CHART_PALETTE.slate = styles.getPropertyValue('--text-muted').trim() || CHART_PALETTE.slate;
  CHART_PALETTE.lightGrey = styles.getPropertyValue('--border-hairline').trim() || CHART_PALETTE.lightGrey;
  CHART_PALETTE.hairline = styles.getPropertyValue('--bg-subtle').trim() || CHART_PALETTE.hairline;
  CHART_PALETTE.ink = styles.getPropertyValue('--text-primary').trim() || CHART_PALETTE.ink;
  CHART_PALETTE.white = styles.getPropertyValue('--bg-surface').trim() || CHART_PALETTE.white;
  loadDashboard({ manual: false });
});

async function bootstrap() {
  const user = await requireAuth();
  if (!user) return;

  initAppShell({
    activeId: 'dashboard',
    user,
  });

  const hasAnyWriteAccess =
    canWrite('vehicles') ||
    canWrite('trips') ||
    canWrite('bookings') ||
    canWrite('maintenance');
  roleBadgeEl.textContent = hasAnyWriteAccess ? `${user.role} · Read/Write` : `${user.role} · Read-Only`;
  roleBadgeEl.className = `badge ${hasAnyWriteAccess ? 'badge-info' : ''}`;

  await loadDashboard();
}

bootstrap();
