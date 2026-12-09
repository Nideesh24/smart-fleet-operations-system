/* ============================================================================
   STFOMS Trip Scheduler Controller
   Enforces & surfaces backend SQL overlap, maintenance, and expiry rejections
   Purpose: List, filter, and manage trip schedules against fleet and driver availability.
   ============================================================================ */

import { driversApi, routesApi, tripsApi, vehiclesApi } from './api.js';
import { canWrite, requireAuth } from './auth.js';
import { enhanceTable } from './table-utils.js';
import {
  applyRoleBadge,
  clearAlert,
  createDrawer,
  escapeHtml,
  formatCurrency,
  formatDateTime,
  getBadgeClass,
  initAppShell,
  renderAlert,
  renderEmptyState,
  renderErrorState,
  renderTableSkeleton,
  showToast,
} from './ui.js';

const TRIP_STATUSES = ['Scheduled', 'In Progress', 'Completed', 'Delayed', 'Cancelled'];

const state = {
  trips: [],
  routes: [],
  vehicles: [],
  drivers: [],
  statusFilter: 'all',
  dateFilter: '',
  searchTerm: '',
  writable: false,
};

const pageAlert = document.getElementById('page-alert');
const tableWrap = document.getElementById('trips-table-wrap');
const dateInput = document.getElementById('trip-date-filter');
const clearDateBtn = document.getElementById('clear-date-btn');
const searchInput = document.getElementById('trip-search');
const refreshBtn = document.getElementById('refresh-btn');
const addBtn = document.getElementById('schedule-trip-btn');
const filterTabs = document.querySelectorAll('[data-status]');
const tripDrawer = createDrawer('trip-drawer');
const deleteModal = createDrawer('delete-modal');

function toInputDateTime(mysqlDateTime) {
  if (!mysqlDateTime) return '';
  return String(mysqlDateTime).replace(' ', 'T').slice(0, 16);
}

function getFilteredTrips() {
  return state.trips.filter((t) => {
    if (state.statusFilter !== 'all' && t.status !== state.statusFilter) {
      return false;
    }
    if (state.dateFilter && String(t.departure).slice(0, 10) !== state.dateFilter) {
      return false;
    }
    if (state.searchTerm) {
      const q = state.searchTerm.toLowerCase();
      const hay = `${t.route_code} ${t.origin} ${t.destination} ${t.registration_no} ${t.driver_name}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

function renderTripsTable() {
  document.getElementById('count-all').textContent = String(state.trips.length);
  const rows = getFilteredTrips();

  if (!rows.length) {
    tableWrap.innerHTML = '';
    const box = document.createElement('div');
    tableWrap.appendChild(box);
    renderEmptyState(box, {
      title: 'No matching trips',
      description: 'Adjust date/status filters or schedule a new trip.',
    });
    return;
  }

  tableWrap.innerHTML = `
    <table class="data-table">
      <thead>
        <tr>
          <th>Trip</th>
          <th>Route</th>
          <th>Schedule</th>
          <th>Vehicle &amp; Driver</th>
          <th class="text-right">Fare</th>
          <th class="text-right">Seats</th>
          <th>Status</th>
          ${state.writable ? '<th class="text-right">Actions</th>' : ''}
        </tr>
      </thead>
      <tbody id="trips-tbody">
        ${rows
          .map(
            (t) => `
          <tr>
            <td class="tabular-nums text-muted" style="font-weight: 500;">#${escapeHtml(t.trip_id)}</td>
            <td>
              <div class="tabular-nums" style="font-weight: 600;">${escapeHtml(t.route_code)}</div>
              <div class="text-muted" style="font-size: 12px;">${escapeHtml(t.origin)} → ${escapeHtml(t.destination)}</div>
            </td>
            <td class="tabular-nums" style="font-size: 12.5px;">
              <div>Dep: ${escapeHtml(formatDateTime(t.departure))}</div>
              <div class="text-muted">Arr: ${escapeHtml(formatDateTime(t.arrival))}</div>
            </td>
            <td>
              <div class="tabular-nums" style="font-weight: 500;">${escapeHtml(t.registration_no)} <span class="text-muted">(${escapeHtml(t.vehicle_type)})</span></div>
              <div class="text-muted" style="font-size: 12px;">${escapeHtml(t.driver_name)}</div>
            </td>
            <td class="text-right tabular-nums" style="font-weight: 500;">${escapeHtml(formatCurrency(t.fare))}</td>
            <td class="text-right tabular-nums">${escapeHtml(t.booked_seats)}/${escapeHtml(t.capacity)}</td>
            <td>
              ${
                state.writable
                  ? `<select class="input input-compact" style="min-width: 128px; height: 28px; font-size: 12px;" data-status-select-id="${t.trip_id}" aria-label="Change status for trip ${t.trip_id}">
                       ${TRIP_STATUSES.map((s) => `<option value="${s}" ${t.status === s ? 'selected' : ''}>${s}</option>`).join('')}
                     </select>`
                  : `<span class="badge ${getBadgeClass(t.status)}">${escapeHtml(t.status)}</span>`
              }
            </td>
            ${
              state.writable
                ? `<td class="text-right">
                     <div class="toolbar-group" style="justify-content: flex-end;">
                       <button type="button" class="btn btn-sm" data-edit-id="${t.trip_id}">Edit</button>
                       <button type="button" class="btn btn-sm btn-danger-outline" data-delete-id="${t.trip_id}">Delete</button>
                     </div>
                   </td>`
                : ''
            }
          </tr>
        `
          )
          .join('')}
      </tbody>
    </table>
  `;
  enhanceTable(tableWrap.querySelector('table.data-table'));

  if (state.writable) {
    tableWrap.querySelectorAll('[data-status-select-id]').forEach((select) => {
      select.addEventListener('change', async () => {
        const tripId = Number(select.dataset.statusSelectId);
        const trip = state.trips.find((t) => t.trip_id === tripId);
        if (!trip) return;
        const nextStatus = select.value;
        clearAlert(pageAlert);
        select.disabled = true;
        try {
          await tripsApi.update(tripId, {
            route_id: trip.route_id,
            vehicle_id: trip.vehicle_id,
            driver_id: trip.driver_id,
            departure: trip.departure,
            arrival: trip.arrival,
            fare: Number(trip.fare),
            status: nextStatus,
          });
          showToast({ type: 'success', title: 'Status updated', message: `Trip #${tripId} marked ${nextStatus}.` });
          await loadData();
        } catch (err) {
          select.value = trip.status;
          renderAlert(pageAlert, { type: 'danger', message: err?.message || 'Unable to update trip status.' });
        } finally {
          select.disabled = false;
        }
      });
    });

    tableWrap.querySelectorAll('[data-edit-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const trip = state.trips.find((t) => t.trip_id === Number(btn.dataset.editId));
        if (trip) openTripForm(trip);
      });
    });

    tableWrap.querySelectorAll('[data-delete-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const trip = state.trips.find((t) => t.trip_id === Number(btn.dataset.deleteId));
        if (trip) openDeleteConfirm(trip);
      });
    });
  }
}

function openTripForm(trip = null) {
  const isEdit = Boolean(trip);
  const defaultDep = toInputDateTime(trip?.departure) || `${new Date().toISOString().slice(0, 10)}T08:00`;
  const defaultArr = toInputDateTime(trip?.arrival) || `${new Date().toISOString().slice(0, 10)}T12:00`;

  tripDrawer.open({
    title: isEdit ? `Edit Trip #${trip.trip_id}` : 'Schedule New Trip',
    html: `
      <div id="trip-form-alert"></div>
      <form id="trip-form" class="form-stack">
        <div class="field">
          <label class="field-label" for="t-route">Route</label>
          <select id="t-route" class="input" required>
            ${state.routes
              .map(
                (r) =>
                  `<option value="${r.route_id}" ${trip?.route_id === r.route_id ? 'selected' : ''}>
                    ${escapeHtml(r.route_code)} · ${escapeHtml(r.origin)} → ${escapeHtml(r.destination)} (${escapeHtml(r.status)})
                  </option>`
              )
              .join('')}
          </select>
        </div>

        <div class="field">
          <label class="field-label" for="t-vehicle">Vehicle</label>
          <select id="t-vehicle" class="input" required>
            ${state.vehicles
              .map(
                (v) =>
                  `<option value="${v.vehicle_id}" ${trip?.vehicle_id === v.vehicle_id ? 'selected' : ''}>
                    ${escapeHtml(v.registration_no)} · ${escapeHtml(v.type)} (${escapeHtml(v.capacity)} seats · ${escapeHtml(v.status)})
                  </option>`
              )
              .join('')}
          </select>
        </div>

        <div class="field">
          <label class="field-label" for="t-driver">Driver</label>
          <select id="t-driver" class="input" required>
            ${state.drivers
              .map(
                (d) =>
                  `<option value="${d.driver_id}" ${trip?.driver_id === d.driver_id ? 'selected' : ''}>
                    ${escapeHtml(d.name)} · ${escapeHtml(d.licence_no)} (${escapeHtml(d.availability)} · ${escapeHtml(d.licence_status)})
                  </option>`
              )
              .join('')}
          </select>
        </div>

        <div class="form-grid-2">
          <div class="field">
            <label class="field-label" for="t-dep">Departure</label>
            <input id="t-dep" type="datetime-local" class="input tabular-nums" required value="${escapeHtml(defaultDep)}">
          </div>
          <div class="field">
            <label class="field-label" for="t-arr">Arrival</label>
            <input id="t-arr" type="datetime-local" class="input tabular-nums" required value="${escapeHtml(defaultArr)}">
          </div>
        </div>

        <div class="form-grid-2">
          <div class="field">
            <label class="field-label" for="t-fare">Fare (INR)</label>
            <input id="t-fare" type="number" step="0.01" min="0" class="input tabular-nums" required value="${escapeHtml(trip?.fare ?? '450.00')}">
          </div>
          <div class="field">
            <label class="field-label" for="t-status">Status</label>
            <select id="t-status" class="input" required>
              ${TRIP_STATUSES.map((s) => `<option value="${s}" ${trip?.status === s ? 'selected' : ''}>${s}</option>`).join('')}
            </select>
          </div>
        </div>

        <div class="toolbar-group" style="justify-content: flex-end; margin-top: 8px;">
          <button type="submit" id="t-save-btn" class="btn btn-primary">${isEdit ? 'Save Trip' : 'Schedule Trip'}</button>
        </div>
      </form>
    `,
  });

  const form = document.getElementById('trip-form');
  const alertEl = document.getElementById('trip-form-alert');
  const saveBtn = document.getElementById('t-save-btn');

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearAlert(alertEl);

    const payload = {
      route_id: Number(document.getElementById('t-route').value),
      vehicle_id: Number(document.getElementById('t-vehicle').value),
      driver_id: Number(document.getElementById('t-driver').value),
      departure: document.getElementById('t-dep').value,
      arrival: document.getElementById('t-arr').value,
      fare: Number(document.getElementById('t-fare').value),
      status: document.getElementById('t-status').value,
    };

    saveBtn.disabled = true;
    saveBtn.innerHTML = '<span class="spinner"></span> Validating...';
    try {
      if (isEdit) {
        await tripsApi.update(trip.trip_id, payload);
        showToast({ type: 'success', title: 'Trip updated', message: `Trip #${trip.trip_id} saved.` });
      } else {
        await tripsApi.create(payload);
        showToast({ type: 'success', title: 'Trip scheduled', message: 'Trip created and conflict checks passed.' });
      }
      tripDrawer.close();
      await loadData();
    } catch (err) {
      // Surface exact SQL rule rejection (overlap, maintenance, expired docs) inline
      renderAlert(alertEl, { type: 'danger', message: err?.message || 'Unable to schedule trip.' });
    } finally {
      saveBtn.disabled = false;
      saveBtn.textContent = isEdit ? 'Save Trip' : 'Schedule Trip';
    }
  });
}

function openDeleteConfirm(trip) {
  deleteModal.open({
    title: `Delete Trip #${trip.trip_id}`,
    html: `
      <div id="delete-modal-alert"></div>
      <p style="font-size: 13.5px; color: var(--text-secondary);">
        Delete trip <strong>#${escapeHtml(trip.trip_id)}</strong> (${escapeHtml(trip.route_code)}: ${escapeHtml(trip.origin)} → ${escapeHtml(trip.destination)})?
        Trips with bookings cannot be deleted.
      </p>
      <div class="toolbar-group" style="justify-content: flex-end;">
        <button type="button" class="btn btn-sm" id="cancel-del-btn">Cancel</button>
        <button type="button" class="btn btn-sm btn-danger-outline" id="confirm-del-btn">Delete Trip</button>
      </div>
    `,
  });

  document.getElementById('cancel-del-btn').addEventListener('click', () => deleteModal.close());
  const confirmBtn = document.getElementById('confirm-del-btn');
  const modalAlert = document.getElementById('delete-modal-alert');

  confirmBtn.addEventListener('click', async () => {
    clearAlert(modalAlert);
    confirmBtn.disabled = true;
    confirmBtn.innerHTML = '<span class="spinner"></span> Deleting...';
    try {
      await tripsApi.remove(trip.trip_id);
      deleteModal.close();
      showToast({ type: 'success', title: 'Trip deleted', message: `Trip #${trip.trip_id} removed.` });
      await loadData();
    } catch (err) {
      renderAlert(modalAlert, { type: 'danger', message: err?.message || 'Unable to delete trip.' });
      confirmBtn.disabled = false;
      confirmBtn.textContent = 'Delete Trip';
    }
  });
}

async function loadData() {
  clearAlert(pageAlert);
  const tbody = document.getElementById('trips-tbody');
  if (tbody) renderTableSkeleton(tbody, state.writable ? 8 : 7, 5);

  try {
    const [tripsRes, routesRes, vehiclesRes, driversRes] = await Promise.all([
      tripsApi.list(),
      routesApi.list(),
      vehiclesApi.list(),
      driversApi.list(),
    ]);
    state.trips = Array.isArray(tripsRes) ? tripsRes : (tripsRes?.trips || tripsRes?.data || []);
    state.routes = Array.isArray(routesRes) ? routesRes : (routesRes?.routes || routesRes?.data || []);
    state.vehicles = Array.isArray(vehiclesRes) ? vehiclesRes : (vehiclesRes?.vehicles || vehiclesRes?.data || []);
    state.drivers = Array.isArray(driversRes) ? driversRes : (driversRes?.drivers || driversRes?.data || []);
    renderTripsTable();
  } catch (err) {
    const msg = err?.message || 'Unable to load trips.';
    renderAlert(pageAlert, { type: 'danger', message: msg });
    renderErrorState(tableWrap, { title: 'Failed to load trips', message: msg, onRetry: loadData });
  }
}

filterTabs.forEach((tab) => {
  tab.addEventListener('click', () => {
    state.statusFilter = tab.dataset.status || 'all';
    filterTabs.forEach((t) => t.classList.toggle('is-active', t === tab));
    renderTripsTable();
  });
});

dateInput.addEventListener('change', () => {
  state.dateFilter = dateInput.value;
  clearDateBtn.hidden = !state.dateFilter;
  renderTripsTable();
});

clearDateBtn.addEventListener('click', () => {
  dateInput.value = '';
  state.dateFilter = '';
  clearDateBtn.hidden = true;
  renderTripsTable();
});

searchInput.addEventListener('input', () => {
  state.searchTerm = searchInput.value.trim();
  renderTripsTable();
});

refreshBtn.addEventListener('click', loadData);
addBtn.addEventListener('click', () => openTripForm(null));

async function bootstrap() {
  const user = await requireAuth();
  if (!user) return;
  initAppShell({ activeId: 'trips', user });

  state.writable = canWrite('trips');
  applyRoleBadge(document.getElementById('role-access-badge'), 'trips');
  if (state.writable) {
    addBtn.hidden = false;
  } else {
    document.getElementById('actions-col-header')?.remove();
  }

  await loadData();
}

bootstrap();