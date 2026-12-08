/* ============================================================================
   STFOMS Routes & Ordered Stops Controller
   Purpose: Display route corridors and manage their ordered stop lists.
   ============================================================================ */

import { routesApi } from './api.js';
import { canWrite, requireAuth } from './auth.js';
import { enhanceTable } from './table-utils.js';
import {
  applyRoleBadge,
  clearAlert,
  createDrawer,
  escapeHtml,
  formatNumber,
  getBadgeClass,
  initAppShell,
  renderAlert,
  renderEmptyState,
  renderErrorState,
  renderTableSkeleton,
  showToast,
} from './ui.js';

const state = {
  routes: [],
  expandedRouteIds: new Set(),
  statusFilter: 'all',
  searchTerm: '',
  writable: false,
};

const pageAlert = document.getElementById('page-alert');
const tableWrap = document.getElementById('routes-table-wrap');
const searchInput = document.getElementById('route-search');
const refreshBtn = document.getElementById('refresh-btn');
const addBtn = document.getElementById('add-route-btn');
const filterTabs = document.querySelectorAll('[data-status]');
const routeDrawer = createDrawer('route-drawer');
const deleteModal = createDrawer('delete-modal');

function formatDuration(mins) {
  const m = Number(mins || 0);
  const h = Math.floor(m / 60);
  const rem = m % 60;
  return h > 0 ? `${h}h ${rem}m` : `${rem}m`;
}

function getFilteredRoutes() {
  return state.routes.filter((r) => {
    if (state.statusFilter !== 'all' && r.status !== state.statusFilter) {
      return false;
    }
    if (state.searchTerm) {
      const q = state.searchTerm.toLowerCase();
      const hay = `${r.route_code} ${r.origin} ${r.destination}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

function renderRoutesTable() {
  document.getElementById('count-all').textContent = String(state.routes.length);
  const rows = getFilteredRoutes();

  if (!rows.length) {
    tableWrap.innerHTML = '';
    const box = document.createElement('div');
    tableWrap.appendChild(box);
    renderEmptyState(box, {
      title: 'No matching routes',
      description: 'Adjust your filters or add a new route corridor.',
    });
    return;
  }

  tableWrap.innerHTML = `
    <table class="data-table">
      <thead>
        <tr>
          <th>Code</th>
          <th>Corridor</th>
          <th class="text-right">Distance</th>
          <th class="text-right">Est. Duration</th>
          <th class="text-right">Stops</th>
          <th>Status</th>
          <th class="text-right">Actions</th>
        </tr>
      </thead>
      <tbody id="routes-tbody">
        ${rows
          .map((r) => {
            const expanded = state.expandedRouteIds.has(r.route_id);
            const stops = r.stops || [];
            return `
              <tr>
                <td class="tabular-nums" style="font-weight: 600;">${escapeHtml(r.route_code)}</td>
                <td style="font-weight: 500;">${escapeHtml(r.origin)} → ${escapeHtml(r.destination)}</td>
                <td class="text-right tabular-nums">${escapeHtml(formatNumber(r.distance_km))} km</td>
                <td class="text-right tabular-nums">${escapeHtml(formatDuration(r.estimated_duration_mins))}</td>
                <td class="text-right tabular-nums">${escapeHtml(stops.length)}</td>
                <td><span class="badge ${getBadgeClass(r.status)}">${escapeHtml(r.status)}</span></td>
                <td class="text-right">
                  <div class="toolbar-group" style="justify-content: flex-end;">
                    <button type="button" class="btn btn-sm" data-toggle-id="${r.route_id}">
                      ${expanded ? 'Hide Stops' : 'View Stops'}
                    </button>
                    ${
                      state.writable
                        ? `<button type="button" class="btn btn-sm" data-edit-id="${r.route_id}">Edit</button>
                           <button type="button" class="btn btn-sm btn-danger-outline" data-delete-id="${r.route_id}">Delete</button>`
                        : ''
                    }
                  </div>
                </td>
              </tr>
              ${
                expanded
                  ? `<tr>
                       <td colspan="7" style="padding: 0;">
                         <div class="stops-list">
                           <div style="font-size: 12px; font-weight: 600; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.04em;">
                             Ordered Stops (${stops.length})
                           </div>
                           ${
                             stops.length
                               ? stops
                                   .map(
                                     (s) => `
                                   <div class="stop-row">
                                     <span><span class="tabular-nums text-muted">#${escapeHtml(s.stop_order)}</span> &nbsp;<strong>${escapeHtml(s.stop_name)}</strong></span>
                                     <span class="tabular-nums text-muted">+${escapeHtml(s.offset_minutes)} mins</span>
                                   </div>
                                 `
                                   )
                                   .join('')
                               : '<div class="text-muted" style="font-size: 13px;">No intermediate stops configured.</div>'
                           }
                         </div>
                       </td>
                     </tr>`
                  : ''
              }
            `;
          })
          .join('')}
      </tbody>
    </table>
  `;
  enhanceTable(tableWrap.querySelector('table.data-table'));

  tableWrap.querySelectorAll('[data-toggle-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = Number(btn.dataset.toggleId);
      if (state.expandedRouteIds.has(id)) {
        state.expandedRouteIds.delete(id);
      } else {
        state.expandedRouteIds.add(id);
      }
      renderRoutesTable();
    });
  });

  if (state.writable) {
    tableWrap.querySelectorAll('[data-edit-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const route = state.routes.find((r) => r.route_id === Number(btn.dataset.editId));
        if (route) openRouteForm(route);
      });
    });

    tableWrap.querySelectorAll('[data-delete-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const route = state.routes.find((r) => r.route_id === Number(btn.dataset.deleteId));
        if (route) openDeleteConfirm(route);
      });
    });
  }
}

function createStopRowEl(stop = {}) {
  const row = document.createElement('div');
  row.className = 'stop-builder-row';
  row.innerHTML = `
    <input type="number" min="1" max="500" class="input tabular-nums" data-stop-order placeholder="Order" required value="${escapeHtml(stop.stop_order ?? '')}">
    <input type="text" maxlength="100" class="input" data-stop-name placeholder="Stop name" required value="${escapeHtml(stop.stop_name || '')}">
    <input type="number" min="0" max="10000" class="input tabular-nums" data-stop-offset placeholder="Offset (m)" required value="${escapeHtml(stop.offset_minutes ?? 0)}">
    <button type="button" class="btn btn-sm btn-danger-outline" data-remove-stop aria-label="Remove stop">Remove</button>
  `;
  row.querySelector('[data-remove-stop]').addEventListener('click', () => {
    row.remove();
  });
  return row;
}

function openRouteForm(route = null) {
  const isEdit = Boolean(route);
  const initialStops = route?.stops?.length
    ? route.stops
    : [
        { stop_order: 1, stop_name: '', offset_minutes: 0 },
        { stop_order: 2, stop_name: '', offset_minutes: 60 },
      ];

  routeDrawer.open({
    title: isEdit ? `Edit ${route.route_code}` : 'Create Route',
    html: `
      <div id="route-form-alert"></div>
      <form id="route-form" class="form-stack">
        <div class="form-grid-2">
          <div class="field">
            <label class="field-label" for="r-code">Route Code</label>
            <input id="r-code" class="input tabular-nums" required maxlength="20" placeholder="RT-107" value="${escapeHtml(route?.route_code || '')}">
          </div>
          <div class="field">
            <label class="field-label" for="r-status">Status</label>
            <select id="r-status" class="input" required>
              <option value="Active" ${route?.status === 'Active' ? 'selected' : ''}>Active</option>
              <option value="Inactive" ${route?.status === 'Inactive' ? 'selected' : ''}>Inactive</option>
            </select>
          </div>
        </div>
        <div class="form-grid-2">
          <div class="field">
            <label class="field-label" for="r-origin">Origin</label>
            <input id="r-origin" class="input" required maxlength="100" placeholder="Bengaluru" value="${escapeHtml(route?.origin || '')}">
          </div>
          <div class="field">
            <label class="field-label" for="r-dest">Destination</label>
            <input id="r-dest" class="input" required maxlength="100" placeholder="Coimbatore" value="${escapeHtml(route?.destination || '')}">
          </div>
        </div>
        <div class="form-grid-2">
          <div class="field">
            <label class="field-label" for="r-dist">Distance (km)</label>
            <input id="r-dist" type="number" step="0.01" min="0.1" class="input tabular-nums" required value="${escapeHtml(route?.distance_km ?? '')}">
          </div>
          <div class="field">
            <label class="field-label" for="r-dur">Est. Duration (mins)</label>
            <input id="r-dur" type="number" min="1" class="input tabular-nums" required value="${escapeHtml(route?.estimated_duration_mins ?? '')}">
          </div>
        </div>

        <div class="field" style="border-top: 1px solid var(--border-hairline); padding-top: 14px;">
          <div class="toolbar">
            <span class="field-label">Ordered Stops (Order · Name · Offset mins)</span>
            <button type="button" id="add-stop-row-btn" class="btn btn-sm">+ Add Stop</button>
          </div>
          <div id="stops-builder" class="form-stack" style="gap: 8px; margin-top: 6px;"></div>
        </div>

        <div class="toolbar-group" style="justify-content: flex-end; margin-top: 8px;">
          <button type="submit" id="r-save-btn" class="btn btn-primary">${isEdit ? 'Save Route & Stops' : 'Create Route'}</button>
        </div>
      </form>
    `,
  });

  const stopsBuilder = document.getElementById('stops-builder');
  initialStops.forEach((s) => stopsBuilder.appendChild(createStopRowEl(s)));

  document.getElementById('add-stop-row-btn').addEventListener('click', () => {
    const nextOrder = stopsBuilder.children.length + 1;
    stopsBuilder.appendChild(createStopRowEl({ stop_order: nextOrder, stop_name: '', offset_minutes: 0 }));
  });

  const form = document.getElementById('route-form');
  const alertEl = document.getElementById('route-form-alert');
  const saveBtn = document.getElementById('r-save-btn');

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearAlert(alertEl);

    const stops = Array.from(stopsBuilder.querySelectorAll('.stop-builder-row')).map((row) => ({
      stop_order: Number(row.querySelector('[data-stop-order]').value),
      stop_name: row.querySelector('[data-stop-name]').value.trim(),
      offset_minutes: Number(row.querySelector('[data-stop-offset]').value),
    }));

    const payload = {
      route_code: document.getElementById('r-code').value.trim(),
      origin: document.getElementById('r-origin').value.trim(),
      destination: document.getElementById('r-dest').value.trim(),
      distance_km: Number(document.getElementById('r-dist').value),
      estimated_duration_mins: Number(document.getElementById('r-dur').value),
      status: document.getElementById('r-status').value,
      stops,
    };

    saveBtn.disabled = true;
    saveBtn.innerHTML = '<span class="spinner"></span> Saving...';
    try {
      if (isEdit) {
        await routesApi.update(route.route_id, payload);
        showToast({ type: 'success', title: 'Route updated', message: `${payload.route_code} saved.` });
      } else {
        await routesApi.create(payload);
        showToast({ type: 'success', title: 'Route created', message: `${payload.route_code} added.` });
      }
      routeDrawer.close();
      await loadRoutes();
    } catch (err) {
      renderAlert(alertEl, { type: 'danger', message: err?.message || 'Unable to save route.' });
    } finally {
      saveBtn.disabled = false;
      saveBtn.textContent = isEdit ? 'Save Route & Stops' : 'Create Route';
    }
  });
}

function openDeleteConfirm(route) {
  deleteModal.open({
    title: `Delete ${route.route_code}`,
    html: `
      <div id="delete-modal-alert"></div>
      <p style="font-size: 13.5px; color: var(--text-secondary);">
        Delete route <strong>${escapeHtml(route.route_code)}</strong> (${escapeHtml(route.origin)} → ${escapeHtml(route.destination)})?
        Routes with scheduled trips cannot be deleted.
      </p>
      <div class="toolbar-group" style="justify-content: flex-end;">
        <button type="button" class="btn btn-sm" id="cancel-del-btn">Cancel</button>
        <button type="button" class="btn btn-sm btn-danger-outline" id="confirm-del-btn">Delete Route</button>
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
      await routesApi.remove(route.route_id);
      deleteModal.close();
      showToast({ type: 'success', title: 'Route deleted', message: `${route.route_code} removed.` });
      await loadRoutes();
    } catch (err) {
      renderAlert(modalAlert, { type: 'danger', message: err?.message || 'Unable to delete route.' });
      confirmBtn.disabled = false;
      confirmBtn.textContent = 'Delete Route';
    }
  });
}

async function loadRoutes() {
  clearAlert(pageAlert);
  const tbody = document.getElementById('routes-tbody');
  if (tbody) renderTableSkeleton(tbody, 7, 5);

  try {
    const res = await routesApi.list();
    state.routes = res.routes || [];
    renderRoutesTable();
  } catch (err) {
    const msg = err?.message || 'Unable to load routes.';
    renderAlert(pageAlert, { type: 'danger', message: msg });
    renderErrorState(tableWrap, { title: 'Failed to load routes', message: msg, onRetry: loadRoutes });
  }
}

filterTabs.forEach((tab) => {
  tab.addEventListener('click', () => {
    state.statusFilter = tab.dataset.status || 'all';
    filterTabs.forEach((t) => t.classList.toggle('is-active', t === tab));
    renderRoutesTable();
  });
});

searchInput.addEventListener('input', () => {
  state.searchTerm = searchInput.value.trim();
  renderRoutesTable();
});

refreshBtn.addEventListener('click', loadRoutes);
addBtn.addEventListener('click', () => openRouteForm(null));

async function bootstrap() {
  const user = await requireAuth();
  if (!user) return;
  initAppShell({ activeId: 'routes', user });

  state.writable = canWrite('routes');
  applyRoleBadge(document.getElementById('role-access-badge'), 'routes');
  if (state.writable) {
    addBtn.hidden = false;
  }

  await loadRoutes();
}

bootstrap();
