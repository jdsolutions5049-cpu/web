(function () {
  // 1. Global Header Quick Create Menu
  const qcBtn = document.getElementById('wsQuickCreateBtn');
  const qcMenu = document.getElementById('wsQuickCreateMenu');
  if (qcBtn && qcMenu) {
    qcBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      qcMenu.hidden = !qcMenu.hidden;
    });
    document.addEventListener('click', () => { qcMenu.hidden = true; });
  }

  // 2. Live Workforce Monitor (30s auto-refresh + manual refresh)
  const lmTable = document.getElementById('lmTable');
  const lmBtn = document.getElementById('lmRefreshBtn');
  const lmTs = document.getElementById('lmTimestamp');
  if (lmTable && lmBtn && lmTs) {
    const base = lmTable.dataset.basePath || '';
    const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const tbody = lmTable.querySelector('tbody');
    const refreshLive = async () => {
      try {
        const res = await fetch(`${base}/admin/live-monitor/json`);
        if (!res.ok) return;
        const data = await res.json();
        lmTs.textContent = `Updated: ${data.refreshedAtIst} IST`;
        if (tbody) {
          tbody.innerHTML = data.rows.map((r) => `<tr>
            <td><a href="${base}/admin/users/${r.user.id}"><strong>${esc(r.user.fullName)}</strong></a></td>
            <td><span class="ws-chip">${esc(r.workStatus)}</span></td>
            <td>${esc(r.workMode)}</td>
            <td>${esc(r.project)}</td>
            <td>${esc(r.task)}</td>
            <td><span class="ws-chip">${esc(r.monitoringStatus)}</span></td>
            <td>${r.consentAccepted ? 'Consented' : 'No Consent'} / ${r.indicatorActive ? 'Indicator ON' : 'OFF'}</td>
          </tr>`).join('');
        }
      } catch (_) {}
    };
    lmBtn.addEventListener('click', refreshLive);
    setInterval(refreshLive, 30000);
  }

  // 3. Notification Composer: Searchable Multi-Select Recipients + Chips
  const userSearch = document.getElementById('notifUserSearch');
  const userList = document.getElementById('notifUserList');
  const chipsBox = document.getElementById('notifSelectedChips');
  const countEl = document.getElementById('notifSelectedCount');
  const selectVisibleBtn = document.getElementById('notifSelectVisible');
  const clearBtn = document.getElementById('notifClearUsers');

  if (userList && chipsBox && countEl) {
    const checkboxes = Array.from(userList.querySelectorAll('input[type="checkbox"][name="recipientUserIds"]'));

    const syncChips = () => {
      const selected = checkboxes.filter((cb) => cb.checked);
      countEl.textContent = `${selected.length} selected`;
      chipsBox.innerHTML = '';
      selected.forEach((cb) => {
        const chip = document.createElement('span');
        chip.className = 'ws-chip ws-chip-removable';
        chip.textContent = cb.dataset.label || cb.value;
        const rm = document.createElement('button');
        rm.type = 'button';
        rm.textContent = '×';
        rm.setAttribute('aria-label', 'Remove recipient');
        rm.addEventListener('click', () => {
          cb.checked = false;
          syncChips();
        });
        chip.appendChild(rm);
        chipsBox.appendChild(chip);
      });
    };

    checkboxes.forEach((cb) => cb.addEventListener('change', syncChips));
    syncChips();

    if (userSearch) {
      userSearch.addEventListener('input', () => {
        const q = userSearch.value.trim().toLowerCase();
        userList.querySelectorAll('.ws-user-option').forEach((row) => {
          const text = (row.textContent || '').toLowerCase();
          row.style.display = !q || text.includes(q) ? '' : 'none';
        });
      });
    }

    if (selectVisibleBtn) {
      selectVisibleBtn.addEventListener('click', () => {
        userList.querySelectorAll('.ws-user-option').forEach((row) => {
          if (row.style.display !== 'none') {
            const cb = row.querySelector('input[type="checkbox"]');
            if (cb) cb.checked = true;
          }
        });
        syncChips();
      });
    }

    if (clearBtn) {
      clearBtn.addEventListener('click', () => {
        checkboxes.forEach((cb) => { cb.checked = false; });
        syncChips();
      });
    }
  }

  // 4. Notification Composer: Dynamic Multiple Links
  const linksContainer = document.getElementById('notifLinksContainer');
  const addLinkBtn = document.getElementById('notifAddLinkBtn');
  if (linksContainer && addLinkBtn) {
    const bindRemove = (row) => {
      const rm = row.querySelector('.ws-remove-link-btn');
      if (rm) {
        rm.addEventListener('click', () => {
          if (linksContainer.querySelectorAll('.ws-link-row').length > 1) {
            row.remove();
          } else {
            row.querySelectorAll('input').forEach((inp) => { inp.value = ''; });
          }
        });
      }
    };
    linksContainer.querySelectorAll('.ws-link-row').forEach(bindRemove);
    addLinkBtn.addEventListener('click', () => {
      const row = document.createElement('div');
      row.className = 'ws-link-row';
      row.innerHTML = '<input type="text" name="linkTitles" placeholder="Link Title (e.g. Open Project)">'
        + '<input type="text" name="linkUrls" placeholder="https://... or /admin/projects">'
        + '<button type="button" class="ws-btn ws-btn-sm ws-btn-secondary ws-remove-link-btn">Remove</button>';
      bindRemove(row);
      linksContainer.appendChild(row);
    });
  }

  // 5. Generic Modal & Side-Drawer Triggers (CSP-safe)
  const closeAllOverlays = () => {
    document.querySelectorAll('.ws-modal-backdrop, .ws-drawer-backdrop').forEach((el) => {
      el.hidden = true;
    });
  };
  document.querySelectorAll('[data-close-overlay]').forEach((btn) => {
    btn.addEventListener('click', closeAllOverlays);
  });
  document.querySelectorAll('.ws-modal-backdrop, .ws-drawer-backdrop').forEach((bg) => {
    bg.addEventListener('click', (e) => {
      if (e.target === bg) closeAllOverlays();
    });
  });

  // 6. Tabs (e.g., Active Notifications vs Archived Audit History)
  document.querySelectorAll('[data-tab-target]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const group = btn.dataset.tabGroup || 'default';
      document.querySelectorAll(`[data-tab-group="${group}"][data-tab-target]`).forEach((b) => b.classList.remove('is-active'));
      btn.classList.add('is-active');
      document.querySelectorAll(`[data-tab-panel-group="${group}"]`).forEach((panel) => {
        panel.hidden = panel.id !== btn.dataset.tabTarget;
      });
    });
  });

  // 7. Notification Control Modals (View / Edit / Delete / History)
  const notifViewModal = document.getElementById('notifViewModal');
  const notifDeleteModal = document.getElementById('notifDeleteModal');
  const notifEditModal = document.getElementById('notifEditModal');
  const notifHistoryModal = document.getElementById('notifHistoryModal');

  document.querySelectorAll('.ws-notif-view-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!notifViewModal) return;
      document.getElementById('nvTitle').textContent = btn.dataset.title || '';
      document.getElementById('nvMeta').textContent = `${btn.dataset.sender || '—'} → ${btn.dataset.recipient || '—'} · ${btn.dataset.created || ''} · Priority: ${btn.dataset.priority || 'Normal'}`;
      document.getElementById('nvMessage').textContent = btn.dataset.message || '';
      notifViewModal.hidden = false;
    });
  });

  document.querySelectorAll('.ws-notif-edit-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!notifEditModal) return;
      document.getElementById('neForm').action = btn.dataset.action || '';
      document.getElementById('neTitle').value = btn.dataset.title || '';
      document.getElementById('neMessage').value = btn.dataset.message || '';
      document.getElementById('nePriority').value = btn.dataset.priority || 'Normal';
      notifEditModal.hidden = false;
    });
  });

  document.querySelectorAll('.ws-notif-delete-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!notifDeleteModal) return;
      document.getElementById('ndForm').action = btn.dataset.action || '';
      document.getElementById('ndTitle').textContent = btn.dataset.title || '';
      document.getElementById('ndReason').value = '';
      notifDeleteModal.hidden = false;
    });
  });

  document.querySelectorAll('.ws-notif-history-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!notifHistoryModal) return;
      const body = document.getElementById('nhBody');
      let edits = [];
      try { edits = JSON.parse(btn.dataset.history || '[]'); } catch (_) {}
      const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      let html = `<p><strong>Created:</strong> ${esc(btn.dataset.created || '—')}</p>`;
      if (btn.dataset.deletedAt) {
        html += `<div class="ws-alert ws-alert-error">Archived on ${esc(btn.dataset.deletedAt)} by ${esc(btn.dataset.deletedBy || '—')}${btn.dataset.deleteReason ? ` — Reason: ${esc(btn.dataset.deleteReason)}` : ''}</div>`;
      }
      if (Array.isArray(edits) && edits.length) {
        html += '<h4>Edit Revisions</h4><ul>' + edits.map((e) => `<li><strong>${esc(e.editedAt || '')}</strong>: ${esc(e.title || '')} — ${esc(e.message || '')}</li>`).join('') + '</ul>';
      } else {
        html += '<p class="ws-help">No edit revisions recorded.</p>';
      }
      body.innerHTML = html;
      notifHistoryModal.hidden = false;
    });
  });

  // 8. People & Roles Side Drawer (Manage Roles & Profile Snapshot)
  const roleDrawer = document.getElementById('roleManageDrawer');
  document.querySelectorAll('.ws-open-role-drawer').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!roleDrawer) return;
      const basePath = roleDrawer.dataset.basePath || '';
      const uid = btn.dataset.userId;
      document.getElementById('rdUserName').textContent = btn.dataset.userName || '';
      document.getElementById('rdUserMeta').textContent = `@${btn.dataset.username || ''} · ${btn.dataset.email || ''}`;
      document.getElementById('rdAssignUserId').value = uid;
      document.getElementById('rdProfileLink').href = `${basePath}/admin/users/${uid}`;
      const list = document.getElementById('rdCurrentRoles');
      let roles = [];
      try { roles = JSON.parse(btn.dataset.roles || '[]'); } catch (_) {}
      list.innerHTML = '';
      if (!roles.length) {
        list.innerHTML = '<span class="ws-help">No roles assigned.</span>';
      } else {
        roles.forEach((r) => {
          const wrap = document.createElement('div');
          wrap.className = 'ws-inline-form';
          wrap.style.marginBottom = '6px';
          const badge = document.createElement('span');
          badge.className = 'ws-chip';
          badge.textContent = r.name || r.slug;
          wrap.appendChild(badge);
          if (roleDrawer.dataset.canManage === '1') {
            const form = document.createElement('form');
            form.method = 'post';
            form.action = `${basePath}/admin/users/${uid}/remove-role`;
            const csrf = document.createElement('input');
            csrf.type = 'hidden';
            csrf.name = '_csrf';
            csrf.value = roleDrawer.dataset.csrf || '';
            const slugInp = document.createElement('input');
            slugInp.type = 'hidden';
            slugInp.name = 'roleSlug';
            slugInp.value = r.slug;
            const rmBtn = document.createElement('button');
            rmBtn.type = 'submit';
            rmBtn.className = 'ws-btn ws-btn-sm ws-btn-danger';
            rmBtn.textContent = 'Remove';
            form.appendChild(csrf);
            form.appendChild(slugInp);
            form.appendChild(rmBtn);
            wrap.appendChild(form);
          }
          list.appendChild(wrap);
        });
      }
      roleDrawer.hidden = false;
    });
  });

  // 9. Reusable Searchable Multi-Select Chip Picker
  const initChipPicker = ({ searchId, listId, chipsId, countId, checkboxName }) => {
    const searchEl = document.getElementById(searchId);
    const listEl = document.getElementById(listId);
    const chipsEl = document.getElementById(chipsId);
    const countEl = countId ? document.getElementById(countId) : null;
    if (!listEl || !chipsEl) return;
    const boxes = Array.from(listEl.querySelectorAll(`input[type="checkbox"][name="${checkboxName}"]`));
    const sync = () => {
      const sel = boxes.filter((b) => b.checked);
      if (countEl) countEl.textContent = `${sel.length} selected`;
      chipsEl.innerHTML = '';
      sel.forEach((cb) => {
        const chip = document.createElement('span');
        chip.className = 'ws-chip ws-chip-removable';
        chip.textContent = cb.dataset.label || cb.value;
        const rm = document.createElement('button');
        rm.type = 'button';
        rm.textContent = '×';
        rm.setAttribute('aria-label', 'Remove');
        rm.addEventListener('click', () => { cb.checked = false; sync(); });
        chip.appendChild(rm);
        chipsEl.appendChild(chip);
      });
    };
    boxes.forEach((b) => b.addEventListener('change', sync));
    sync();
    if (searchEl) {
      searchEl.addEventListener('input', () => {
        const q = searchEl.value.trim().toLowerCase();
        listEl.querySelectorAll('.ws-user-option').forEach((row) => {
          row.style.display = !q || (row.textContent || '').toLowerCase().includes(q) ? '' : 'none';
        });
      });
    }
  };

  initChipPicker({ searchId: 'cpMemberSearch', listId: 'cpMemberList', chipsId: 'cpMemberChips', checkboxName: 'memberUserIds' });
  initChipPicker({ searchId: 'meetParticipantSearch', listId: 'meetParticipantList', chipsId: 'meetParticipantChips', countId: 'meetParticipantCount', checkboxName: 'participantIds' });

  // 10. Create Project, Delete Project, Record Decision & Schedule Meeting Modal Triggers
  const bindModalOpen = (btnId, modalId) => {
    const btn = document.getElementById(btnId);
    const modal = document.getElementById(modalId);
    if (btn && modal) btn.addEventListener('click', () => { modal.hidden = false; });
  };
  bindModalOpen('openCreateProjectBtn', 'createProjectModal');
  bindModalOpen('openDeleteProjectModal', 'deleteProjectModal');
  bindModalOpen('openRecordDecisionBtn', 'recordDecisionModal');
  bindModalOpen('openScheduleMeetingBtn', 'scheduleMeetingModal');

  // 11. Subtle Submit Loading State on POST Forms
  document.querySelectorAll('form[method="post"]').forEach((form) => {
    form.addEventListener('submit', () => {
      const btn = form.querySelector('button[type="submit"]:not([name])');
      if (btn && !btn.disabled) {
        btn.dataset.origText = btn.textContent;
        btn.disabled = true;
        btn.textContent = 'Processing...';
        setTimeout(() => { btn.disabled = false; if (btn.dataset.origText) btn.textContent = btn.dataset.origText; }, 6000);
      }
    });
  });
})();
