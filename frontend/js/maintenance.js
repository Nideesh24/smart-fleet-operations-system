/* ============================================================================
   STFOMS Fleet Maintenance Controller
   Purpose: Display and manage service jobs while reflecting active work in vehicle status.
   ============================================================================ */

import { maintenanceApi, vehiclesApi } from './api.js';
import { canWrite, requireAuth } from './auth.js';
import { enhanceTable } from './table-utils.js';
import {
  applyRoleBadge,
  clearAlert,
  createDrawer,
  escapeHtml,
  formatCurrency,
  formatDate,
  getBadgeClass,
  initAppShell,
  renderAlert,
  renderEmptyState,
  renderErrorState,
  renderTableSkeleton,
  showToast,
} from './ui.js';

const PRIORITIES = ['Low', 'Medium', 'High', 'Critical'];
const STATUSES = ['Scheduled', 'In Progress', 'Completed'];

const state = {
  records: [],
  vehicles: [],
  statusFilter: 'all',
  priorityFilter: 'all',
  writable: false,
};

const pageAlert = document.getElementById('page-alert');
const tableWrap = document.getElementById('maintenance-table-wrap');
const priorityFilter = document.getElementById('priority-filter');
const refreshBtn = document.getElementById('refresh-btn');
const addBtn = document.getElementById('add-maint-btn');
const filterTabs = document.querySelectorAll('[data-status]');
const maintModal = createDrawer('maint-modal');
const deleteModal = createDrawer('delete-modal');

function getTodayIso() {
  return new Date().toISOString().slice(0, 10);
}

function getFilteredRecords() {
  return state.records.filter((m) => {
    if (state.statusFilter !== 'all' && m.status !== state.statusFilter) return false;
    if (state.priorityFilter !== 'all' && m.priority !== state.priorityFilter) return false;
    return true;
  });
}

function renderMaintenanceTable() {
  document.getElementById('count-all').textContent = String(state.records.length);
  const rows = getFilteredRecords();

  if (!rows.length) {
    tableWrap.innerHTML = '';
    const box = document.createElement('div');
    tableWrap.appendChild(box);
    renderEmptyState(box, {
      title: 'No matching service logs',
      description: 'Adjust status or priority filters, or log a new maintenance job.',
    });
    return;
  }

  tableWrap.innerHTML = `
    <table class="data-table">
      <thead>
        <tr>
          <th>Job</th>
          <th>Vehicle</th>
          <th>Issue</th>
          <th>Priority</th>
          <th>Service / Completed</th>
          <th class="text-right">Cost</th>
          <th>Status</th>
          ${state.writable ? '<th class="text-right">Actions</th>' : ''}
        </tr>
      </thead>
      <tbody id="maintenance-tbody">
        ${rows
          .map((m) => {
            const vehicleStatusDisplay =
              m.vehicle_status === 'Active' ? 'Available' : m.vehicle_status;
            return `
              <tr>
                <td class="tabular-nums text-muted" style="font-weight: 500;">#${escapeHtml(m.maintenance_id)}</td>
                <td>
                  <div class="tabular-nums" style="font-weight: 600;">${escapeHtml(m.registration_no)}</div>
                  <div class="text-muted" style="font-size: 12px;">${escapeHtml(m.vehicle_type)} · ${escapeHtml(vehicleStatusDisplay)}</div>
                </td>
                <td>${escapeHtml(m.issue)}</td>
                <td><span class="badge ${getBadgeClass(m.priority)}">${escapeHtml(m.priority)}</span></td>
                <td class="tabular-nums" style="font-size: 12.5px;">
                  <div>Service: ${escapeHtml(formatDate(m.service_date))}</div>
                  ${m.completed_date ? `<div class="text-muted">Done: ${escapeHtml(formatDate(m.completed_date))}</div>` : ''}
                </td>
                <td class="text-right tabular-nums" style="font-weight: 500;">${escapeHtml(formatCurrency(m.cost))}</td>
                <td><span class="badge ${getBadgeClass(m.status)}">${escapeHtml(m.status)}</span></td>
                ${
                  state.writable
                    ? `<td class="text-right">
                         <div class="toolbar-group" style="justify-content: flex-end;">
                           ${
                             m.status !== 'Completed'
                               ? `<button type="button" class="btn btn-sm btn-primary" data-complete-id="${m.maintenance_id}">Mark Completed</button>`
                               : ''
                           }
                           <button type="button" class="btn btn-sm" data-edit-id="${m.maintenance_id}">Edit</button>
                           <button type="button" class="btn btn-sm btn-danger-outline" data-delete-id="${m.maintenance_id}">Delete</button>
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
    tableWrap.querySelectorAll('[data-complete-id]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const record = state.records.find((m) => m.maintenance_id === Number(btn.dataset.completeId));
        if (!record) return;
        clearAlert(pageAlert);
        btn.disabled = true;
        btn.innerHTML = '<span class="spinner"></span> Updating...';
        try {
          const serviceDate = String(record.service_date).slice(0, 10);
          const today = getTodayIso();
          const completedDate = today >= serviceDate ? today : serviceDate;
          const res = await maintenanceApi.update(record.maintenance_id, {
            vehicle_id: record.vehicle_id,
            issue: record.issue,
            priority: record.priority,
            service_date: serviceDate,
            completed_date: completedDate,
            cost: Number(record.cost),
            status: 'Completed',
          });
          const nextVehicleState =
            res.maintenance?.vehicle_status === 'Active' ? 'Available' : res.maintenance?.vehicle_status;
          showToast({
            type: 'success',
            title: 'Maintenance completed',
            message: `${record.registration_no} status synced to ${nextVehicleState}.`,
          });
          await loadData();
        } catch (err) {
          renderAlert(pageAlert, { type: 'danger', message: err?.message || 'Unable to complete maintenance job.' });
          btn.disabled = false;
          btn.textContent = 'Mark Completed';
        }
      });
    });

    tableWrap.querySelectorAll('[data-edit-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const record = state.records.find((m) => m.maintenance_id === Number(btn.dataset.editId));
        if (record) openMaintenanceForm(record);
      });
    });

    tableWrap.querySelectorAll('[data-delete-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const record = state.records.find((m) => m.maintenance_id === Number(btn.dataset.deleteId));
        if (record) openDeleteConfirm(record);
      });
    });
  }
}

function openMaintenanceForm(record = null) {
  const isEdit = Boolean(record);
  const defaultDate = (record?.service_date || getTodayIso()).slice(0, 10);
  const defaultCompleted = (record?.completed_date || '').slice(0, 10);

  maintModal.open({
    title: isEdit ? `Edit Service Log #${record.maintenance_id}` : 'Add Service Log',
    html: `
      <div id="maint-form-alert"></div>
      <form id="maint-form" class="form-stack">
        <div class="field">
          <label class="field-label" for="m-vehicle">Vehicle</label>
          <select id="m-vehicle" class="input" required>
            ${state.vehicles
              .map(
                (v) =>
                  `<option value="${v.vehicle_id}" ${record?.vehicle_id === v.vehicle_id ? 'selected' : ''}>
                    ${escapeHtml(v.registration_no)} · ${escapeHtml(v.type)} (${escapeHtml(v.status === 'Active' ? 'Available' : v.status)})
                  </option>`
              )
              .join('')}
          </select>
        </div>

        <div class="field">
          <label class="field-label" for="m-issue">Fault / Service Description</label>
          <input id="m-issue" class="input" required maxlength="255" placeholder="Brake caliper inspection and pad replacement" value="${escapeHtml(record?.issue || '')}">
        </div>

        <div class="form-grid-2">
          <div class="field">
            <label class="field-label" for="m-priority">Priority</label>
            <select id="m-priority" class="input" required>
              ${PRIORITIES.map((p) => `<option value="${p}" ${record?.priority === p ? 'selected' : ''}>${p}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label class="field-label" for="m-status">Status</label>
            <select id="m-status" class="input" required>
              ${STATUSES.map((s) => `<option value="${s}" ${(record?.status || 'In Progress') === s ? 'selected' : ''}>${s}</option>`).join('')}
            </select>
          </div>
        </div>

        <div class="form-grid-3">
          <div class="field">
            <label class="field-label" for="m-service-date">Service Date</label>
            <input id="m-service-date" type="date" class="input tabular-nums" required value="${escapeHtml(defaultDate)}">
          </div>
          <div class="field">
            <label class="field-label" for="m-completed-date">Completed Date</label>
            <input id="m-completed-date" type="date" class="input tabular-nums" value="${escapeHtml(defaultCompleted)}">
          </div>
          <div class="field">
            <label class="field-label" for="m-cost">Cost (INR)</label>
            <input id="m-cost" type="number" step="0.01" min="0" class="input tabular-nums" required value="${escapeHtml(record?.cost ?? '0.00')}">
          </div>
        </div>

        <div class="toolbar-group" style="justify-content: flex-end; margin-top: 8px;">
          <button type="submit" id="m-save-btn" class="btn btn-primary">${isEdit ? 'Save Changes' : 'Create Service Log'}</button>
        </div>
      </form>
    `,
  });

  const form = document.getElementById('maint-form');
  const alertEl = document.getElementById('maint-form-alert');
  const saveBtn = document.getElementById('m-save-btn');

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearAlert(alertEl);
    const payload = {
      vehicle_id: Number(document.getElementById('m-vehicle').value),
      issue: document.getElementById('m-issue').value.trim(),
      priority: document.getElementById('m-priority').value,
      status: document.getElementById('m-status').value,
      service_date: document.getElementById('m-service-date').value,
      completed_date: document.getElementById('m-completed-date').value || null,
      cost: Number(document.getElementById('m-cost').value),
    };

    saveBtn.disabled = true;
    saveBtn.innerHTML = '<span class="spinner"></span> Saving...';
    try {
      if (isEdit) {
        await maintenanceApi.update(record.maintenance_id, payload);
        showToast({ type: 'success', title: 'Service log updated', message: 'Maintenance record and vehicle status synced.' });
      } else {
        await maintenanceApi.create(payload);
        showToast({ type: 'success', title: 'Service log created', message: 'Maintenance job logged and vehicle status synced.' });
      }
      maintModal.close();
      await loadData();
    } catch (err) {
      renderAlert(alertEl, { type: 'danger', message: err?.message || 'Unable to save maintenance log.' });
    } finally {
      saveBtn.disabled = false;
      saveBtn.textContent = isEdit ? 'Save Changes' : 'Create Service Log';
    }
  });
}

function openDeleteConfirm(record) {
  deleteModal.open({
    title: `Delete Service Log #${record.maintenance_id}`,
    html: `
      <div id="delete-modal-alert"></div>
      <p style="font-size: 13.5px; color: var(--text-secondary);">
        Delete maintenance record <strong>#${escapeHtml(record.maintenance_id)}</strong> for <strong>${escapeHtml(record.registration_no)}</strong>?
        If no other active maintenance remains, the vehicle status will automatically restore to Available.
      </p>
      <div class="toolbar-group" style="justify-content: flex-end;">
        <button type="button" class="btn btn-sm" id="cancel-del-btn">Cancel</button>
        <button type="button" class="btn btn-sm btn-danger-outline" id="confirm-del-btn">Delete Log</button>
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
      await maintenanceApi.remove(record.maintenance_id);
      deleteModal.close();
      showToast({ type: 'success', title: 'Service log deleted', message: `Record #${record.maintenance_id} removed.` });
      await loadData();
    } catch (err) {
      renderAlert(modalAlert, { type: 'danger', message: err?.message || 'Unable to delete record.' });
      confirmBtn.disabled = false;
      confirmBtn.textContent = 'Delete Log';
    }
  });
}

async function loadData() {
  clearAlert(pageAlert);
  const tbody = document.getElementById('maintenance-tbody');
  if (tbody) renderTableSkeleton(tbody, state.writable ? 8 : 7, 5);

  try {
    const [maintRes, vehiclesRes] = await Promise.all([
      maintenanceApi.list(),
      vehiclesApi.list(),
    ]);
    state.records = maintRes.maintenance || [];
    state.vehicles = vehiclesRes.vehicles || [];
    renderMaintenanceTable();
  } catch (err) {
    const msg = err?.message || 'Unable to load maintenance records.';
    renderAlert(pageAlert, { type: 'danger', message: msg });
    renderErrorState(tableWrap, { title: 'Failed to load maintenance logs', message: msg, onRetry: loadData });
  }
}

filterTabs.forEach((tab) => {
  tab.addEventListener('click', () => {
    state.statusFilter = tab.dataset.status || 'all';
    filterTabs.forEach((t) => t.classList.toggle('is-active', t === tab));
    renderMaintenanceTable();
  });
});

priorityFilter.addEventListener('change', () => {
  state.priorityFilter = priorityFilter.value;
  renderMaintenanceTable();
});

refreshBtn.addEventListener('click', loadData);
addBtn.addEventListener('click', () => openMaintenanceForm(null));

async function bootstrap() {
  const user = await requireAuth();
  if (!user) return;
  initAppShell({ activeId: 'maintenance', user });

  state.writable = canWrite('maintenance');
  applyRoleBadge(document.getElementById('role-access-badge'), 'maintenance');
  if (state.writable) {
    addBtn.hidden = false;
  } else {
    document.getElementById('actions-col-header')?.remove();
  }

  await loadData();
}

bootstrap();
