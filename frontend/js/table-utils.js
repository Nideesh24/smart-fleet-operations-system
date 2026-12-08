/**
 * Add sorting and pagination to a table after its page has rendered the rows.
 * Page-level search and status filters remain the source of truth.
 */
const enhancedTables = new WeakSet();

function compareRows(a, b, columnIndex) {
  const left = (a.cells[columnIndex]?.textContent || '').trim();
  const right = (b.cells[columnIndex]?.textContent || '').trim();
  const leftNumber = Number(left.replace(/[^0-9.-]/g, ''));
  const rightNumber = Number(right.replace(/[^0-9.-]/g, ''));
  if (left && right && Number.isFinite(leftNumber) && Number.isFinite(rightNumber)) {
    return leftNumber - rightNumber;
  }
  return left.localeCompare(right, undefined, { numeric: true, sensitivity: 'base' });
}

export function enhanceTable(table) {
  if (!(table instanceof HTMLTableElement) || enhancedTables.has(table)) return;
  const tbody = table.tBodies[0];
  const wrap = table.closest('.table-wrap');
  if (!tbody || !wrap) return;

  enhancedTables.add(table);
  const pageSize = document.createElement('select');
  pageSize.className = 'input input-compact';
  pageSize.setAttribute('aria-label', 'Rows per page');
  pageSize.innerHTML = '<option value="10">10 rows</option><option value="25" selected>25 rows</option><option value="50">50 rows</option>';

  const hasPageSearch = Boolean(table.closest('.card, section')?.querySelector('input[type="search"]'));
  const toolbar = document.createElement('div');
  toolbar.className = 'table-toolbar';
  if (!hasPageSearch) {
    const search = document.createElement('input');
    search.type = 'search';
    search.className = 'input';
    search.placeholder = 'Search table';
    search.setAttribute('aria-label', 'Search table');
    toolbar.appendChild(search);
  }
  toolbar.appendChild(pageSize);

  const pagination = document.createElement('div');
  pagination.className = 'table-pagination';
  pagination.innerHTML = `
    <span data-table-range></span>
    <div class="table-pagination-controls">
      <button type="button" class="btn btn-sm" data-table-prev>Previous</button>
      <span data-table-page></span>
      <button type="button" class="btn btn-sm" data-table-next>Next</button>
    </div>
  `;

  wrap.insertBefore(toolbar, table);
  wrap.appendChild(pagination);

  const state = { page: 1, pageSize: 25, query: '', sortIndex: -1, direction: 'asc' };
  const rangeLabel = pagination.querySelector('[data-table-range]');
  const pageLabel = pagination.querySelector('[data-table-page]');
  const previous = pagination.querySelector('[data-table-prev]');
  const next = pagination.querySelector('[data-table-next]');
  const search = toolbar.querySelector('input[type="search"]');

  function render() {
    const groups = [];
    [...tbody.rows].forEach((row) => {
      if (row.cells.length > 1) {
        groups.push({ row, companions: [] });
      } else if (groups.length) {
        groups[groups.length - 1].companions.push(row);
      }
    });
    let rows = groups;
    if (state.query) {
      rows = rows.filter(({ row }) => row.textContent.toLowerCase().includes(state.query));
    }
    if (state.sortIndex >= 0) {
      rows.sort((a, b) => {
        const order = compareRows(a.row, b.row, state.sortIndex);
        return state.direction === 'asc' ? order : -order;
      });
      rows.forEach(({ row, companions }) => {
        tbody.appendChild(row);
        companions.forEach((companion) => tbody.appendChild(companion));
      });
    }

    const pageCount = Math.max(1, Math.ceil(rows.length / state.pageSize));
    state.page = Math.min(state.page, pageCount);
    const first = (state.page - 1) * state.pageSize;
    const visible = new Set(rows.slice(first, first + state.pageSize));
    rows.forEach((group) => {
      const hide = !visible.has(group);
      group.row.hidden = hide;
      group.companions.forEach((companion) => { companion.hidden = hide; });
    });
    rangeLabel.textContent = rows.length
      ? `Showing ${first + 1}-${Math.min(first + state.pageSize, rows.length)} of ${rows.length}`
      : 'No matching rows';
    pageLabel.textContent = `Page ${state.page} of ${pageCount}`;
    previous.disabled = state.page <= 1;
    next.disabled = state.page >= pageCount;
  }

  search?.addEventListener('input', () => {
    state.query = search.value.trim().toLowerCase();
    state.page = 1;
    render();
  });
  pageSize.addEventListener('change', () => {
    state.pageSize = Number(pageSize.value) || 25;
    state.page = 1;
    render();
  });
  previous.addEventListener('click', () => { state.page -= 1; render(); });
  next.addEventListener('click', () => { state.page += 1; render(); });

  table.querySelectorAll('thead th').forEach((header, index) => {
    if (header.querySelector('.sort-indicator')) return;
    header.classList.add('sortable-header');
    header.tabIndex = 0;
    const indicator = document.createElement('span');
    indicator.className = 'sort-indicator';
    header.appendChild(indicator);
    const sort = () => {
      state.direction = state.sortIndex === index && state.direction === 'asc' ? 'desc' : 'asc';
      state.sortIndex = index;
      table.querySelectorAll('.sort-indicator').forEach((item) => { item.textContent = ''; });
      indicator.textContent = state.direction === 'asc' ? '↑' : '↓';
      state.page = 1;
      render();
    };
    header.addEventListener('click', sort);
    header.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        sort();
      }
    });
  });

  render();
}

export function enhanceAllTables(root = document) {
  root.querySelectorAll('table.data-table').forEach(enhanceTable);
}
