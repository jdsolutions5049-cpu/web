document.addEventListener('DOMContentLoaded', () => {
  const toggleBtn = document.getElementById('wsMenuToggle');
  const sidebar = document.getElementById('wsSidebar');
  if (toggleBtn && sidebar) {
    toggleBtn.addEventListener('click', () => {
      sidebar.classList.toggle('is-open');
    });
  }

  const syncMentorMode = (form) => {
    const typeSelect = form.querySelector('[data-mentor-type]');
    const optionA = form.querySelector('[data-mentor-option="internal"]');
    const optionB = form.querySelector('[data-mentor-option="external"]');
    if (!typeSelect || !optionA || !optionB) return;

    const isExternal = typeSelect.value === 'external';
    optionA.hidden = isExternal;
    optionA.style.display = isExternal ? 'none' : 'grid';
    optionA.querySelectorAll('input, select, textarea').forEach((el) => {
      el.disabled = isExternal;
    });

    optionB.hidden = !isExternal;
    optionB.style.display = isExternal ? 'grid' : 'none';
    optionB.querySelectorAll('input, select, textarea').forEach((el) => {
      el.disabled = !isExternal;
      if (el.name === 'externalMentorName') {
        el.required = isExternal;
      }
    });
  };

  document.querySelectorAll('[data-mentor-form]').forEach((form) => {
    const typeSelect = form.querySelector('[data-mentor-type]');
    if (!typeSelect) return;
    syncMentorMode(form);
    typeSelect.addEventListener('change', () => syncMentorMode(form));
  });

  document.querySelectorAll('[data-open-modal]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = document.getElementById(btn.getAttribute('data-open-modal'));
      if (!target) return;
      target.hidden = false;
      target.setAttribute('aria-hidden', 'false');
    });
  });

  document.querySelectorAll('[data-close-modal]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const overlay = btn.closest('.ws-overlay');
      if (!overlay) return;
      overlay.hidden = true;
      overlay.setAttribute('aria-hidden', 'true');
    });
  });

  document.querySelectorAll('.ws-overlay').forEach((overlay) => {
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) {
        overlay.hidden = true;
        overlay.setAttribute('aria-hidden', 'true');
      }
    });
  });

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    document.querySelectorAll('.ws-overlay:not([hidden])').forEach((overlay) => {
      overlay.hidden = true;
      overlay.setAttribute('aria-hidden', 'true');
    });
  });

  document.querySelectorAll('[data-messaging-shell]').forEach((shell) => {
    const memberFilter = shell.querySelector('[data-member-filter]');
    const memberRows = Array.from(shell.querySelectorAll('[data-member-row]'));
    const noMemberResults = shell.querySelector('[data-member-no-results]');
    if (memberFilter) {
      memberFilter.addEventListener('input', () => {
        const query = memberFilter.value.trim().toLowerCase();
        let visibleCount = 0;
        memberRows.forEach((row) => {
          const matches = !query || (row.dataset.memberSearch || '').includes(query);
          row.hidden = !matches;
          if (matches) visibleCount += 1;
        });
        if (noMemberResults) noMemberResults.hidden = visibleCount !== 0;
      });
    }

    const dmLaunch = shell.querySelector('[data-dm-launch]');
    const dmComposer = shell.querySelector('[data-dm-composer]');
    if (dmLaunch && dmComposer) {
      dmLaunch.addEventListener('click', () => {
        dmComposer.open = true;
        dmComposer.querySelector('select')?.focus();
      });
    }

    const contextToggle = shell.querySelector('[data-context-toggle]');
    if (contextToggle) {
      contextToggle.addEventListener('click', () => {
        const isCollapsed = shell.classList.toggle('is-context-collapsed');
        contextToggle.setAttribute('aria-expanded', String(!isCollapsed));
        contextToggle.title = isCollapsed ? 'Expand project information' : 'Collapse project information';
      });
    }

    shell.querySelectorAll('[data-message-composer]').forEach((form) => {
      const body = form.querySelector('textarea[name="body"]');
      const error = form.querySelector('[data-composer-error]');
      if (!body) return;
      const clearValidation = () => {
        body.removeAttribute('aria-invalid');
        if (error) error.hidden = true;
      };
      body.addEventListener('input', clearValidation);
      form.addEventListener('submit', (event) => {
        if (body.value.trim()) return;
        event.preventDefault();
        body.setAttribute('aria-invalid', 'true');
        if (error) error.hidden = false;
        body.focus();
      });
    });
  });

  document.querySelectorAll('[data-profile-shell]').forEach((shell) => {
    const editBtn = shell.querySelector('[data-profile-edit-toggle]');
    const cancelBtn = shell.querySelector('[data-profile-edit-cancel]');
    const viewSection = shell.querySelector('[data-profile-view-section]');
    const editSection = shell.querySelector('[data-profile-edit-section]');
    const editForm = shell.querySelector('[data-profile-edit-form]');
    if (!viewSection || !editSection) return;

    const showViewMode = () => {
      editSection.hidden = true;
      viewSection.hidden = false;
      if (editBtn) editBtn.hidden = false;
    };
    const showEditMode = () => {
      viewSection.hidden = true;
      editSection.hidden = false;
      if (editBtn) editBtn.hidden = true;
      editSection.querySelector('input[name="fullName"]')?.focus();
    };

    if (editBtn) editBtn.addEventListener('click', showEditMode);
    if (cancelBtn) {
      cancelBtn.addEventListener('click', () => {
        if (editForm) editForm.reset();
        showViewMode();
      });
    }
    const params = new URLSearchParams(window.location.search);
    if (params.get('mode') === 'edit' || params.get('error')) {
      showEditMode();
    }
  });
});
