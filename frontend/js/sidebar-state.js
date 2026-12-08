// Purpose: Restore the saved sidebar open or collapsed state before page rendering.
(() => {
  const preference = localStorage.getItem('stfoms_sidebar_collapsed');
  const theme = localStorage.getItem('stfoms_theme');
  const root = document.documentElement;
  root.dataset.theme = theme === 'dark' ? 'dark' : 'light';
  root.classList.toggle('sidebar-collapsed', preference === 'true');
  root.classList.toggle('sidebar-open', preference === 'false');
})();
