/* ============================================================================
   STFOMS Passenger Bookings & Interactive Seat Map Controller
   Purpose: Manage passenger bookings, seat selection, cancellation, and trip revenue display.
   ============================================================================ */

import { bookingsApi, tripsApi } from './api.js';
import { canWrite, requireAuth } from './auth.js';
import { enhanceTable } from './table-utils.js';
import {
  applyRoleBadge,
  clearAlert,
  createDrawer,
  escapeHtml,
  formatCurrency,
  formatDateTime,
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
  trips: [],
  passengers: [],
  bookings: [],
  selectedTripId: null,
  seatData: null,
  selectedSeatNo: null,
  statusFilter: 'all',
  searchTerm: '',
  writable: false,
};

const pageAlert = document.getElementById('page-alert');
const tripSelect = document.getElementById('booking-trip-select');
const seatMapContainer = document.getElementById('seat-map-container');
const seatMapSubtitle = document.getElementById('seat-map-subtitle');
const bookingForm = document.getElementById('booking-form');
const bookingFormAlert = document.getElementById('booking-form-alert');
const seatInput = document.getElementById('b-seat');
const paymentSelect = document.getElementById('b-payment');
const passengerLookup = document.getElementById('b-existing-passenger');
const nameInput = document.getElementById('b-name');
const phoneInput = document.getElementById('b-phone');
const emailInput = document.getElementById('b-email');
const fareDisplay = document.getElementById('b-fare-display');
const submitBtn = document.getElementById('b-submit-btn');
const tableWrap = document.getElementById('bookings-table-wrap');
const searchInput = document.getElementById('booking-search');
const refreshBtn = document.getElementById('refresh-btn');
const filterTabs = document.querySelectorAll('[data-status]');
const cancelModal = createDrawer('cancel-modal');

function updateTripRevenueStrip(seatData) {
  if (!seatData || !seatData.trip) {
    document.getElementById('strip-occupancy').textContent = '—';
    document.getElementById('strip-vehicle').textContent = 'No trip selected';
    document.getElementById('strip-confirmed').textContent = '—';
    document.getElementById('strip-refunds').textContent = '—';
    document.getElementById('strip-net').textContent = '—';
    document.getElementById('strip-gross').textContent = 'Confirmed minus refunds';
    fareDisplay.textContent = '₹0.00';
    return;
  }

  const { trip, occupied_seats, revenue } = seatData;
  const booked = occupied_seats.length;
  const cap = Number(trip.capacity || 0);
  document.getElementById('strip-occupancy').textContent = `${booked} / ${cap}`;
  document.getElementById('strip-vehicle').textContent = `${trip.registration_no} · ${trip.route_code} (${trip.status})`;
  document.getElementById('strip-confirmed').textContent = formatNumber(revenue.confirmed_bookings);
  document.getElementById('strip-refunds').textContent = formatCurrency(revenue.total_refunds);
  document.getElementById('strip-net').textContent = formatCurrency(revenue.net_revenue);
  document.getElementById('strip-gross').textContent = `Gross ${formatCurrency(revenue.gross_amount)}`;
  fareDisplay.textContent = formatCurrency(trip.fare);
}

// Render one button per seat; confirmed seats are disabled and the four-seat rows get an aisle.
function renderSeatMap() {
  if (!state.seatData || !state.seatData.trip) {
    renderEmptyState(seatMapContainer, {
      title: 'No trip selected',
      description: 'Choose a trip above to view seat availability.',
    });
    return;
  }

  const { trip, occupied_seats, seat_details } = state.seatData;
  const capacity = Number(trip.capacity || 0);
  const occupiedMap = new Map(seat_details.map((s) => [Number(s.seat_no), s]));

  seatMapSubtitle.textContent = `${trip.route_code}: ${trip.origin} → ${trip.destination} · ${formatDateTime(trip.departure)}`;

  const grid = document.createElement('div');
  grid.className = 'seat-map-grid';

  for (let seat = 1; seat <= capacity; seat++) {
    // Add center aisle spacer after every 2nd seat in a 4-seat row
    if ((seat - 1) % 4 === 2) {
      const aisle = document.createElement('div');
      aisle.className = 'seat-aisle';
      aisle.setAttribute('aria-hidden', 'true');
      grid.appendChild(aisle);
    }

    const detail = occupiedMap.get(seat);
    const isBooked = occupied_seats.includes(seat);
    const isSelected = state.selectedSeatNo === seat && !isBooked;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `seat-btn${isBooked ? ' is-booked' : ''}${isSelected ? ' is-selected' : ''}`;
    btn.textContent = String(seat).padStart(2, '0');
    btn.disabled = isBooked || !state.writable;
    btn.title = isBooked
      ? `Seat ${seat} — Booked (${detail?.passenger_name || 'Occupied'})`
      : `Select seat ${seat}`;
    btn.setAttribute('aria-label', btn.title);

    if (!isBooked && state.writable) {
      btn.addEventListener('click', () => {
        state.selectedSeatNo = seat;
        seatInput.value = String(seat);
        renderSeatMap();
      });
    }

    grid.appendChild(btn);
  }

  seatMapContainer.innerHTML = '';
  seatMapContainer.appendChild(grid);
}

async function loadTripSeats(tripId) {
  state.selectedTripId = tripId;
  state.selectedSeatNo = null;
  seatInput.value = '';
  if (!tripId) {
    state.seatData = null;
    updateTripRevenueStrip(null);
    renderSeatMap();
    return;
  }

  seatMapContainer.innerHTML = '<div class="state-box"><span class="spinner"></span><p class="state-desc">Loading seat map...</p></div>';
  try {
    state.seatData = await bookingsApi.tripSeats(tripId);
    updateTripRevenueStrip(state.seatData);
    renderSeatMap();
  } catch (err) {
    renderErrorState(seatMapContainer, {
      title: 'Seat map error',
      message: err?.message || 'Unable to fetch seats.',
      onRetry: () => loadTripSeats(tripId),
    });
  }
}

function getFilteredBookings() {
  return state.bookings.filter((b) => {
    if (state.statusFilter !== 'all' && b.status !== state.statusFilter) return false;
    if (state.searchTerm) {
      const q = state.searchTerm.toLowerCase();
      const hay = `${b.booking_id} ${b.passenger_name} ${b.passenger_phone} ${b.route_code} ${b.registration_no}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

function renderBookingsTable() {
  document.getElementById('count-all').textContent = String(state.bookings.length);
  const rows = getFilteredBookings();

  if (!rows.length) {
    tableWrap.innerHTML = '';
    const box = document.createElement('div');
    tableWrap.appendChild(box);
    renderEmptyState(box, {
      title: 'No matching bookings',
      description: 'Adjust your status filter or create a new passenger booking.',
    });
    return;
  }

  tableWrap.innerHTML = `
    <table class="data-table">
      <thead>
        <tr>
          <th>Booking</th>
          <th>Passenger</th>
          <th>Trip / Route</th>
          <th class="text-right">Seat</th>
          <th class="text-right">Amount</th>
          <th class="text-right">Refund</th>
          <th>Payment</th>
          <th>Status</th>
          ${state.writable ? '<th class="text-right">Actions</th>' : ''}
        </tr>
      </thead>
      <tbody id="bookings-tbody">
        ${rows
          .map(
            (b) => `
          <tr>
            <td class="tabular-nums text-muted" style="font-weight: 500;">#${escapeHtml(b.booking_id)}</td>
            <td>
              <div style="font-weight: 500;">${escapeHtml(b.passenger_name)}</div>
              <div class="text-muted tabular-nums" style="font-size: 12px;">${escapeHtml(b.passenger_phone)}</div>
            </td>
            <td>
              <div class="tabular-nums" style="font-weight: 500;">${escapeHtml(b.route_code)} · ${escapeHtml(b.registration_no)}</div>
              <div class="text-muted tabular-nums" style="font-size: 12px;">${escapeHtml(formatDateTime(b.departure))}</div>
            </td>
            <td class="text-right tabular-nums" style="font-weight: 600;">#${escapeHtml(b.seat_no)}</td>
            <td class="text-right tabular-nums">${escapeHtml(formatCurrency(b.amount))}</td>
            <td class="text-right tabular-nums text-muted">${escapeHtml(formatCurrency(b.refund_amount))}</td>
            <td><span class="badge ${getBadgeClass(b.payment_status)}">${escapeHtml(b.payment_status)}</span></td>
            <td><span class="badge ${getBadgeClass(b.status)}">${escapeHtml(b.status)}</span></td>
            ${
              state.writable
                ? `<td class="text-right">
                     ${
                       b.status === 'Confirmed'
                         ? `<button type="button" class="btn btn-sm btn-danger-outline" data-cancel-id="${b.booking_id}">Cancel / Refund</button>`
                         : '<span class="text-muted" style="font-size: 12px;">Closed</span>'
                     }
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
    tableWrap.querySelectorAll('[data-cancel-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const booking = state.bookings.find((b) => b.booking_id === Number(btn.dataset.cancelId));
        if (booking) openCancelModal(booking);
      });
    });
  }
}

function openCancelModal(booking) {
  const maxAmount = Number(booking.amount || 0);
  const isPending = booking.payment_status === 'Pending';

  cancelModal.open({
    title: `Cancel Booking #${booking.booking_id}`,
    html: `
      <div id="cancel-modal-alert"></div>
      <div class="detail-list">
        <div class="detail-row"><span class="detail-key">Passenger</span><span class="detail-val">${escapeHtml(booking.passenger_name)}</span></div>
        <div class="detail-row"><span class="detail-key">Route &amp; Seat</span><span class="detail-val tabular-nums">${escapeHtml(booking.route_code)} · Seat #${escapeHtml(booking.seat_no)}</span></div>
        <div class="detail-row"><span class="detail-key">Ticket Amount</span><span class="detail-val tabular-nums">${escapeHtml(formatCurrency(maxAmount))} (${escapeHtml(booking.payment_status)})</span></div>
      </div>
      <form id="cancel-booking-form" class="form-stack">
        ${
          isPending
            ? '<p class="text-muted" style="font-size: 13px;">Payment was pending; cancelling releases the seat with ₹0.00 refund.</p>'
            : `<div class="field">
                 <label class="field-label" for="refund-amount-input">Refund Amount (INR, max ${escapeHtml(maxAmount.toFixed(2))})</label>
                 <input id="refund-amount-input" type="number" step="0.01" min="0" max="${maxAmount}" class="input tabular-nums" required value="${maxAmount.toFixed(2)}">
               </div>`
        }
        <div class="toolbar-group" style="justify-content: flex-end;">
          <button type="button" class="btn btn-sm" id="abort-cancel-btn">Keep Booking</button>
          <button type="submit" id="confirm-cancel-btn" class="btn btn-sm btn-danger-outline">Confirm Cancellation</button>
        </div>
      </form>
    `,
  });

  document.getElementById('abort-cancel-btn').addEventListener('click', () => cancelModal.close());
  const modalAlert = document.getElementById('cancel-modal-alert');
  const confirmBtn = document.getElementById('confirm-cancel-btn');

  document.getElementById('cancel-booking-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    clearAlert(modalAlert);

    const payload = isPending
      ? {}
      : { refund_amount: Number(document.getElementById('refund-amount-input').value) };

    confirmBtn.disabled = true;
    confirmBtn.innerHTML = '<span class="spinner"></span> Cancelling...';
    try {
      const res = await bookingsApi.cancel(booking.booking_id, payload);
      cancelModal.close();
      showToast({
        type: 'success',
        title: 'Booking cancelled',
        message: `Seat #${booking.seat_no} released. Trip net revenue: ${formatCurrency(res.revenue?.net_revenue || 0)}.`,
      });
      await loadAll();
    } catch (err) {
      renderAlert(modalAlert, { type: 'danger', message: err?.message || 'Unable to cancel booking.' });
      confirmBtn.disabled = false;
      confirmBtn.textContent = 'Confirm Cancellation';
    }
  });
}

function populateTripAndPassengerSelectors() {
  if (!state.trips.length) {
    tripSelect.innerHTML = '<option value="">No trips available</option>';
  } else {
    tripSelect.innerHTML = state.trips
      .map(
        (t) =>
          `<option value="${t.trip_id}">
            #${t.trip_id} · ${escapeHtml(t.route_code)} (${escapeHtml(t.origin)} → ${escapeHtml(t.destination)}) · ${escapeHtml(formatDateTime(t.departure))} [${escapeHtml(t.status)}]
          </option>`
      )
      .join('');
    if (!state.selectedTripId || !state.trips.some((t) => t.trip_id === state.selectedTripId)) {
      const preferred =
        state.trips.find((t) => t.status === 'Scheduled' || t.status === 'Delayed') || state.trips[0];
      state.selectedTripId = preferred?.trip_id || null;
    }
    if (state.selectedTripId) {
      tripSelect.value = String(state.selectedTripId);
    }
  }

  passengerLookup.innerHTML = [
    '<option value="">New passenger / enter manually below</option>',
    ...state.passengers.map(
      (p) =>
        `<option value="${p.passenger_id}">${escapeHtml(p.name)} (${escapeHtml(p.phone)})</option>`
    ),
  ].join('');
}

passengerLookup.addEventListener('change', () => {
  const pid = Number(passengerLookup.value);
  const found = state.passengers.find((p) => p.passenger_id === pid);
  if (found) {
    nameInput.value = found.name || '';
    phoneInput.value = found.phone || '';
    emailInput.value = found.email || '';
    nameInput.readOnly = true;
    phoneInput.readOnly = true;
    emailInput.readOnly = true;
  } else {
    nameInput.readOnly = false;
    phoneInput.readOnly = false;
    emailInput.readOnly = false;
  }
});

seatInput.addEventListener('input', () => {
  const val = Number(seatInput.value);
  state.selectedSeatNo = Number.isInteger(val) && val > 0 ? val : null;
  renderSeatMap();
});

tripSelect.addEventListener('change', () => {
  const tid = Number(tripSelect.value);
  loadTripSeats(tid || null);
});

bookingForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  clearAlert(bookingFormAlert);

  if (!state.selectedTripId) {
    renderAlert(bookingFormAlert, { type: 'danger', message: 'Please select a trip first.' });
    return;
  }

  const payload = {
    trip_id: state.selectedTripId,
    seat_no: Number(seatInput.value),
    payment_status: paymentSelect.value,
  };

  if (passengerLookup.value) {
    payload.passenger_id = Number(passengerLookup.value);
  } else {
    payload.passenger = {
      name: nameInput.value.trim(),
      phone: phoneInput.value.trim(),
      email: emailInput.value.trim() || null,
    };
  }

  submitBtn.disabled = true;
  submitBtn.innerHTML = '<span class="spinner"></span> Booking...';
  try {
    const res = await bookingsApi.create(payload);
    showToast({
      type: 'success',
      title: 'Booking confirmed',
      message: `Seat #${res.booking.seat_no} reserved (${formatCurrency(res.booking.amount)}).`,
    });
    bookingForm.reset();
    nameInput.readOnly = false;
    phoneInput.readOnly = false;
    emailInput.readOnly = false;
    state.selectedSeatNo = null;
    await loadAll();
  } catch (err) {
    renderAlert(bookingFormAlert, { type: 'danger', message: err?.message || 'Booking failed.' });
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = 'Confirm Booking';
  }
});

async function loadAll() {
  clearAlert(pageAlert);
  const tbody = document.getElementById('bookings-tbody');
  if (tbody) renderTableSkeleton(tbody, state.writable ? 9 : 8, 5);

  try {
    const [tripsRes, paxRes, bookingsRes] = await Promise.all([
      tripsApi.list(),
      bookingsApi.passengers(),
      bookingsApi.list(),
    ]);
    state.trips = tripsRes.trips || [];
    state.passengers = paxRes.passengers || [];
    state.bookings = bookingsRes.bookings || [];

    populateTripAndPassengerSelectors();
    await loadTripSeats(state.selectedTripId);
    renderBookingsTable();
  } catch (err) {
    const msg = err?.message || 'Unable to load bookings data.';
    renderAlert(pageAlert, { type: 'danger', message: msg });
    renderErrorState(tableWrap, { title: 'Failed to load bookings', message: msg, onRetry: loadAll });
  }
}

filterTabs.forEach((tab) => {
  tab.addEventListener('click', () => {
    state.statusFilter = tab.dataset.status || 'all';
    filterTabs.forEach((t) => t.classList.toggle('is-active', t === tab));
    renderBookingsTable();
  });
});

searchInput.addEventListener('input', () => {
  state.searchTerm = searchInput.value.trim();
  renderBookingsTable();
});

refreshBtn.addEventListener('click', loadAll);

async function bootstrap() {
  const user = await requireAuth();
  if (!user) return;
  initAppShell({ activeId: 'bookings', user });

  state.writable = canWrite('bookings');
  applyRoleBadge(document.getElementById('role-access-badge'), 'bookings');
  if (!state.writable) {
    document.getElementById('actions-col-header')?.remove();
    submitBtn.disabled = true;
    submitBtn.textContent = 'Read-Only Role';
  }

  await loadAll();
}

bootstrap();
