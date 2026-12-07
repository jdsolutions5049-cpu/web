document.addEventListener('DOMContentLoaded', () => {
  const toggleBtn = document.getElementById('wsMenuToggle');
  const sidebar = document.getElementById('wsSidebar');
  if (toggleBtn && sidebar) {
    toggleBtn.addEventListener('click', () => {
      sidebar.classList.toggle('is-open');
    });
  }
});
