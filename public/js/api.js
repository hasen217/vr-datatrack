(() => {
  const THEME_KEY = 'vr_datatrack_theme';

  const ICONS = {
    sun: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32l1.41 1.41M2 12h2m16 0h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>',
    moon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>',
    eye: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>',
    eyeOff: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></svg>',
    inbox: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="22 12 16 12 14 15 10 15 8 12 2 12"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/></svg>',
    close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>'
  };

  function escapeHtml(value) {
    if (value == null) return '';
    return String(value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem(THEME_KEY, theme);
    const buttons = document.querySelectorAll('[data-theme-toggle]');
    buttons.forEach((btn) => {
      btn.innerHTML = theme === 'dark' ? ICONS.sun : ICONS.moon;
      btn.title = theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode';
      btn.setAttribute('aria-label', btn.title);
    });
  }

  function initTheme() {
    const saved = localStorage.getItem(THEME_KEY);
    const preferred = saved || (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
    applyTheme(preferred);
    document.querySelectorAll('[data-theme-toggle]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const current = document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
        applyTheme(current === 'dark' ? 'light' : 'dark');
        window.dispatchEvent(new CustomEvent('vr:themechange', { detail: { theme: current === 'dark' ? 'light' : 'dark' } }));
      });
    });
  }

  function getTheme() {
    return document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
  }

  function getChartColors() {
    const dark = getTheme() === 'dark';
    return {
      text: dark ? '#cbd5e1' : '#475569',
      grid: dark ? 'rgba(148, 163, 184, 0.14)' : 'rgba(15, 23, 42, 0.07)',
      primary: dark ? '#3b82f6' : '#2563eb',
      primaryFill: dark ? 'rgba(59, 130, 246, 0.18)' : 'rgba(37, 99, 235, 0.12)',
      success: dark ? '#10b981' : '#059669',
      warning: dark ? '#f59e0b' : '#d97706',
      danger: dark ? '#ef4444' : '#dc2626',
      info: dark ? '#38bdf8' : '#0284c7',
      purple: dark ? '#a78bfa' : '#7c3aed',
      slate: dark ? '#64748b' : '#94a3b8'
    };
  }

  async function apiFetch(url, options = {}) {
    const opts = {
      credentials: 'same-origin',
      headers: {},
      ...options
    };

    if (opts.body && !(opts.body instanceof FormData) && typeof opts.body === 'object') {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(opts.body);
    }

    const res = await fetch(url, opts);
    const contentType = res.headers.get('content-type') || '';
    const data = contentType.includes('application/json') ? await res.json() : null;

    if (!res.ok) {
      const err = new Error((data && data.error) || `Request failed (${res.status}).`);
      err.status = res.status;
      err.data = data;
      throw err;
    }

    return data;
  }

  function showToast(message, type = 'success') {
    let container = document.getElementById('toastContainer');
    if (!container) {
      container = document.createElement('div');
      container.id = 'toastContainer';
      container.className = 'toast-container';
      document.body.appendChild(container);
    }
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    toast.textContent = message;
    container.appendChild(toast);
    setTimeout(() => {
      toast.remove();
    }, 3800);
  }

  function getTodayYMD() {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function getNowDateTimeLocal() {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    return `${y}-${m}-${d}T${hh}:${mm}`;
  }

  function formatDate(str) {
    if (!str) return '-';
    const clean = String(str).slice(0, 10);
    const parts = clean.split('-');
    if (parts.length !== 3) return str;
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const mIdx = Number(parts[1]) - 1;
    return `${Number(parts[2])} ${months[mIdx] || parts[1]} ${parts[0]}`;
  }

  function formatDateTime(str) {
    if (!str) return '-';
    const normalized = String(str).replace(' ', 'T');
    const d = new Date(normalized);
    if (Number.isNaN(d.getTime())) return str;
    return d.toLocaleString(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  }

  function formatNumber(n) {
    const num = Number(n || 0);
    return Number.isFinite(num) ? num.toLocaleString() : '0';
  }

  function formatHours(n) {
    const num = Number(n || 0);
    return Number.isFinite(num) ? `${num.toFixed(num % 1 === 0 ? 0 : 2)} hrs` : '0 hrs';
  }

  function initials(name) {
    if (!name) return '?';
    return String(name)
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((p) => p[0].toUpperCase())
      .join('');
  }

  function statusBadge(status) {
    const map = {
      Completed: 'badge-success',
      Resolved: 'badge-success',
      'In Progress': 'badge-info',
      Pending: 'badge-warning',
      Open: 'badge-danger',
      Blocked: 'badge-danger'
    };
    return `<span class="badge ${map[status] || 'badge-muted'}">${escapeHtml(status)}</span>`;
  }

  function priorityBadge(priority) {
    const map = {
      Urgent: 'badge-danger',
      Important: 'badge-warning',
      Normal: 'badge-primary'
    };
    return `<span class="badge ${map[priority] || 'badge-muted'}">${escapeHtml(priority)}</span>`;
  }

  function emptyState(message) {
    return `<div class="empty-state">${ICONS.inbox}<p>${escapeHtml(message)}</p></div>`;
  }

  function openModal({ title, bodyHtml, footerHtml = '', size = '' }) {
    let backdrop = document.getElementById('appModalBackdrop');
    if (!backdrop) {
      backdrop = document.createElement('div');
      backdrop.id = 'appModalBackdrop';
      backdrop.className = 'modal-backdrop';
      backdrop.innerHTML = `
        <div class="modal" role="dialog" aria-modal="true">
          <div class="modal-header">
            <h3 class="modal-title" id="appModalTitle"></h3>
            <button type="button" class="btn-icon" id="appModalCloseBtn" aria-label="Close modal">${ICONS.close}</button>
          </div>
          <div class="modal-body" id="appModalBody"></div>
          <div class="modal-footer" id="appModalFooter"></div>
        </div>
      `;
      document.body.appendChild(backdrop);
      backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) closeModal();
      });
      document.getElementById('appModalCloseBtn').addEventListener('click', closeModal);
    }

    const modal = backdrop.querySelector('.modal');
    modal.className = `modal ${size}`.trim();
    document.getElementById('appModalTitle').textContent = title;
    document.getElementById('appModalBody').innerHTML = bodyHtml;
    const footer = document.getElementById('appModalFooter');
    if (footerHtml) {
      footer.innerHTML = footerHtml;
      footer.style.display = 'flex';
    } else {
      footer.innerHTML = '';
      footer.style.display = 'none';
    }
    backdrop.classList.add('open');
    return backdrop;
  }

  function closeModal() {
    const backdrop = document.getElementById('appModalBackdrop');
    if (backdrop) backdrop.classList.remove('open');
  }

  function confirmDialog({ title = 'Confirm Action', message, confirmText = 'Confirm', danger = false }) {
    return new Promise((resolve) => {
      openModal({
        title,
        size: 'modal-sm',
        bodyHtml: `<p style="color: var(--text-secondary);">${escapeHtml(message)}</p>`,
        footerHtml: `
          <button type="button" class="btn btn-secondary" id="confirmCancelBtn">Cancel</button>
          <button type="button" class="btn ${danger ? 'btn-danger' : 'btn-primary'}" id="confirmOkBtn">${escapeHtml(confirmText)}</button>
        `
      });
      const cancelBtn = document.getElementById('confirmCancelBtn');
      const okBtn = document.getElementById('confirmOkBtn');
      cancelBtn.addEventListener('click', () => {
        closeModal();
        resolve(false);
      });
      okBtn.addEventListener('click', () => {
        closeModal();
        resolve(true);
      });
    });
  }

  function showFormError(el, message) {
    if (!el) return;
    if (!message) {
      el.textContent = '';
      el.classList.remove('show');
    } else {
      el.textContent = message;
      el.classList.add('show');
    }
  }

  function setButtonLoading(btn, loading, loadingLabel = 'Please wait...') {
    if (!btn) return;
    if (loading) {
      btn.dataset.origHtml = btn.innerHTML;
      btn.disabled = true;
      btn.textContent = loadingLabel;
    } else {
      btn.disabled = false;
      if (btn.dataset.origHtml) {
        btn.innerHTML = btn.dataset.origHtml;
      }
    }
  }

  function initPasswordToggles() {
    document.querySelectorAll('[data-toggle-password]').forEach((btn) => {
      btn.innerHTML = ICONS.eye;
      btn.addEventListener('click', () => {
        const input = document.getElementById(btn.getAttribute('data-toggle-password'));
        if (!input) return;
        const isHidden = input.type === 'password';
        input.type = isHidden ? 'text' : 'password';
        btn.innerHTML = isHidden ? ICONS.eyeOff : ICONS.eye;
        btn.setAttribute('aria-label', isHidden ? 'Hide password' : 'Show password');
      });
    });
  }

  function initSidebar() {
    const sidebar = document.getElementById('sidebar');
    const overlay = document.getElementById('sidebarOverlay');
    const toggle = document.getElementById('menuToggle');
    if (!sidebar || !overlay || !toggle) return;

    const close = () => {
      sidebar.classList.remove('open');
      overlay.classList.remove('open');
    };
    toggle.addEventListener('click', () => {
      sidebar.classList.toggle('open');
      overlay.classList.toggle('open');
    });
    overlay.addEventListener('click', close);
    window.closeMobileSidebar = close;
  }

  function bindLogout(btnId, redirectTo = '/') {
    const btn = document.getElementById(btnId);
    if (!btn) return;
    btn.addEventListener('click', async () => {
      try {
        await apiFetch('/api/auth/logout', { method: 'POST' });
      } catch {
        // Ignore and redirect anyway
      }
      window.location.href = redirectTo;
    });
  }

  function populateUserChrome(user) {
    const set = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.textContent = val;
    };
    set('sidebarAvatar', initials(user.full_name));
    set('sidebarUserName', user.full_name);
    set('sidebarUserMeta', `${user.employee_code} • ${user.designation}`);
    set('profileAvatar', initials(user.full_name));
    set('profileDisplayName', user.full_name);
    set('profileDisplayRole', `${user.role === 'admin' ? 'Administrator' : 'Employee'} • ${user.employee_code}`);
    set('profileCode', user.employee_code);
    set('profileEmail', user.email);
    set('profileDepartment', user.department);
    set('profileDesignation', user.designation);
    const fullNameInput = document.getElementById('profileFullName');
    const phoneInput = document.getElementById('profilePhone');
    if (fullNameInput) fullNameInput.value = user.full_name || '';
    if (phoneInput) phoneInput.value = user.phone || '';
  }

  function initProfileForms(onUserUpdated) {
    const profileForm = document.getElementById('profileForm');
    if (profileForm) {
      profileForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const errEl = document.getElementById('profileFormError');
        const btn = profileForm.querySelector('button[type="submit"]');
        showFormError(errEl, '');
        const fullName = document.getElementById('profileFullName').value.trim();
        const phone = document.getElementById('profilePhone').value.trim();
        if (fullName.length < 2) {
          showFormError(errEl, 'Full name must be at least 2 characters.');
          return;
        }
        try {
          setButtonLoading(btn, true, 'Saving...');
          const res = await apiFetch('/api/auth/profile', {
            method: 'PUT',
            body: { full_name: fullName, phone }
          });
          populateUserChrome(res.user);
          if (onUserUpdated) onUserUpdated(res.user);
          showToast('Profile updated successfully.');
        } catch (err) {
          showFormError(errEl, err.message);
        } finally {
          setButtonLoading(btn, false);
        }
      });
    }

    const passwordForm = document.getElementById('passwordForm');
    if (passwordForm) {
      passwordForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const errEl = document.getElementById('passwordFormError');
        const btn = passwordForm.querySelector('button[type="submit"]');
        showFormError(errEl, '');
        const current_password = document.getElementById('currentPassword').value;
        const new_password = document.getElementById('newPassword').value;
        const confirm_password = document.getElementById('confirmPassword').value;

        if (new_password.length < 8) {
          showFormError(errEl, 'New password must be at least 8 characters long.');
          return;
        }
        if (new_password !== confirm_password) {
          showFormError(errEl, 'New password and confirmation do not match.');
          return;
        }
        try {
          setButtonLoading(btn, true, 'Updating...');
          await apiFetch('/api/auth/password', {
            method: 'PUT',
            body: { current_password, new_password }
          });
          passwordForm.reset();
          showToast('Password updated successfully.');
        } catch (err) {
          showFormError(errEl, err.message);
        } finally {
          setButtonLoading(btn, false);
        }
      });
    }
  }

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeModal();
  });

  window.VR = {
    ICONS,
    escapeHtml,
    initTheme,
    getTheme,
    getChartColors,
    apiFetch,
    showToast,
    getTodayYMD,
    getNowDateTimeLocal,
    formatDate,
    formatDateTime,
    formatNumber,
    formatHours,
    initials,
    statusBadge,
    priorityBadge,
    emptyState,
    openModal,
    closeModal,
    confirmDialog,
    showFormError,
    setButtonLoading,
    initPasswordToggles,
    initSidebar,
    bindLogout,
    populateUserChrome,
    initProfileForms
  };
})();
