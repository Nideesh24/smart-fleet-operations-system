/* ============================================================================
   STFOMS Fleet Vehicles Controller
   Purpose: Load, filter, display, and manage vehicle records and compliance dates.
   ============================================================================ */

import { tripsApi, vehiclesApi } from './api.js';
import { canWrite, requireAuth } from './auth.js';
import { enhanceTable } from './table-utils.js';
import {
  applyRoleBadge,
  clearAlert,
  createDrawer,
  escapeHtml,
  formatDate,
  getBadgeClass,
  initAppShell,
  renderAlert,
  renderEmptyState,
  renderErrorState,
  renderTableSkeleton,
  showToast,
} from './ui.js';

const VEHICLE_TYPES = ['Bus', 'Mini-Bus', 'Coach', 'Van', 'Shuttle'];
const FUEL_TYPES = ['Diesel', 'Petrol', 'CNG', 'Electric', 'Hybrid'];
const DB_STATUSES = [
  { value: 'Active', label: 'Available (Active)' },
  { value: 'Under Maintenance', label: 'Maintenance' },
  { value: 'Inactive', label: 'Inactive' },
];

const state = {
  vehicles: [],
  onTripVehicleIds: new Set(),
  statusFilter: 'all',
  searchTerm: '',
  writable: false,
};

const pageAlert = document.getElementById('page-alert');
const tableWrap = document.getElementById('vehicles-table-wrap');
const searchInput = document.getElementById('vehicle-search');
const refreshBtn = document.getElementById('refresh-btn');
const addBtn = document.getElementById('add-vehicle-btn');
const filterTabs = document.querySelectorAll('[data-status]');
const formDrawer = createDrawer('vehicle-drawer');
const deleteModal = createDrawer('delete-modal');

function getDisplayStatus(vehicle) {
  if (vehicle.status === 'Under Maintenance') return 'Maintenance';
  if (vehicle.status === 'Inactive') return 'Inactive';
  if (state.onTripVehicleIds.has(vehicle.vehicle_id)) return 'On Trip';
  return 'Available';
}

function updateCounts() {
  const counts = { all: state.vehicles.length, Available: 0, 'On Trip': 0, Maintenance: 0, Inactive: 0 };
  for (const v of state.vehicles) {
    counts[getDisplayStatus(v)] += 1;
  }
  document.getElementById('count-all').textContent = String(counts.all);
  document.getElementById('count-available').textContent = String(counts.Available);
  document.getElementById('count-ontrip').textContent = String(counts['On Trip']);
  document.getElementById('count-maintenance').textContent = String(counts.Maintenance);
  document.getElementById('count-inactive').textContent = String(counts.Inactive);
}

function getFilteredVehicles() {
  return state.vehicles.filter((v) => {
    const displayStatus = getDisplayStatus(v);
    if (state.statusFilter !== 'all' && displayStatus !== state.statusFilter) {
      return false;
    }
    if (state.searchTerm) {
      const q = state.searchTerm.toLowerCase();
      const hay = `${v.registration_no} ${v.type} ${v.fuel_type}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

function renderVehiclesTable() {
  updateCounts();
  const rows = getFilteredVehicles();

  if (!rows.length) {
    tableWrap.innerHTML = '';
    const box = document.createElement('div');
    tableWrap.appendChild(box);
    renderEmptyState(box, {
      title: 'No matching vehicles',
      description: 'Adjust your status filter or search query, or register a new vehicle.',
    });
    return;
  }

  tableWrap.innerHTML = `
    <table class="data-table">
      <thead>
        <tr>
          <th>Registration</th>
          <th>Type &amp; Fuel</th>
          <th class="text-right">Capacity</th>
          <th>Status</th>
          <th>Insurance Expiry</th>
          <th>Fitness Expiry</th>
          ${state.writable ? '<th class="text-right">Actions</th>' : ''}
        </tr>
      </thead>
      <tbody id="vehicles-tbody">
        ${rows
          .map((v) => {
            const opStatus = getDisplayStatus(v);
            return `
              <tr>
                <td class="tabular-nums" style="font-weight: 600;">${escapeHtml(v.registration_no)}</td>
                <td>${escapeHtml(v.type)} <span class="text-muted">· ${escapeHtml(v.fuel_type)}</span></td>
                <td class="text-right tabular-nums">${escapeHtml(v.capacity)}</td>
                <td><span class="badge ${getBadgeClass(opStatus)}">${escapeHtml(opStatus)}</span></td>
                <td class="tabular-nums">
                  ${escapeHtml(formatDate(v.insurance_expiry))}
                  <span class="badge ${getBadgeClass(v.insurance_status)}">${escapeHtml(v.insurance_status)}</span>
                </td>
                <td class="tabular-nums">
                  ${escapeHtml(formatDate(v.fitness_expiry))}
                  <span class="badge ${getBadgeClass(v.fitness_status)}">${escapeHtml(v.fitness_status)}</span>
                </td>
                ${
                  state.writable
                    ? `<td class="text-right">
                         <div class="toolbar-group" style="justify-content: flex-end;">
                           <button type="button" class="btn btn-sm" data-edit-id="${v.vehicle_id}">Edit</button>
                           <button type="button" class="btn btn-sm btn-danger-outline" data-delete-id="${v.vehicle_id}">Delete</button>
                         </div>
                       </td>`
                    : ''
                }
              </tr>
            `;
          })
          .join('')}
      </tbody>
    </table>
  `;
  enhanceTable(tableWrap.querySelector('table.data-table'));

  if (state.writable) {
    tableWrap.querySelectorAll('[data-edit-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const vehicle = state.vehicles.find((v) => v.vehicle_id === Number(btn.dataset.editId));
        if (vehicle) openVehicleForm(vehicle);
      });
    });

    tableWrap.querySelectorAll('[data-delete-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const vehicle = state.vehicles.find((v) => v.vehicle_id === Number(btn.dataset.deleteId));
        if (vehicle) openDeleteConfirm(vehicle);
      });
    });
  }
}

function openVehicleForm(vehicle = null) {
  const isEdit = Boolean(vehicle);
  formDrawer.open({
    title: isEdit ? `Edit ${vehicle.registration_no}` : 'Register New Vehicle',
    html: `
      <div id="vehicle-form-alert"></div>
      <form id="vehicle-form" class="form-stack">
        <div class="field">
          <label class="field-label" for="v-reg">Registration No</label>
          <input id="v-reg" class="input" required maxlength="20" placeholder="KA-01-FA-1009" value="${escapeHtml(vehicle?.registration_no || '')}">
        </div>
        <div class="form-grid-2">
          <div class="field">
            <label class="field-label" for="v-type">Vehicle Type</label>
            <select id="v-type" class="input" required>
              ${VEHICLE_TYPES.map((t) => `<option value="${t}" ${vehicle?.type === t ? 'selected' : ''}>${t}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label class="field-label" for="v-fuel">Fuel Type</label>
            <select id="v-fuel" class="input" required>
              ${FUEL_TYPES.map((f) => `<option value="${f}" ${vehicle?.fuel_type === f ? 'selected' : ''}>${f}</option>`).join('')}
            </select>
          </div>
        </div>
        <div class="form-grid-2">
          <div class="field">
            <label class="field-label" for="v-capacity">Seat Capacity</label>
            <input id="v-capacity" type="number" min="1" max="100" class="input tabular-nums" required value="${escapeHtml(vehicle?.capacity ?? 40)}">
          </div>
          <div class="field">
            <label class="field-label" for="v-status">Status</label>
            <select id="v-status" class="input" required>
              ${DB_STATUSES.map((s) => `<option value="${s.value}" ${vehicle?.status === s.value ? 'selected' : ''}>${s.label}</option>`).join('')}
            </select>
          </div>
        </div>
        <div class="form-grid-2">
          <div class="field">
            <label class="field-label" for="v-ins">Insurance Expiry</label>
            <input id="v-ins" type="date" class="input tabular-nums" required value="${escapeHtml((vehicle?.insurance_expiry || '').slice(0, 10))}">
          </div>
          <div class="field">
            <label class="field-label" for="v-fit">Fitness Expiry</label>
            <input id="v-fit" type="date" class="input tabular-nums" required value="${escapeHtml((vehicle?.fitness_expiry || '').slice(0, 10))}">
          </div>
        </div>
        <div class="toolbar-group" style="justify-content: flex-end; margin-top: 8px;">
          <button type="submit" id="v-save-btn" class="btn btn-primary">${isEdit ? 'Save Changes' : 'Create Vehicle'}</button>
        </div>
      </form>
    `,
  });

  const form = document.getElementById('vehicle-form');
  const alertEl = document.getElementById('vehicle-form-alert');
  const saveBtn = document.getElementById('v-save-btn');

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearAlert(alertEl);
    const payload = {
      registration_no: document.getElementById('v-reg').value.trim(),
      type: document.getElementById('v-type').value,
      fuel_type: document.getElementById('v-fuel').value,
      capacity: Number(document.getElementById('v-capacity').value),
      status: document.getElementById('v-status').value,
      insurance_expiry: document.getElementById('v-ins').value,
      fitness_expiry: document.getElementById('v-fit').value,
    };

    saveBtn.disabled = true;
    saveBtn.innerHTML = '<span class="spinner"></span> Saving...';
    try {
      if (isEdit) {
        await vehiclesApi.update(vehicle.vehicle_id, payload);
        showToast({ type: 'success', title: 'Vehicle updated', message: `${payload.registration_no} saved.` });
      } else {
        await vehiclesApi.create(payload);
        showToast({ type: 'success', title: 'Vehicle added', message: `${payload.registration_no} registered.` });
      }
      formDrawer.close();
      await loadVehicles();
    } catch (err) {
      renderAlert(alertEl, { type: 'danger', message: err?.message || 'Unable to save vehicle.' });
    } finally {
      saveBtn.disabled = false;
      saveBtn.textContent = isEdit ? 'Save Changes' : 'Create Vehicle';
    }
  });
}

function openDeleteConfirm(vehicle) {
  deleteModal.open({
    title: `Delete ${vehicle.registration_no}`,
    html: `
      <div id="delete-modal-alert"></div>
      <p style="font-size: 13.5px; color: var(--text-secondary);">
        Permanently delete <strong>${escapeHtml(vehicle.registration_no)}</strong> (${escapeHtml(vehicle.type)})?
        Vehicles linked to scheduled trips or maintenance logs cannot be deleted.
      </p>
      <div class="toolbar-group" style="justify-content: flex-end;">
        <button type="button" class="btn btn-sm" id="cancel-del-btn">Cancel</button>
        <button type="button" class="btn btn-sm btn-danger-outline" id="confirm-del-btn">Delete Vehicle</button>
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
      await vehiclesApi.remove(vehicle.vehicle_id);
      deleteModal.close();
      showToast({ type: 'success', title: 'Vehicle deleted', message: `${vehicle.registration_no} removed.` });
      await loadVehicles();
    } catch (err) {
      renderAlert(modalAlert, { type: 'danger', message: err?.message || 'Unable to delete vehicle.' });
      confirmBtn.disabled = false;
      confirmBtn.textContent = 'Delete Vehicle';
    }
  });
}

async function loadVehicles() {
  clearAlert(pageAlert);
  const tbody = document.getElementById('vehicles-tbody');
  if (tbody) renderTableSkeleton(tbody, state.writable ? 7 : 6, 5);

  try {
    const [vehiclesRes, activeTripsRes] = await Promise.all([
      vehiclesApi.list(),
      tripsApi.list('?status=In%20Progress'),
    ]);
    state.vehicles = vehiclesRes.vehicles || [];
    state.onTripVehicleIds = new Set((activeTripsRes.trips || []).map((t) => t.vehicle_id));
    renderVehiclesTable();
  } catch (err) {
    const msg = err?.message || 'Unable to load vehicles.';
    renderAlert(pageAlert, { type: 'danger', message: msg });
    renderErrorState(tableWrap, { title: 'Failed to load fleet', message: msg, onRetry: loadVehicles });
  }
}

filterTabs.forEach((tab) => {
  tab.addEventListener('click', () => {
    state.statusFilter = tab.dataset.status || 'all';
    filterTabs.forEach((t) => t.classList.toggle('is-active', t === tab));
    renderVehiclesTable();
  });
});

searchInput.addEventListener('input', () => {
  state.searchTerm = searchInput.value.trim();
  renderVehiclesTable();
});

refreshBtn.addEventListener('click', loadVehicles);
addBtn.addEventListener('click', () => openVehicleForm(null));

async function bootstrap() {
  const user = await requireAuth();
  if (!user) return;
  initAppShell({ activeId: 'vehicles', user });

  state.writable = canWrite('vehicles');
  applyRoleBadge(document.getElementById('role-access-badge'), 'vehicles');
  if (state.writable) {
    addBtn.hidden = false;
  } else {
    document.getElementById('actions-col-header')?.remove();
  }

  await loadVehicles();
}

bootstrap();
