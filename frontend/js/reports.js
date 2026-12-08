/* ============================================================================
   STFOMS Analytics & 6 SQL Reports Controller
   Purpose: Render live report tables and charts and export the selected report as a PDF.
   ============================================================================ */

import { reportsApi } from './api.js';
import { requireAuth } from './auth.js';
import {
  applyRoleBadge,
  clearAlert,
  escapeHtml,
  formatCurrency,
  formatDate,
  formatDateTime,
  formatNumber,
  getBadgeClass,
  initAppShell,
  renderAlert,
  renderEmptyState,
  renderErrorState,
  showToast,
} from './ui.js';

const PALETTE = {
  cobalt: '#1D4ED8',
  slate: '#71717A',
  hairline: '#F4F4F5',
  border: '#E5E7EB',
  ink: '#0A0A0A',
  white: '#FFFFFF',
  tooltip: '#0A0A0A',
};

const state = {
  summary: null,
  routeTrips: [],
  occupancy: [],
  occupancyAll: [],
  revenueDaily: [],
  revenueDailyAll: [],
  revenueMonthly: [],
  revenueMonthlyAll: [],
  maintenanceCost: [],
  driverWorkload: [],
  expiries: [],
  revenueMode: 'daily',
  expiryWindow: 30,
  reportRange: 'all',
  customStart: '',
  customEnd: '',
  charts: {},
  user: null,
};

const pageAlert = document.getElementById('page-alert');
const refreshBtn = document.getElementById('refresh-btn');
const expirySelect = document.getElementById('expiry-window-select');
const revModeButtons = document.querySelectorAll('[data-rev-mode]');

function tooltipDefaults() {
  return {
    backgroundColor: PALETTE.tooltip,
    titleColor: PALETTE.white,
    bodyColor: PALETTE.white,
    padding: 10,
    cornerRadius: 6,
    titleFont: { family: 'Inter, sans-serif', size: 12, weight: '600' },
    bodyFont: { family: 'Inter, sans-serif', size: 12 },
  };
}

function destroyChart(key) {
  if (state.charts[key]) {
    state.charts[key].destroy();
    state.charts[key] = null;
  }
}

function ensureChartCanvas(wrapId, canvasId) {
  const wrap = document.getElementById(wrapId);
  if (!wrap) return null;
  let canvas = document.getElementById(canvasId);
  if (!canvas) {
    wrap.innerHTML = `<canvas id="${canvasId}"></canvas>`;
    canvas = document.getElementById(canvasId);
  }
  if (typeof window.Chart === 'undefined') {
    renderErrorState(wrap, {
      title: 'Chart library unavailable',
      message: 'Chart.js could not be loaded from CDN.',
    });
    return null;
  }
  return canvas;
}

function renderBarChart(key, wrapId, canvasId, labels, values, labelName, valueFormatter) {
  // Replace the previous chart instance so refreshed report data is reflected cleanly.
  destroyChart(key);
  if (!labels.length) {
    renderEmptyState(document.getElementById(wrapId), {
      title: 'No data available',
      description: 'Chart populates automatically when records exist.',
    });
    return;
  }
  const canvas = ensureChartCanvas(wrapId, canvasId);
  if (!canvas) return;

  state.charts[key] = new window.Chart(canvas, {
    type: 'bar',
    data: {
      labels,
      datasets: [
        {
          label: labelName,
          data: values,
          backgroundColor: PALETTE.cobalt,
          borderRadius: 4,
          barPercentage: 0.55,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          ...tooltipDefaults(),
          callbacks: {
            label: (ctx) => ` ${labelName}: ${valueFormatter(ctx.parsed.y)}`,
          },
        },
      },
      scales: {
        x: {
          grid: { display: false },
          border: { color: PALETTE.border },
          ticks: { color: PALETTE.slate, font: { family: 'Inter, sans-serif', size: 11.5 } },
        },
        y: {
          beginAtZero: true,
          grid: { color: PALETTE.hairline },
          border: { display: false },
          ticks: {
            color: PALETTE.slate,
            font: { family: 'Inter, sans-serif', size: 11.5 },
            callback: (val) => valueFormatter(val),
          },
        },
      },
    },
  });
}

function renderRevenueChart() {
  // Plot the currently selected daily or monthly net-revenue series.
  destroyChart('revenue');
  const rows = state.revenueMode === 'daily' ? state.revenueDaily : state.revenueMonthly;
  if (!rows.length) {
    renderEmptyState(document.getElementById('chart-revenue-wrap'), {
      title: 'No revenue records',
      description: 'Revenue plots once paid or refunded bookings exist.',
    });
    return;
  }

  const canvas = ensureChartCanvas('chart-revenue-wrap', 'chart-revenue');
  if (!canvas) return;

  const labels = rows.map((r) =>
    state.revenueMode === 'daily' ? formatDate(r.revenue_date) : r.revenue_month
  );
  const netValues = rows.map((r) => Number(r.net_revenue || 0));
  const chartContext = canvas.getContext('2d');
  const revenueGradient = chartContext.createLinearGradient(0, 0, 0, 240);
  revenueGradient.addColorStop(0, `${PALETTE.cobalt}33`);
  revenueGradient.addColorStop(1, `${PALETTE.cobalt}00`);

  state.charts.revenue = new window.Chart(canvas, {
    type: 'line',
    data: {
      labels,
      datasets: [
        {
          label: 'Net Revenue',
          data: netValues,
          borderColor: PALETTE.cobalt,
          backgroundColor: revenueGradient,
          borderWidth: 2,
          fill: 'origin',
          tension: 0.35,
          pointRadius: 3,
          pointBackgroundColor: PALETTE.white,
          pointBorderColor: PALETTE.cobalt,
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
          ...tooltipDefaults(),
          callbacks: {
            label: (ctx) => ` Net Revenue: ${formatCurrency(ctx.parsed.y)}`,
          },
        },
      },
      scales: {
        x: {
          grid: { display: false },
          border: { color: PALETTE.border },
          ticks: { color: PALETTE.slate, font: { family: 'Inter, sans-serif', size: 11.5 } },
        },
        y: {
          beginAtZero: true,
          grid: { color: PALETTE.hairline },
          border: { display: false },
          ticks: {
            color: PALETTE.slate,
            font: { family: 'Inter, sans-serif', size: 11.5 },
            callback: (v) => `₹${formatNumber(v)}`,
          },
        },
      },
    },
  });
}

function renderTable(containerId, columns, rows, emptyTitle) {
  const el = document.getElementById(containerId);
  if (!el) return;
  if (!rows.length) {
    renderEmptyState(el, { title: emptyTitle, description: 'No matching rows returned from MySQL.' });
    return;
  }

  const tableKey = containerId;
  const savedPageSize = 25;
  const tableState = {
    query: '',
    page: 1,
    pageSize: savedPageSize,
    sortIndex: -1,
    sortDirection: 'asc',
  };

  el.innerHTML = `
    <div class="table-toolbar">
      <input type="search" class="input" aria-label="Search report table" placeholder="Search this report">
      <select class="input input-compact" aria-label="Rows per page">
        <option value="10">10 rows</option>
        <option value="25" selected>25 rows</option>
        <option value="50">50 rows</option>
      </select>
    </div>
    <div class="table-wrap"><table class="data-table">
      <thead><tr>
        ${columns.map((c, index) => `
          <th class="sortable-header ${c.align === 'right' ? 'text-right' : ''}" data-sort-index="${index}" tabindex="0">
            ${escapeHtml(c.label)}<span class="sort-indicator" aria-hidden="true"></span>
          </th>`).join('')}
      </tr></thead>
      <tbody></tbody>
    </table></div>
    <div class="table-pagination">
      <span data-range-label></span>
      <div class="table-pagination-controls">
        <button type="button" class="btn btn-sm" data-page-prev>Previous</button>
        <span data-page-label></span>
        <button type="button" class="btn btn-sm" data-page-next>Next</button>
      </div>
    </div>
  `;

  const searchInput = el.querySelector('[type="search"]');
  const pageSizeSelect = el.querySelector('select');
  const tbody = el.querySelector('tbody');
  const rangeLabel = el.querySelector('[data-range-label]');
  const pageLabel = el.querySelector('[data-page-label]');
  const prevButton = el.querySelector('[data-page-prev]');
  const nextButton = el.querySelector('[data-page-next]');

  function getCellText(row, column) {
    const value = column.getValue ? column.getValue(row) : row[column.key];
    if (value != null) return String(value);
    const rendered = column.render ? column.render(row) : '';
    const temp = document.createElement('div');
    temp.innerHTML = rendered;
    return temp.textContent || '';
  }

  function render() {
    let filtered = rows.filter((row) =>
      columns.some((column) => getCellText(row, column).toLowerCase().includes(tableState.query))
    );
    if (tableState.sortIndex >= 0) {
      const column = columns[tableState.sortIndex];
      filtered = [...filtered].sort((a, b) => {
        const av = getCellText(a, column);
        const bv = getCellText(b, column);
        const an = Number(av.replace(/[^0-9.-]/g, ''));
        const bn = Number(bv.replace(/[^0-9.-]/g, ''));
        const comparison = (av !== '' && bv !== '' && Number.isFinite(an) && Number.isFinite(bn))
          ? an - bn
          : av.localeCompare(bv, undefined, { numeric: true });
        return tableState.sortDirection === 'asc' ? comparison : -comparison;
      });
    }

    const pageCount = Math.max(1, Math.ceil(filtered.length / tableState.pageSize));
    tableState.page = Math.min(tableState.page, pageCount);
    const start = (tableState.page - 1) * tableState.pageSize;
    const visible = filtered.slice(start, start + tableState.pageSize);

    tbody.innerHTML = visible.map((row) => `
      <tr>${columns.map((c) =>
        `<td class="${c.align === 'right' ? 'text-right ' : ''}${c.numeric ? 'tabular-nums' : ''}">${c.render(row)}</td>`
      ).join('')}</tr>`).join('');

    rangeLabel.textContent = filtered.length
      ? `Showing ${start + 1}-${Math.min(start + tableState.pageSize, filtered.length)} of ${filtered.length}`
      : 'No matching rows';
    pageLabel.textContent = `Page ${tableState.page} of ${pageCount}`;
    prevButton.disabled = tableState.page <= 1;
    nextButton.disabled = tableState.page >= pageCount;

    el.querySelectorAll('[data-sort-index]').forEach((header) => {
      const index = Number(header.dataset.sortIndex);
      const indicator = header.querySelector('.sort-indicator');
      indicator.textContent = index === tableState.sortIndex
        ? (tableState.sortDirection === 'asc' ? '↑' : '↓')
        : '';
    });
  }

  searchInput.addEventListener('input', () => {
    tableState.query = searchInput.value.trim().toLowerCase();
    tableState.page = 1;
    render();
  });
  pageSizeSelect.addEventListener('change', () => {
    tableState.pageSize = Number(pageSizeSelect.value) || 25;
    tableState.page = 1;
    render();
  });
  prevButton.addEventListener('click', () => { tableState.page -= 1; render(); });
  nextButton.addEventListener('click', () => { tableState.page += 1; render(); });

  el.querySelectorAll('[data-sort-index]').forEach((header) => {
    const activateSort = () => {
      const index = Number(header.dataset.sortIndex);
      if (tableState.sortIndex === index) {
        tableState.sortDirection = tableState.sortDirection === 'asc' ? 'desc' : 'asc';
      } else {
        tableState.sortIndex = index;
        tableState.sortDirection = 'asc';
      }
      tableState.page = 1;
      render();
    };
    header.addEventListener('click', activateSort);
    header.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        activateSort();
      }
    });
  });

  render();
  el.dataset.tableKey = tableKey;
}

function renderRevenueTable() {
  const isDaily = state.revenueMode === 'daily';
  document.getElementById('rev-table-mode-label').textContent = isDaily ? 'Daily' : 'Monthly';
  const rows = isDaily ? state.revenueDaily : state.revenueMonthly;

  renderTable(
    'table-revenue',
    [
      {
        label: isDaily ? 'Date' : 'Month',
        numeric: true,
        render: (r) => escapeHtml(isDaily ? formatDate(r.revenue_date) : r.revenue_month),
      },
      { label: 'Total Bookings', align: 'right', numeric: true, render: (r) => escapeHtml(formatNumber(r.total_bookings)) },
      { label: 'Confirmed', align: 'right', numeric: true, render: (r) => escapeHtml(formatNumber(r.confirmed_bookings)) },
      { label: 'Cancelled', align: 'right', numeric: true, render: (r) => escapeHtml(formatNumber(r.cancelled_bookings)) },
      { label: 'Gross Amount', align: 'right', numeric: true, render: (r) => escapeHtml(formatCurrency(r.gross_amount)) },
      { label: 'Refunds', align: 'right', numeric: true, render: (r) => escapeHtml(formatCurrency(r.total_refunds)) },
      { label: 'Net Revenue', align: 'right', numeric: true, render: (r) => `<strong>${escapeHtml(formatCurrency(r.net_revenue))}</strong>` },
    ],
    rows,
    'No revenue rows'
  );
}

function renderAllReports() {
  // Charts
  renderBarChart(
    'routeTrips',
    'chart-route-wrap',
    'chart-route-trips',
    state.routeTrips.map((r) => r.route_code),
    state.routeTrips.map((r) => Number(r.total_trips || 0)),
    'Trips',
    (v) => formatNumber(v)
  );

  renderRevenueChart();

  const maintWithSpend = state.maintenanceCost.filter((v) => Number(v.total_maintenance_cost) > 0);
  renderBarChart(
    'maintCost',
    'chart-maint-wrap',
    'chart-maintenance',
    maintWithSpend.map((v) => v.registration_no),
    maintWithSpend.map((v) => Number(v.total_maintenance_cost || 0)),
    'Total Cost',
    (v) => `₹${formatNumber(v)}`
  );

  renderBarChart(
    'driverHours',
    'chart-driver-wrap',
    'chart-drivers',
    state.driverWorkload.map((d) => d.driver_name),
    state.driverWorkload.map((d) => Number(d.total_driving_hours || 0)),
    'Driving Hours',
    (v) => `${v}h`
  );

  // Table 1: Route-wise Trip Count
  renderTable(
    'table-route-trips',
    [
      { label: 'Code', numeric: true, render: (r) => `<strong>${escapeHtml(r.route_code)}</strong>` },
      { label: 'Corridor', render: (r) => `${escapeHtml(r.origin)} → ${escapeHtml(r.destination)}` },
      { label: 'Distance', align: 'right', numeric: true, render: (r) => `${escapeHtml(formatNumber(r.distance_km))} km` },
      { label: 'Total', align: 'right', numeric: true, render: (r) => `<strong>${escapeHtml(formatNumber(r.total_trips))}</strong>` },
      { label: 'Scheduled', align: 'right', numeric: true, render: (r) => escapeHtml(formatNumber(r.scheduled_trips)) },
      { label: 'Completed', align: 'right', numeric: true, render: (r) => escapeHtml(formatNumber(r.completed_trips)) },
      { label: 'Delayed', align: 'right', numeric: true, render: (r) => escapeHtml(formatNumber(r.delayed_trips)) },
      { label: 'Avg Fare', align: 'right', numeric: true, render: (r) => escapeHtml(formatCurrency(r.avg_fare)) },
    ],
    state.routeTrips,
    'No route metrics'
  );

  // Table 2: Trip Occupancy
  renderTable(
    'table-occupancy',
    [
      { label: 'Trip', numeric: true, render: (r) => `#${escapeHtml(r.trip_id)}` },
      { label: 'Route', render: (r) => `<span class="tabular-nums">${escapeHtml(r.route_code)}</span> · ${escapeHtml(r.origin)} → ${escapeHtml(r.destination)}` },
      { label: 'Departure', numeric: true, render: (r) => escapeHtml(formatDateTime(r.departure)) },
      { label: 'Vehicle', numeric: true, render: (r) => escapeHtml(r.registration_no) },
      { label: 'Booked / Cap', align: 'right', numeric: true, render: (r) => `${escapeHtml(r.booked_seats)} / ${escapeHtml(r.capacity)}` },
      { label: 'Occupancy %', align: 'right', numeric: true, render: (r) => `<strong>${escapeHtml(r.occupancy_pct)}%</strong>` },
      { label: 'Net Revenue', align: 'right', numeric: true, render: (r) => escapeHtml(formatCurrency(r.net_revenue)) },
      { label: 'Status', render: (r) => `<span class="badge ${getBadgeClass(r.status)}">${escapeHtml(r.status)}</span>` },
    ],
    state.occupancy,
    'No trips recorded'
  );

  // Table 3: Revenue
  renderRevenueTable();

  // Table 4: Maintenance Cost
  renderTable(
    'table-maintenance',
    [
      { label: 'Vehicle', numeric: true, render: (r) => `<strong>${escapeHtml(r.registration_no)}</strong>` },
      { label: 'Type', render: (r) => escapeHtml(r.vehicle_type) },
      { label: 'Status', render: (r) => `<span class="badge ${getBadgeClass(r.vehicle_status)}">${escapeHtml(r.vehicle_status)}</span>` },
      { label: 'Jobs', align: 'right', numeric: true, render: (r) => escapeHtml(formatNumber(r.maintenance_count)) },
      { label: 'Open Jobs', align: 'right', numeric: true, render: (r) => escapeHtml(formatNumber(r.open_jobs)) },
      { label: 'Total Cost', align: 'right', numeric: true, render: (r) => `<strong>${escapeHtml(formatCurrency(r.total_maintenance_cost))}</strong>` },
      { label: 'Avg Cost', align: 'right', numeric: true, render: (r) => escapeHtml(formatCurrency(r.avg_maintenance_cost)) },
      { label: 'Last Service', numeric: true, render: (r) => escapeHtml(formatDate(r.last_service_date)) },
    ],
    state.maintenanceCost,
    'No vehicle maintenance records'
  );

  // Table 5: Driver Workload
  renderTable(
    'table-drivers',
    [
      { label: 'Driver', render: (r) => `<strong>${escapeHtml(r.driver_name)}</strong>` },
      { label: 'Licence No', numeric: true, render: (r) => escapeHtml(r.licence_no) },
      { label: 'Availability', render: (r) => `<span class="badge ${getBadgeClass(r.availability)}">${escapeHtml(r.availability)}</span>` },
      { label: 'Total Trips', align: 'right', numeric: true, render: (r) => escapeHtml(formatNumber(r.total_assigned_trips)) },
      { label: 'Completed', align: 'right', numeric: true, render: (r) => escapeHtml(formatNumber(r.completed_trips)) },
      { label: 'Active / Upcoming', align: 'right', numeric: true, render: (r) => escapeHtml(formatNumber(r.active_or_upcoming_trips)) },
      { label: 'Distance (km)', align: 'right', numeric: true, render: (r) => `${escapeHtml(formatNumber(r.total_distance_km))} km` },
      { label: 'Drive Hours', align: 'right', numeric: true, render: (r) => `<strong>${escapeHtml(r.total_driving_hours)}h</strong>` },
    ],
    state.driverWorkload,
    'No driver workload data'
  );

  // Table 6: Expiries
  renderTable(
    'table-expiries',
    [
      { label: 'Entity', render: (r) => escapeHtml(r.entity_type) },
      { label: 'Subject', numeric: true, render: (r) => `<strong>${escapeHtml(r.entity_label)}</strong>` },
      { label: 'Document', render: (r) => escapeHtml(r.document_type) },
      { label: 'Expiry Date', numeric: true, render: (r) => escapeHtml(formatDate(r.expiry_date)) },
      {
        label: 'Days Remaining',
        align: 'right',
        numeric: true,
        render: (r) => (Number(r.days_remaining) < 0 ? `${Math.abs(Number(r.days_remaining))}d overdue` : `${r.days_remaining}d`),
      },
      { label: 'Alert Status', render: (r) => `<span class="badge ${getBadgeClass(r.alert_status)}">${escapeHtml(r.alert_status)}</span>` },
    ],
    state.expiries,
    `No documents expiring within ${state.expiryWindow} days`
  );
}

async function loadReports() {
  clearAlert(pageAlert);
  refreshBtn.disabled = true;
  refreshBtn.innerHTML = '<span class="spinner"></span> Loading...';

  try {
    const [summaryRes, routeRes, occRes, revRes, maintRes, driverRes, expRes] = await Promise.all([
      reportsApi.summary(),
      reportsApi.routeTrips(),
      reportsApi.tripOccupancy(),
      reportsApi.revenue(),
      reportsApi.maintenanceCost(),
      reportsApi.driverWorkload(),
      reportsApi.documentExpiries(state.expiryWindow),
    ]);

    state.summary = summaryRes.summary || null;
    state.routeTrips = routeRes.data || [];
    state.occupancyAll = occRes.data || [];
    state.occupancy = state.occupancyAll;
    state.revenueDailyAll = revRes.daily || [];
    state.revenueMonthlyAll = revRes.monthly || [];
    state.revenueDaily = state.revenueDailyAll;
    state.revenueMonthly = state.revenueMonthlyAll;
    state.maintenanceCost = maintRes.data || [];
    state.driverWorkload = driverRes.data || [];
    state.expiries = expRes.data || [];

    applyReportDateFilter();
    renderReportKpis();
    renderAllReports();
  } catch (err) {
    renderAlert(pageAlert, { type: 'danger', message: err?.message || 'Unable to load SQL reports.' });
  } finally {
    refreshBtn.disabled = false;
    refreshBtn.textContent = 'Refresh All';
  }
}

revModeButtons.forEach((btn) => {
  btn.addEventListener('click', () => {
    state.revenueMode = btn.dataset.revMode || 'daily';
    revModeButtons.forEach((b) => b.classList.toggle('is-active', b === btn));
    renderRevenueChart();
    renderRevenueTable();
  });
});

expirySelect.addEventListener('change', async () => {
  state.expiryWindow = Number(expirySelect.value) || 30;
  try {
    const expRes = await reportsApi.documentExpiries(state.expiryWindow);
    state.expiries = expRes.data || [];
    renderReportKpis();
    renderAllReports();
  } catch (err) {
    renderAlert(pageAlert, { type: 'danger', message: err?.message || 'Unable to update expiry window.' });
  }
});

function sumValues(rows, field) {
  return rows.reduce((total, row) => total + Number(row[field] || 0), 0);
}

function isDateWithinRange(dateValue) {
  if (!dateValue) return state.reportRange === 'all' && !state.customStart && !state.customEnd;
  const date = new Date(String(dateValue).replace(' ', 'T').slice(0, 10) + 'T00:00:00');
  if (Number.isNaN(date.getTime())) return true;

  if (state.customStart) {
    const start = new Date(`${state.customStart}T00:00:00`);
    if (date < start) return false;
  }
  if (state.customEnd) {
    const end = new Date(`${state.customEnd}T23:59:59`);
    if (date > end) return false;
  }
  if (state.customStart || state.customEnd) return true;
  if (state.reportRange === 'all') return true;

  const dates = [
    ...state.revenueDailyAll.map((row) => row.revenue_date),
    ...state.occupancyAll.map((row) => row.departure),
  ].filter(Boolean).map((value) => new Date(String(value).slice(0, 10) + 'T00:00:00'))
    .filter((value) => !Number.isNaN(value.getTime()));
  if (!dates.length) return true;
  const latest = new Date(Math.max(...dates.map((value) => value.getTime())));
  const cutoff = new Date(latest);
  cutoff.setDate(cutoff.getDate() - (Number(state.reportRange) - 1));
  return date >= cutoff && date <= latest;
}

function applyReportDateFilter() {
  state.revenueDaily = state.revenueDailyAll.filter((row) =>
    isDateWithinRange(row.revenue_date)
  );
  state.revenueMonthly = state.revenueMonthlyAll.filter((row) =>
    isDateWithinRange(`${row.revenue_month}-01`)
  );
  state.occupancy = state.occupancyAll.filter((row) =>
    isDateWithinRange(row.departure)
  );
}

function renderReportKpis() {
  const summary = state.summary;
  if (!summary) return;
  const netRevenue = sumValues(state.revenueDaily, 'net_revenue');
  const totalVehicles = Number(summary.total_vehicles || 0);
  const activeVehicles = Number(summary.active_vehicles || 0);
  const utilization = totalVehicles ? (activeVehicles / totalVehicles) * 100 : 0;

  document.getElementById('kpi-net-revenue').textContent = formatCurrency(netRevenue);
  document.getElementById('kpi-revenue-meta').textContent =
    state.reportRange === 'all' && !state.customStart && !state.customEnd
      ? 'Live booking ledger'
      : `Filtered · ${state.reportRange === 'all' ? 'Custom' : state.reportRange + 'D'}`;
  document.getElementById('kpi-fleet-utilization').textContent = `${utilization.toFixed(1)}%`;
  document.getElementById('kpi-fleet-meta').textContent =
    `${formatNumber(activeVehicles)} active / ${formatNumber(totalVehicles)} total`;
  document.getElementById('kpi-open-maintenance').textContent =
    formatNumber(summary.open_maintenance_jobs);
  document.getElementById('kpi-maintenance-meta').textContent =
    formatCurrency(summary.total_maintenance_cost);
  document.getElementById('kpi-expiring-documents').textContent =
    formatNumber(state.expiries.length);
  document.getElementById('kpi-expiry-meta').textContent =
    `Within ${state.expiryWindow} days`;
}

function getExportDetails(type) {
  // Build PDF summary metrics from the same report rows and active filters shown on screen.
  const revenueRows = state.revenueMode === 'daily' ? state.revenueDaily : state.revenueMonthly;
  const details = {
    routeTrips: {
      tableId: 'table-route-trips',
      filterRange: 'All available records · no date filter',
      metrics: [
        ['Routes', formatNumber(state.routeTrips.length)],
        ['Total trips', formatNumber(sumValues(state.routeTrips, 'total_trips'))],
        ['Completed trips', formatNumber(sumValues(state.routeTrips, 'completed_trips'))],
        ['Average route fare', formatCurrency(
          state.routeTrips.length ? sumValues(state.routeTrips, 'avg_fare') / state.routeTrips.length : 0
        )],
      ],
    },
    occupancy: {
      tableId: 'table-occupancy',
      filterRange: 'All available records · no date filter',
      metrics: [
        ['Trips', formatNumber(state.occupancy.length)],
        ['Booked seats', formatNumber(sumValues(state.occupancy, 'booked_seats'))],
        ['Average occupancy', `${state.occupancy.length
          ? (sumValues(state.occupancy, 'occupancy_pct') / state.occupancy.length).toFixed(1)
          : '0.0'}%`],
        ['Net revenue', formatCurrency(sumValues(state.occupancy, 'net_revenue'))],
      ],
    },
    revenue: {
      tableId: 'table-revenue',
      filterRange: `All available records · ${state.revenueMode} grouping`,
      metrics: [
        ['Periods', formatNumber(revenueRows.length)],
        ['Bookings', formatNumber(sumValues(revenueRows, 'total_bookings'))],
        ['Gross amount', formatCurrency(sumValues(revenueRows, 'gross_amount'))],
        ['Refunds', formatCurrency(sumValues(revenueRows, 'total_refunds'))],
        ['Net revenue', formatCurrency(sumValues(revenueRows, 'net_revenue'))],
      ],
    },
    maintenance: {
      tableId: 'table-maintenance',
      filterRange: 'All available records · no date filter',
      metrics: [
        ['Vehicles', formatNumber(state.maintenanceCost.length)],
        ['Service jobs', formatNumber(sumValues(state.maintenanceCost, 'maintenance_count'))],
        ['Open jobs', formatNumber(sumValues(state.maintenanceCost, 'open_jobs'))],
        ['Total maintenance cost', formatCurrency(sumValues(state.maintenanceCost, 'total_maintenance_cost'))],
      ],
    },
    drivers: {
      tableId: 'table-drivers',
      filterRange: 'All available records · no date filter',
      metrics: [
        ['Drivers', formatNumber(state.driverWorkload.length)],
        ['Assigned trips', formatNumber(sumValues(state.driverWorkload, 'total_assigned_trips'))],
        ['Distance covered', `${formatNumber(sumValues(state.driverWorkload, 'total_distance_km'))} km`],
        ['Driving hours', `${formatNumber(sumValues(state.driverWorkload, 'total_driving_hours'))} h`],
      ],
    },
    expiries: {
      tableId: 'table-expiries',
      filterRange: `Expiry filter · within ${state.expiryWindow} days`,
      metrics: [
        ['Documents listed', formatNumber(state.expiries.length)],
        ['Overdue', formatNumber(state.expiries.filter((row) => Number(row.days_remaining) < 0).length)],
        ['Expiry window', `${state.expiryWindow} days`],
      ],
    },
  };
  return details[type];
}

function addPdfText(parent, tagName, text, styles) {
  const element = document.createElement(tagName);
  element.textContent = text;
  Object.assign(element.style, styles);
  parent.appendChild(element);
  return element;
}

async function exportReportPdf(button) {
  // Capture this report's displayed table, add its context and KPIs, then save an oriented PDF.
  if (typeof window.html2pdf !== 'function') {
    showToast({ type: 'danger', title: 'PDF export unavailable', message: 'The PDF library could not be loaded. Please try again.' });
    return;
  }

  const type = button.dataset.export;
  const details = getExportDetails(type);
  if (!details) return;

  const card = button.closest('.card');
  const title = card.querySelector('.card-title').textContent.trim();
  const table = document.getElementById(details.tableId).querySelector('table');
  const generatedAt = new Date();
  const reportElement = document.createElement('section');
  reportElement.style.cssText = 'background:#fff;color:#0f172a;font-family:Inter,Arial,sans-serif;padding:28px;width:100%;';

  addPdfText(reportElement, 'div', 'STFOMS · OPERATIONS REPORT', {
    color: '#2563eb',
    fontSize: '10px',
    fontWeight: '600',
    letterSpacing: '1px',
    marginBottom: '8px',
  });
  addPdfText(reportElement, 'h1', title, {
    fontSize: '22px',
    fontWeight: '600',
    margin: '0 0 10px',
  });

  const userName = state.user?.name || 'Authenticated User';
  const userRole = state.user?.role || 'Role unavailable';
  addPdfText(reportElement, 'p', `Date / filter range: ${details.filterRange}`, {
    color: '#475569',
    fontSize: '10px',
    margin: '0 0 4px',
  });
  addPdfText(reportElement, 'p', `Generated: ${formatDateTime(generatedAt.toISOString())} · Prepared for: ${userName} (${userRole})`, {
    color: '#475569',
    fontSize: '10px',
    margin: '0 0 20px',
  });

  const metrics = document.createElement('div');
  metrics.style.cssText = 'display:flex;flex-wrap:wrap;gap:8px;margin-bottom:20px;';
  details.metrics.forEach(([label, value]) => {
    const metric = document.createElement('div');
    metric.style.cssText = 'border:1px solid #e2e8f0;padding:9px 11px;min-width:120px;flex:1;';
    addPdfText(metric, 'div', label, {
      color: '#64748b',
      fontSize: '9px',
      marginBottom: '4px',
    });
    addPdfText(metric, 'div', value, {
      color: '#0f172a',
      fontSize: '13px',
      fontWeight: '600',
    });
    metrics.appendChild(metric);
  });
  reportElement.appendChild(metrics);

  if (table) {
    const printableTable = table.cloneNode(true);
    printableTable.style.cssText = 'width:100%;border-collapse:collapse;table-layout:auto;font-size:9px;';
    printableTable.querySelectorAll('th').forEach((cell) => {
      cell.style.cssText = 'background:#f8fafc;color:#475569;font-size:8px;font-weight:600;text-align:left;text-transform:uppercase;padding:7px 6px;border:1px solid #e2e8f0;white-space:normal;overflow-wrap:anywhere;';
    });
    printableTable.querySelectorAll('td').forEach((cell) => {
      cell.style.cssText = `color:#0f172a;font-size:9px;padding:7px 6px;border:1px solid #e2e8f0;white-space:normal;overflow-wrap:anywhere;${cell.classList.contains('text-right') ? 'text-align:right;' : ''}`;
    });
    printableTable.querySelectorAll('tr').forEach((row) => {
      row.style.pageBreakInside = 'avoid';
      row.style.breakInside = 'avoid';
    });
    reportElement.appendChild(printableTable);
  } else {
    addPdfText(reportElement, 'p', 'No matching rows are available for this report.', {
      color: '#64748b',
      fontSize: '11px',
      padding: '16px 0',
    });
  }

  const appShell = document.querySelector('.app-shell');
  const previousHidden = appShell.hidden;
  const exportHost = document.createElement('div');
  exportHost.style.cssText = 'position:absolute;left:0;top:0;width:100%;background:#fff;z-index:1000;';
  exportHost.appendChild(reportElement);
  appShell.hidden = true;
  document.body.appendChild(exportHost);
  button.disabled = true;

  const date = [
    generatedAt.getFullYear(),
    String(generatedAt.getMonth() + 1).padStart(2, '0'),
    String(generatedAt.getDate()).padStart(2, '0'),
  ].join('-');
  const reportSlug = title
    .replace(/^\d+\.\s*/, '')
    .replace(/[^a-z0-9]+/gi, '_')
    .replace(/^_+|_+$/g, '');
  const filename = `STFOMS_${reportSlug}_${date}.pdf`;
  const orientation = table && table.querySelectorAll('thead th').length > 6 ? 'landscape' : 'portrait';

  try {
    await window.html2pdf()
      .set({
        margin: 8,
        filename,
        image: { type: 'jpeg', quality: 0.98 },
        html2canvas: { scale: 2, useCORS: true, backgroundColor: '#ffffff' },
        jsPDF: { unit: 'mm', format: 'a4', orientation },
        pagebreak: { mode: ['css', 'legacy'] },
      })
      .from(reportElement)
      .save();
    showToast({ type: 'success', title: 'PDF exported', message: 'Report downloaded.' });
  } catch (err) {
    showToast({ type: 'danger', title: 'PDF export failed', message: err?.message || 'Unable to generate the report PDF.' });
  } finally {
    exportHost.remove();
    appShell.hidden = previousHidden;
    button.disabled = false;
  }
}

document.querySelectorAll('[data-export]').forEach((btn) => {
  btn.addEventListener('click', () => exportReportPdf(btn));
});

refreshBtn.addEventListener('click', loadReports);

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  localStorage.setItem('stfoms_theme', theme);
  const styles = getComputedStyle(document.documentElement);
  PALETTE.ink = styles.getPropertyValue('--text-primary').trim() || PALETTE.ink;
  PALETTE.slate = styles.getPropertyValue('--text-muted').trim() || PALETTE.slate;
  PALETTE.hairline = styles.getPropertyValue('--bg-subtle').trim() || PALETTE.hairline;
  PALETTE.border = styles.getPropertyValue('--border-hairline').trim() || PALETTE.border;
  PALETTE.white = styles.getPropertyValue('--bg-surface').trim() || PALETTE.white;
  PALETTE.cobalt = styles.getPropertyValue('--accent-primary').trim() || PALETTE.cobalt;
  PALETTE.tooltip = theme === 'dark' ? '#18181B' : '#0A0A0A';

  const toggle = document.getElementById('theme-toggle');
  if (toggle) {
    toggle.textContent = theme === 'dark' ? 'Light' : 'Dark';
    toggle.setAttribute('aria-label', `Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`);
  }
  if (Object.keys(state.charts).length) renderAllReports();
}

const savedTheme = localStorage.getItem('stfoms_theme');
const initialTheme = savedTheme === 'dark' ? 'dark' : 'light';
applyTheme(initialTheme);

document.getElementById('theme-toggle')?.addEventListener('click', () => {
  const nextTheme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  applyTheme(nextTheme);
});

document.querySelectorAll('[data-report-range]').forEach((button) => {
  button.addEventListener('click', () => {
    state.reportRange = button.dataset.reportRange || 'all';
    state.customStart = '';
    state.customEnd = '';
    document.getElementById('report-start-date').value = '';
    document.getElementById('report-end-date').value = '';
    document.querySelectorAll('[data-report-range]').forEach((item) =>
      item.classList.toggle('is-active', item === button)
    );
    applyReportDateFilter();
    renderReportKpis();
    renderAllReports();
  });
});

function applyCustomReportDates() {
  const start = document.getElementById('report-start-date').value;
  const end = document.getElementById('report-end-date').value;
  if (start && end && start > end) {
    showToast({ type: 'warning', title: 'Invalid date range', message: 'Start date must be before end date.' });
    return;
  }
  state.customStart = start;
  state.customEnd = end;
  state.reportRange = 'all';
  document.querySelectorAll('[data-report-range]').forEach((item) =>
    item.classList.remove('is-active')
  );
  applyReportDateFilter();
  renderReportKpis();
  renderAllReports();
}

document.getElementById('report-start-date')?.addEventListener('change', applyCustomReportDates);
document.getElementById('report-end-date')?.addEventListener('change', applyCustomReportDates);

window.addEventListener('stfoms:theme-change', (event) => {
  applyTheme(event.detail?.theme === 'dark' ? 'dark' : 'light');
  if (Object.keys(state.charts).length) renderAllReports();
});

async function bootstrap() {
  const user = await requireAuth();
  if (!user) return;
  state.user = user;
  initAppShell({ activeId: 'reports', user });
  applyRoleBadge(document.getElementById('role-access-badge'), null);
  await loadReports();
}

bootstrap();
