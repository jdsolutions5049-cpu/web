document.addEventListener('DOMContentLoaded', () => {
  const toggleBtn = document.getElementById('jdlPwToggle');
  const pwInput = document.getElementById('jdlPassword');
  if (!toggleBtn || !pwInput) return;

  toggleBtn.addEventListener('click', () => {
    const isHidden = pwInput.type === 'password';
    pwInput.type = isHidden ? 'text' : 'password';
    toggleBtn.setAttribute('aria-label', isHidden ? 'Hide password' : 'Show password');
    toggleBtn.setAttribute('aria-pressed', String(isHidden));
    const icon = toggleBtn.querySelector('i');
    if (icon) {
      icon.classList.toggle('bi-eye', isHidden);
      icon.classList.toggle('bi-eye-slash', !isHidden);
    }
  });
});
