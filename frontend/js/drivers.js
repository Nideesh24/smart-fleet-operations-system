/* ============================================================================
   STFOMS Driver Roster Controller
   Purpose: Load, filter, display, and manage driver records and licence dates.
   ============================================================================ */

import { driversApi } from './api.js';
import { canWrite, requireAuth } from './auth.js';
import { enhanceTable } from './table-utils.js';
import {
  applyRoleBadge,
  clearAlert,
  createDrawer,
  escapeHtml,
  formatDate,
  formatNumber,
  getBadgeClass,
  initAppShell,
  renderAlert,
  renderEmptyState,
  renderErrorState,
  renderTableSkeleton,
  showToast,
} from './ui.js';

const AVAILABILITIES = ['Available', 'On Trip', 'Off Duty', 'Suspended'];

const state = {
  drivers: [],
  availabilityFilter: 'all',
  searchTerm: '',
  writable: false,
};

const pageAlert = document.getElementById('page-alert');
const tableWrap = document.getElementById('drivers-table-wrap');
const searchInput = document.getElementById('driver-search');
const refreshBtn = document.getElementById('refresh-btn');
const addBtn = document.getElementById('add-driver-btn');
const filterTabs = document.querySelectorAll('[data-availability]');
const driverModal = createDrawer('driver-modal');
const deleteModal = createDrawer('delete-modal');

function formatBadgeNo(driverId) {
  return `DRV-${String(driverId).padStart(3, '0')}`;
}

function getFilteredDrivers() {
  return state.drivers.filter((d) => {
    if (state.availabilityFilter !== 'all' && d.availability !== state.availabilityFilter) {
      return false;
    }
    if (state.searchTerm) {
      const q = state.searchTerm.toLowerCase();
      const hay = `${formatBadgeNo(d.driver_id)} ${d.name} ${d.licence_no} ${d.phone} ${d.email || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

function renderDriversTable() {
  document.getElementById('count-all').textContent = String(state.drivers.length);
  const rows = getFilteredDrivers();

  if (!rows.length) {
    tableWrap.innerHTML = '';
    const box = document.createElement('div');
    tableWrap.appendChild(box);
    renderEmptyState(box, {
      title: 'No matching drivers',
      description: 'Adjust availability filter or search terms, or add a new driver.',
    });
    return;
  }

  tableWrap.innerHTML = `
    <table class="data-table">
      <thead>
        <tr>
          <th>Badge ID</th>
          <th>Driver</th>
          <th>Licence No</th>
          <th>Phone</th>
          <th>Licence Expiry</th>
          <th>Availability</th>
          <th class="text-right">Active Trips</th>
          ${state.writable ? '<th class="text-right">Actions</th>' : ''}
        </tr>
      </thead>
      <tbody id="drivers-tbody">
        ${rows
          .map(
            (d) => `
          <tr>
            <td class="tabular-nums text-muted" style="font-weight: 500;">${escapeHtml(formatBadgeNo(d.driver_id))}</td>
            <td>
              <div style="font-weight: 500;">${escapeHtml(d.name)}</div>
              ${d.email ? `<div class="text-muted" style="font-size: 12px;">${escapeHtml(d.email)}</div>` : ''}
            </td>
            <td class="tabular-nums">${escapeHtml(d.licence_no)}</td>
            <td class="tabular-nums">${escapeHtml(d.phone)}</td>
            <td class="tabular-nums">
              ${escapeHtml(formatDate(d.licence_expiry))}
              <span class="badge ${getBadgeClass(d.licence_status)}">${escapeHtml(d.licence_status)}</span>
            </td>
            <td><span class="badge ${getBadgeClass(d.availability)}">${escapeHtml(d.availability)}</span></td>
            <td class="text-right tabular-nums" style="font-weight: 500;">${escapeHtml(formatNumber(d.active_trip_count || 0))}</td>
            ${
              state.writable
                ? `<td class="text-right">
                     <div class="toolbar-group" style="justify-content: flex-end;">
                       <button type="button" class="btn btn-sm" data-edit-id="${d.driver_id}">Edit</button>
                       <button type="button" class="btn btn-sm btn-danger-outline" data-delete-id="${d.driver_id}">Delete</button>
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
    tableWrap.querySelectorAll('[data-edit-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const driver = state.drivers.find((d) => d.driver_id === Number(btn.dataset.editId));
        if (driver) openDriverForm(driver);
      });
    });

    tableWrap.querySelectorAll('[data-delete-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const driver = state.drivers.find((d) => d.driver_id === Number(btn.dataset.deleteId));
        if (driver) openDeleteConfirm(driver);
      });
    });
  }
}

function openDriverForm(driver = null) {
  const isEdit = Boolean(driver);
  driverModal.open({
    title: isEdit ? `Edit ${driver.name}` : 'Add Driver',
    html: `
      <div id="driver-form-alert"></div>
      <form id="driver-form" class="form-stack">
        <div class="field">
          <label class="field-label" for="d-name">Full Name</label>
          <input id="d-name" class="input" required maxlength="100" placeholder="Suresh Gowda" value="${escapeHtml(driver?.name || '')}">
        </div>
        <div class="form-grid-2">
          <div class="field">
            <label class="field-label" for="d-phone">Phone</label>
            <input id="d-phone" class="input tabular-nums" required maxlength="20" placeholder="+91-98450-11009" value="${escapeHtml(driver?.phone || '')}">
          </div>
          <div class="field">
            <label class="field-label" for="d-email">Email (Optional)</label>
            <input id="d-email" type="email" class="input" maxlength="150" placeholder="driver@stfoms.local" value="${escapeHtml(driver?.email || '')}">
          </div>
        </div>
        <div class="form-grid-2">
          <div class="field">
            <label class="field-label" for="d-licence">Licence Number</label>
            <input id="d-licence" class="input tabular-nums" required maxlength="40" placeholder="KA01-2021-004121" value="${escapeHtml(driver?.licence_no || '')}">
          </div>
          <div class="field">
            <label class="field-label" for="d-expiry">Licence Expiry</label>
            <input id="d-expiry" type="date" class="input tabular-nums" required value="${escapeHtml((driver?.licence_expiry || '').slice(0, 10))}">
          </div>
        </div>
        <div class="field">
          <label class="field-label" for="d-avail">Availability</label>
          <select id="d-avail" class="input" required>
            ${AVAILABILITIES.map((a) => `<option value="${a}" ${driver?.availability === a ? 'selected' : ''}>${a}</option>`).join('')}
          </select>
        </div>
        <div class="toolbar-group" style="justify-content: flex-end; margin-top: 8px;">
          <button type="submit" id="d-save-btn" class="btn btn-primary">${isEdit ? 'Save Changes' : 'Create Driver'}</button>
        </div>
      </form>
    `,
  });

  const form = document.getElementById('driver-form');
  const alertEl = document.getElementById('driver-form-alert');
  const saveBtn = document.getElementById('d-save-btn');

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearAlert(alertEl);
    const payload = {
      name: document.getElementById('d-name').value.trim(),
      phone: document.getElementById('d-phone').value.trim(),
      email: document.getElementById('d-email').value.trim() || null,
      licence_no: document.getElementById('d-licence').value.trim(),
      licence_expiry: document.getElementById('d-expiry').value,
      availability: document.getElementById('d-avail').value,
    };

    saveBtn.disabled = true;
    saveBtn.innerHTML = '<span class="spinner"></span> Saving...';
    try {
      if (isEdit) {
        await driversApi.update(driver.driver_id, payload);
        showToast({ type: 'success', title: 'Driver updated', message: `${payload.name} saved.` });
      } else {
        await driversApi.create(payload);
        showToast({ type: 'success', title: 'Driver added', message: `${payload.name} added to roster.` });
      }
      driverModal.close();
      await loadDrivers();
    } catch (err) {
      renderAlert(alertEl, { type: 'danger', message: err?.message || 'Unable to save driver.' });
    } finally {
      saveBtn.disabled = false;
      saveBtn.textContent = isEdit ? 'Save Changes' : 'Create Driver';
    }
  });
}

function openDeleteConfirm(driver) {
  deleteModal.open({
    title: `Delete ${driver.name}`,
    html: `
      <div id="delete-modal-alert"></div>
      <p style="font-size: 13.5px; color: var(--text-secondary);">
        Remove <strong>${escapeHtml(driver.name)}</strong> (${escapeHtml(driver.licence_no)}) from the roster?
        Drivers assigned to existing trips cannot be deleted.
      </p>
      <div class="toolbar-group" style="justify-content: flex-end;">
        <button type="button" class="btn btn-sm" id="cancel-del-btn">Cancel</button>
        <button type="button" class="btn btn-sm btn-danger-outline" id="confirm-del-btn">Delete Driver</button>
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
      await driversApi.remove(driver.driver_id);
      deleteModal.close();
      showToast({ type: 'success', title: 'Driver deleted', message: `${driver.name} removed.` });
      await loadDrivers();
    } catch (err) {
      renderAlert(modalAlert, { type: 'danger', message: err?.message || 'Unable to delete driver.' });
      confirmBtn.disabled = false;
      confirmBtn.textContent = 'Delete Driver';
    }
  });
}

async function loadDrivers() {
  clearAlert(pageAlert);
  const tbody = document.getElementById('drivers-tbody');
  if (tbody) renderTableSkeleton(tbody, state.writable ? 8 : 7, 5);

  try {
    const res = await driversApi.list();
    state.drivers = res.drivers || [];
    renderDriversTable();
  } catch (err) {
    const msg = err?.message || 'Unable to load drivers.';
    renderAlert(pageAlert, { type: 'danger', message: msg });
    renderErrorState(tableWrap, { title: 'Failed to load drivers', message: msg, onRetry: loadDrivers });
  }
}

filterTabs.forEach((tab) => {
  tab.addEventListener('click', () => {
    state.availabilityFilter = tab.dataset.availability || 'all';
    filterTabs.forEach((t) => t.classList.toggle('is-active', t === tab));
    renderDriversTable();
  });
});

searchInput.addEventListener('input', () => {
  state.searchTerm = searchInput.value.trim();
  renderDriversTable();
});

refreshBtn.addEventListener('click', loadDrivers);
addBtn.addEventListener('click', () => openDriverForm(null));

async function bootstrap() {
  const user = await requireAuth();
  if (!user) return;
  initAppShell({ activeId: 'drivers', user });

  state.writable = canWrite('drivers');
  applyRoleBadge(document.getElementById('role-access-badge'), 'drivers');
  if (state.writable) {
    addBtn.hidden = false;
  } else {
    document.getElementById('actions-col-header')?.remove();
  }

  await loadDrivers();
}

bootstrap();
