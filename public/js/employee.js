(() => {
  let currentUser = null;
  let currentView = 'dashboard';
  let trendChart = null;
  let cachedUpdates = [];
  let cachedErrors = [];
  let lastTrendData = [];

  const VIEW_TITLES = {
    dashboard: 'Dashboard',
    'submit-update': 'Daily Work Update',
    history: 'My Work History',
    errors: 'Error Reporting',
    announcements: 'Announcements',
    profile: 'My Profile'
  };

  function switchView(viewName) {
    if (!VIEW_TITLES[viewName]) return;
    currentView = viewName;

    document.querySelectorAll('.view-section').forEach((sec) => {
      sec.classList.toggle('active', sec.id === `view-${viewName}`);
    });
    document.querySelectorAll('.nav-item').forEach((item) => {
      item.classList.toggle('active', item.getAttribute('data-view') === viewName);
    });
    document.getElementById('pageTitle').textContent = VIEW_TITLES[viewName];

    if (window.closeMobileSidebar) window.closeMobileSidebar();

    if (viewName === 'dashboard') loadDashboard();
    else if (viewName === 'history') loadWorkHistory();
    else if (viewName === 'errors') loadErrors();
    else if (viewName === 'announcements') loadAnnouncements();
  }

  function renderTrendChart(rows) {
    lastTrendData = rows || [];
    const canvas = document.getElementById('empTrendChart');
    if (!canvas) return;
    if (trendChart) {
      trendChart.destroy();
      trendChart = null;
    }

    const colors = VR.getChartColors();
    const labels = lastTrendData.map((r) => VR.formatDate(r.work_date));
    const collected = lastTrendData.map((r) => Number(r.data_collected || 0));
    const completed = lastTrendData.map((r) => Number(r.completed_quantity || 0));

    trendChart = new Chart(canvas, {
      type: 'bar',
      data: {
        labels: labels.length ? labels : ['No data yet'],
        datasets: [
          {
            label: 'Data Collected',
            data: collected.length ? collected : [0],
            backgroundColor: colors.primary,
            borderRadius: 5
          },
          {
            label: 'Completed Qty',
            data: completed.length ? completed : [0],
            backgroundColor: colors.success,
            borderRadius: 5
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { labels: { color: colors.text, boxWidth: 12 } }
        },
        scales: {
          x: { ticks: { color: colors.text }, grid: { display: false } },
          y: { beginAtZero: true, ticks: { color: colors.text, precision: 0 }, grid: { color: colors.grid } }
        }
      }
    });
  }

  function renderAnnouncementsHtml(items) {
    if (!items || items.length === 0) {
      return VR.emptyState('No announcements posted yet.');
    }
    return `<div class="announcement-list">${items
      .map(
        (a) => `
      <div class="announcement-item">
        <div class="announcement-head">
          <div class="announcement-title">${VR.escapeHtml(a.title)}</div>
          ${VR.priorityBadge(a.priority)}
        </div>
        <div class="announcement-body">${VR.escapeHtml(a.message)}</div>
        <div class="announcement-meta">
          <span>Posted by ${VR.escapeHtml(a.author_name)}</span>
          <span>${VR.formatDateTime(a.created_at)}</span>
        </div>
      </div>`
      )
      .join('')}</div>`;
  }

  async function loadDashboard() {
    try {
      const data = await VR.apiFetch('/api/employee/dashboard');
      const s = data.summary;

      document.getElementById('welcomeHeading').textContent = `Welcome back, ${currentUser.full_name}`;
      document.getElementById('welcomeDate').textContent = `Today: ${VR.formatDate(data.today)} • Your live VR data collection summary.`;

      document.getElementById('kpiTotalData').textContent = VR.formatNumber(s.total_data_collected);
      document.getElementById('kpiCompletedQtyMeta').textContent = `${VR.formatNumber(s.total_completed_quantity)} completed qty (${s.completion_rate}%)`;
      document.getElementById('kpiCompletionBar').style.width = `${Math.min(100, s.completion_rate)}%`;

      document.getElementById('kpiTodayCompleted').textContent = VR.formatNumber(s.today_completed_tasks);
      document.getElementById('kpiTodayDataMeta').textContent = `${VR.formatNumber(s.today_data_collected)} data collected today`;

      document.getElementById('kpiTotalHours').textContent = VR.formatHours(s.total_working_hours);
      document.getElementById('kpiTodayHoursMeta').textContent = `${VR.formatHours(s.today_working_hours)} logged today`;

      document.getElementById('kpiPendingTasks').textContent = VR.formatNumber(s.pending_tasks);
      document.getElementById('kpiInProgressMeta').textContent = `${s.in_progress_tasks} in progress • ${s.completed_tasks} completed`;

      document.getElementById('kpiTotalErrors').textContent = VR.formatNumber(s.total_errors);
      document.getElementById('kpiOpenErrorsMeta').textContent = `${s.open_errors} open • ${s.resolved_errors} resolved`;

      renderTrendChart(data.dailyTrend);
      document.getElementById('dashAnnouncements').innerHTML = renderAnnouncementsHtml(data.announcements.slice(0, 3));

      // Today's Daily Work Summary
      const todayEl = document.getElementById('dashTodaySummary');
      if (!data.todayUpdates.length) {
        todayEl.innerHTML = VR.emptyState('No work updates submitted for today yet.');
      } else {
        todayEl.innerHTML = `
          <table>
            <thead>
              <tr>
                <th>Task Name</th>
                <th>Collected</th>
                <th>Completed</th>
                <th>Hours</th>
                <th>Status</th>
                <th>Description</th>
              </tr>
            </thead>
            <tbody>
              ${data.todayUpdates
                .map(
                  (u) => `
                <tr>
                  <td class="cell-main">${VR.escapeHtml(u.task_name)}</td>
                  <td>${VR.formatNumber(u.total_data_collected)}</td>
                  <td>${VR.formatNumber(u.completed_quantity)}</td>
                  <td>${VR.formatHours(u.working_hours)}</td>
                  <td>${VR.statusBadge(u.task_status)}</td>
                  <td class="cell-desc" title="${VR.escapeHtml(u.work_description)}">${VR.escapeHtml(u.work_description)}</td>
                </tr>`
                )
                .join('')}
            </tbody>
          </table>`;
      }

      // Recent updates
      const recentUpdEl = document.getElementById('dashRecentUpdates');
      if (!data.recentUpdates.length) {
        recentUpdEl.innerHTML = VR.emptyState('No work updates submitted yet.');
      } else {
        recentUpdEl.innerHTML = `
          <table>
            <thead>
              <tr>
                <th>Date</th>
                <th>Task</th>
                <th>Collected</th>
                <th>Hours</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              ${data.recentUpdates
                .map(
                  (u) => `
                <tr>
                  <td>${VR.formatDate(u.work_date)}</td>
                  <td>
                    <div class="cell-main">${VR.escapeHtml(u.task_name)}</div>
                    ${u.admin_note ? `<div class="cell-sub">Admin note added</div>` : ''}
                  </td>
                  <td>${VR.formatNumber(u.completed_quantity)} / ${VR.formatNumber(u.total_data_collected)}</td>
                  <td>${VR.formatHours(u.working_hours)}</td>
                  <td>${VR.statusBadge(u.task_status)}</td>
                </tr>`
                )
                .join('')}
            </tbody>
          </table>`;
      }

      // Recent errors
      const recentErrEl = document.getElementById('dashRecentErrors');
      if (!data.recentErrors.length) {
        recentErrEl.innerHTML = VR.emptyState('No errors reported yet.');
      } else {
        recentErrEl.innerHTML = `
          <table>
            <thead>
              <tr>
                <th>Error</th>
                <th>Category</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              ${data.recentErrors
                .map(
                  (e) => `
                <tr>
                  <td>
                    <div class="cell-main">${VR.escapeHtml(e.title)}</div>
                    <div class="cell-sub">${VR.escapeHtml(e.task_name)} • ${VR.formatDateTime(e.reported_at)}</div>
                  </td>
                  <td>${VR.escapeHtml(e.category)}</td>
                  <td>${VR.statusBadge(e.status)}</td>
                </tr>`
                )
                .join('')}
            </tbody>
          </table>`;
      }
    } catch (err) {
      VR.showToast(err.message, 'error');
    }
  }

  function updatePreviewBar() {
    const total = Number(document.getElementById('wuTotalCollected').value || 0);
    const done = Number(document.getElementById('wuCompletedQty').value || 0);
    const pct = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0;
    document.getElementById('wuPreviewPct').textContent = done > total ? 'Invalid (> total)' : `${pct}%`;
    document.getElementById('wuPreviewBar').style.width = `${pct}%`;
  }

  function initWorkUpdateForm() {
    const form = document.getElementById('workUpdateForm');
    const errEl = document.getElementById('workUpdateError');
    const btn = document.getElementById('wuSubmitBtn');

    document.getElementById('wuDate').value = VR.getTodayYMD();
    document.getElementById('wuDate').max = VR.getTodayYMD();
    document.getElementById('wuEmployeeName').value = currentUser.full_name;

    document.getElementById('wuTotalCollected').addEventListener('input', updatePreviewBar);
    document.getElementById('wuCompletedQty').addEventListener('input', updatePreviewBar);

    form.addEventListener('reset', () => {
      setTimeout(() => {
        document.getElementById('wuDate').value = VR.getTodayYMD();
        document.getElementById('wuEmployeeName').value = currentUser.full_name;
        VR.showFormError(errEl, '');
        updatePreviewBar();
      }, 0);
    });

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      VR.showFormError(errEl, '');

      const payload = {
        work_date: document.getElementById('wuDate').value,
        task_name: document.getElementById('wuTaskName').value.trim(),
        total_data_collected: document.getElementById('wuTotalCollected').value,
        completed_quantity: document.getElementById('wuCompletedQty').value,
        working_hours: document.getElementById('wuHours').value,
        task_status: document.getElementById('wuStatus').value,
        work_description: document.getElementById('wuDescription').value.trim()
      };

      if (!payload.work_date) return VR.showFormError(errEl, 'Please select a date.');
      if (payload.task_name.length < 2) return VR.showFormError(errEl, 'Task name must be at least 2 characters.');
      if (payload.total_data_collected === '' || Number(payload.total_data_collected) < 0) {
        return VR.showFormError(errEl, 'Please enter a valid total data collected.');
      }
      if (payload.completed_quantity === '' || Number(payload.completed_quantity) < 0) {
        return VR.showFormError(errEl, 'Please enter a valid completed quantity.');
      }
      if (Number(payload.completed_quantity) > Number(payload.total_data_collected)) {
        return VR.showFormError(errEl, 'Completed quantity cannot exceed total data collected.');
      }
      const hrs = Number(payload.working_hours);
      if (!hrs || hrs < 0.1 || hrs > 24) {
        return VR.showFormError(errEl, 'Working hours must be between 0.1 and 24.');
      }
      if (payload.work_description.length < 5) {
        return VR.showFormError(errEl, 'Work description must be at least 5 characters.');
      }

      try {
        VR.setButtonLoading(btn, true, 'Submitting...');
        await VR.apiFetch('/api/employee/work-updates', {
          method: 'POST',
          body: {
            ...payload,
            total_data_collected: Number(payload.total_data_collected),
            completed_quantity: Number(payload.completed_quantity),
            working_hours: hrs
          }
        });
        VR.showToast('Daily work update submitted successfully.');
        form.reset();
        switchView('dashboard');
      } catch (err) {
        VR.showFormError(errEl, err.message);
      } finally {
        VR.setButtonLoading(btn, false);
      }
    });
  }

  async function loadWorkHistory() {
    const params = new URLSearchParams();
    const search = document.getElementById('histSearch').value.trim();
    const status = document.getElementById('histStatus').value;
    const from = document.getElementById('histFrom').value;
    const to = document.getElementById('histTo').value;
    if (search) params.set('search', search);
    if (status) params.set('status', status);
    if (from) params.set('from', from);
    if (to) params.set('to', to);

    try {
      const data = await VR.apiFetch(`/api/employee/work-updates?${params.toString()}`);
      cachedUpdates = data.updates || [];
      const wrap = document.getElementById('historyTableWrap');

      if (!cachedUpdates.length) {
        wrap.innerHTML = VR.emptyState('No work records match your filters.');
        return;
      }

      wrap.innerHTML = `
        <table>
          <thead>
            <tr>
              <th>Date</th>
              <th>Task Name</th>
              <th>Collected</th>
              <th>Completed</th>
              <th>Hours</th>
              <th>Status</th>
              <th>Description</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            ${cachedUpdates
              .map(
                (u) => `
              <tr>
                <td style="white-space:nowrap;">${VR.formatDate(u.work_date)}</td>
                <td>
                  <div class="cell-main">${VR.escapeHtml(u.task_name)}</div>
                  ${u.admin_note ? `<div class="cell-sub" style="color:var(--primary);">Note: ${VR.escapeHtml(u.admin_note)}</div>` : ''}
                </td>
                <td>${VR.formatNumber(u.total_data_collected)}</td>
                <td>${VR.formatNumber(u.completed_quantity)}</td>
                <td style="white-space:nowrap;">${VR.formatHours(u.working_hours)}</td>
                <td>${VR.statusBadge(u.task_status)}</td>
                <td class="cell-desc" title="${VR.escapeHtml(u.work_description)}">${VR.escapeHtml(u.work_description)}</td>
                <td>
                  <div class="table-actions">
                    <button type="button" class="btn btn-secondary btn-sm" data-edit-update="${u.id}">Edit</button>
                    <button type="button" class="btn btn-danger-outline btn-sm" data-delete-update="${u.id}">Delete</button>
                  </div>
                </td>
              </tr>`
              )
              .join('')}
          </tbody>
        </table>`;
    } catch (err) {
      VR.showToast(err.message, 'error');
    }
  }

  function openEditUpdateModal(update) {
    VR.openModal({
      title: 'Edit Work Update',
      bodyHtml: `
        <div id="editWuErr" class="form-error"></div>
        <form id="editWuForm" novalidate>
          <div class="form-grid">
            <div class="form-group">
              <label class="form-label" for="editWuDate">Date *</label>
              <input type="date" id="editWuDate" class="form-control" value="${VR.escapeHtml(update.work_date)}" max="${VR.getTodayYMD()}" required />
            </div>
            <div class="form-group">
              <label class="form-label" for="editWuStatus">Task Status *</label>
              <select id="editWuStatus" class="form-control" required>
                ${['Pending', 'In Progress', 'Completed', 'Blocked']
                  .map((s) => `<option value="${s}" ${update.task_status === s ? 'selected' : ''}>${s}</option>`)
                  .join('')}
              </select>
            </div>
            <div class="form-group full">
              <label class="form-label" for="editWuTask">Task Name *</label>
              <input type="text" id="editWuTask" class="form-control" value="${VR.escapeHtml(update.task_name)}" maxlength="160" required />
            </div>
            <div class="form-group">
              <label class="form-label" for="editWuTotal">Total Collected *</label>
              <input type="number" id="editWuTotal" class="form-control" min="0" value="${Number(update.total_data_collected)}" required />
            </div>
            <div class="form-group">
              <label class="form-label" for="editWuDone">Completed Qty *</label>
              <input type="number" id="editWuDone" class="form-control" min="0" value="${Number(update.completed_quantity)}" required />
            </div>
            <div class="form-group full">
              <label class="form-label" for="editWuHours">Working Hours *</label>
              <input type="number" id="editWuHours" class="form-control" min="0.1" max="24" step="0.25" value="${Number(update.working_hours)}" required />
            </div>
            <div class="form-group full">
              <label class="form-label" for="editWuDesc">Work Description *</label>
              <textarea id="editWuDesc" class="form-control" maxlength="2000" required>${VR.escapeHtml(update.work_description)}</textarea>
            </div>
          </div>
          ${update.admin_note ? `<div class="inline-note"><strong>Admin Note:</strong> ${VR.escapeHtml(update.admin_note)}</div>` : ''}
        </form>
      `,
      footerHtml: `
        <button type="button" class="btn btn-secondary" id="editWuCancel">Cancel</button>
        <button type="button" class="btn btn-primary" id="editWuSave">Save Changes</button>
      `
    });

    document.getElementById('editWuCancel').addEventListener('click', VR.closeModal);
    document.getElementById('editWuSave').addEventListener('click', async () => {
      const errEl = document.getElementById('editWuErr');
      const saveBtn = document.getElementById('editWuSave');
      VR.showFormError(errEl, '');

      const body = {
        work_date: document.getElementById('editWuDate').value,
        task_name: document.getElementById('editWuTask').value.trim(),
        total_data_collected: Number(document.getElementById('editWuTotal').value),
        completed_quantity: Number(document.getElementById('editWuDone').value),
        working_hours: Number(document.getElementById('editWuHours').value),
        task_status: document.getElementById('editWuStatus').value,
        work_description: document.getElementById('editWuDesc').value.trim()
      };

      if (body.completed_quantity > body.total_data_collected) {
        return VR.showFormError(errEl, 'Completed quantity cannot exceed total data collected.');
      }
      try {
        VR.setButtonLoading(saveBtn, true, 'Saving...');
        await VR.apiFetch(`/api/employee/work-updates/${update.id}`, { method: 'PUT', body });
        VR.closeModal();
        VR.showToast('Work update saved.');
        loadWorkHistory();
      } catch (err) {
        VR.showFormError(errEl, err.message);
      } finally {
        VR.setButtonLoading(saveBtn, false);
      }
    });
  }

  function initErrorForm() {
    const form = document.getElementById('errorReportForm');
    const errEl = document.getElementById('errFormError');
    const btn = document.getElementById('erSubmitBtn');
    const fileInput = document.getElementById('erScreenshot');
    const preview = document.getElementById('erFilePreview');
    const previewImg = document.getElementById('erPreviewImg');
    const previewName = document.getElementById('erPreviewName');

    document.getElementById('erDateTime').value = VR.getNowDateTimeLocal();

    function clearPreview() {
      fileInput.value = '';
      preview.classList.remove('show');
      previewImg.removeAttribute('src');
      previewName.textContent = '';
    }

    document.getElementById('erRemoveFileBtn').addEventListener('click', clearPreview);

    fileInput.addEventListener('change', () => {
      const file = fileInput.files && fileInput.files[0];
      if (!file) {
        clearPreview();
        return;
      }
      if (file.size > 5 * 1024 * 1024) {
        VR.showFormError(errEl, 'Screenshot file must be 5 MB or smaller.');
        clearPreview();
        return;
      }
      VR.showFormError(errEl, '');
      const reader = new FileReader();
      reader.onload = (ev) => {
        previewImg.src = ev.target.result;
        previewName.textContent = `${file.name} (${Math.round(file.size / 1024)} KB)`;
        preview.classList.add('show');
      };
      reader.readAsDataURL(file);
    });

    form.addEventListener('reset', () => {
      setTimeout(() => {
        document.getElementById('erDateTime').value = VR.getNowDateTimeLocal();
        clearPreview();
        VR.showFormError(errEl, '');
      }, 0);
    });

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      VR.showFormError(errEl, '');

      const title = document.getElementById('erTitle').value.trim();
      const taskName = document.getElementById('erTaskName').value.trim();
      const category = document.getElementById('erCategory').value;
      const reportedAt = document.getElementById('erDateTime').value;
      const description = document.getElementById('erDescription').value.trim();

      if (title.length < 3) return VR.showFormError(errEl, 'Error title must be at least 3 characters.');
      if (taskName.length < 2) return VR.showFormError(errEl, 'Task name must be at least 2 characters.');
      if (!reportedAt) return VR.showFormError(errEl, 'Please choose the date and time.');
      if (description.length < 5) return VR.showFormError(errEl, 'Description must be at least 5 characters.');

      const formData = new FormData();
      formData.append('title', title);
      formData.append('task_name', taskName);
      formData.append('category', category);
      formData.append('reported_at', reportedAt);
      formData.append('description', description);
      if (fileInput.files && fileInput.files[0]) {
        formData.append('screenshot', fileInput.files[0]);
      }

      try {
        VR.setButtonLoading(btn, true, 'Submitting...');
        await VR.apiFetch('/api/employee/errors', { method: 'POST', body: formData });
        VR.showToast('Error report submitted successfully.');
        form.reset();
        loadErrors();
      } catch (err) {
        VR.showFormError(errEl, err.message);
      } finally {
        VR.setButtonLoading(btn, false);
      }
    });
  }

  async function loadErrors() {
    const params = new URLSearchParams();
    const search = document.getElementById('erSearch').value.trim();
    const status = document.getElementById('erFilterStatus').value;
    const category = document.getElementById('erFilterCategory').value;
    if (search) params.set('search', search);
    if (status) params.set('status', status);
    if (category) params.set('category', category);

    try {
      const data = await VR.apiFetch(`/api/employee/errors?${params.toString()}`);
      cachedErrors = data.errors || [];
      const wrap = document.getElementById('errorsTableWrap');

      if (!cachedErrors.length) {
        wrap.innerHTML = VR.emptyState('No reported errors found.');
        return;
      }

      wrap.innerHTML = `
        <table>
          <thead>
            <tr>
              <th>Date &amp; Time</th>
              <th>Error Title</th>
              <th>Task Name</th>
              <th>Category</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            ${cachedErrors
              .map(
                (er) => `
              <tr>
                <td style="white-space:nowrap;">${VR.formatDateTime(er.reported_at)}</td>
                <td>
                  <div class="cell-main">${VR.escapeHtml(er.title)}</div>
                  ${er.admin_response ? `<div class="cell-sub" style="color:var(--primary);">Admin replied</div>` : ''}
                </td>
                <td>${VR.escapeHtml(er.task_name)}</td>
                <td>${VR.escapeHtml(er.category)}</td>
                <td>${VR.statusBadge(er.status)}</td>
                <td>
                  <div class="table-actions">
                    <button type="button" class="btn btn-secondary btn-sm" data-view-error="${er.id}">View</button>
                    ${er.status === 'Open' ? `<button type="button" class="btn btn-danger-outline btn-sm" data-delete-error="${er.id}">Delete</button>` : ''}
                  </div>
                </td>
              </tr>`
              )
              .join('')}
          </tbody>
        </table>`;
    } catch (err) {
      VR.showToast(err.message, 'error');
    }
  }

  function openErrorDetailModal(er) {
    VR.openModal({
      title: er.title,
      bodyHtml: `
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:14px;">
          ${VR.statusBadge(er.status)}
          <span class="badge badge-muted">${VR.escapeHtml(er.category)}</span>
          <span class="badge badge-muted">${VR.formatDateTime(er.reported_at)}</span>
        </div>
        <div class="meta-box mb-20" style="margin-bottom:14px;">
          <div class="meta-box-label">Task Name</div>
          <div class="meta-box-value">${VR.escapeHtml(er.task_name)}</div>
        </div>
        <div class="form-group">
          <div class="form-label">Description</div>
          <p style="white-space:pre-wrap;color:var(--text-secondary);">${VR.escapeHtml(er.description)}</p>
        </div>
        ${er.screenshot_path
          ? `<div class="form-group">
               <div class="form-label">Attached Screenshot (${VR.escapeHtml(er.screenshot_original_name || 'image')})</div>
               <img class="screenshot-full" src="/api/uploads/${encodeURIComponent(er.screenshot_path)}" alt="Error screenshot" />
             </div>`
          : ''}
        ${er.admin_response
          ? `<div class="inline-note"><strong>Admin Response:</strong><br/>${VR.escapeHtml(er.admin_response)}</div>`
          : `<p class="cell-sub mt-12">No admin response yet.</p>`}
      `,
      footerHtml: `<button type="button" class="btn btn-primary" id="errDetailClose">Close</button>`
    });
    document.getElementById('errDetailClose').addEventListener('click', VR.closeModal);
  }

  async function loadAnnouncements() {
    try {
      const data = await VR.apiFetch('/api/employee/announcements');
      document.getElementById('announcementsList').innerHTML = renderAnnouncementsHtml(data.announcements);
    } catch (err) {
      VR.showToast(err.message, 'error');
    }
  }

  function wireEvents() {
    document.querySelectorAll('.nav-item').forEach((btn) => {
      btn.addEventListener('click', () => switchView(btn.getAttribute('data-view')));
    });
    document.addEventListener('click', async (e) => {
      const gotoBtn = e.target.closest('[data-goto]');
      if (gotoBtn) {
        switchView(gotoBtn.getAttribute('data-goto'));
        return;
      }

      const editWu = e.target.closest('[data-edit-update]');
      if (editWu) {
        const id = Number(editWu.getAttribute('data-edit-update'));
        const item = cachedUpdates.find((u) => u.id === id);
        if (item) openEditUpdateModal(item);
        return;
      }

      const delWu = e.target.closest('[data-delete-update]');
      if (delWu) {
        const id = Number(delWu.getAttribute('data-delete-update'));
        const ok = await VR.confirmDialog({
          title: 'Delete Work Update',
          message: 'Are you sure you want to permanently delete this work update?',
          confirmText: 'Delete',
          danger: true
        });
        if (!ok) return;
        try {
          await VR.apiFetch(`/api/employee/work-updates/${id}`, { method: 'DELETE' });
          VR.showToast('Work update deleted.');
          loadWorkHistory();
        } catch (err) {
          VR.showToast(err.message, 'error');
        }
        return;
      }

      const viewErr = e.target.closest('[data-view-error]');
      if (viewErr) {
        const id = Number(viewErr.getAttribute('data-view-error'));
        const er = cachedErrors.find((x) => x.id === id);
        if (er) openErrorDetailModal(er);
        return;
      }

      const delErr = e.target.closest('[data-delete-error]');
      if (delErr) {
        const id = Number(delErr.getAttribute('data-delete-error'));
        const ok = await VR.confirmDialog({
          title: 'Delete Error Report',
          message: 'Delete this open error report?',
          confirmText: 'Delete',
          danger: true
        });
        if (!ok) return;
        try {
          await VR.apiFetch(`/api/employee/errors/${id}`, { method: 'DELETE' });
          VR.showToast('Error report deleted.');
          loadErrors();
        } catch (err) {
          VR.showToast(err.message, 'error');
        }
      }
    });

    document.getElementById('refreshBtn').addEventListener('click', () => {
      switchView(currentView);
      VR.showToast('Data refreshed.', 'success');
    });

    let histTimer;
    document.getElementById('histSearch').addEventListener('input', () => {
      clearTimeout(histTimer);
      histTimer = setTimeout(loadWorkHistory, 250);
    });
    ['histStatus', 'histFrom', 'histTo'].forEach((id) => {
      document.getElementById(id).addEventListener('change', loadWorkHistory);
    });
    document.getElementById('histClearBtn').addEventListener('click', () => {
      document.getElementById('histSearch').value = '';
      document.getElementById('histStatus').value = '';
      document.getElementById('histFrom').value = '';
      document.getElementById('histTo').value = '';
      loadWorkHistory();
    });

    let errTimer;
    document.getElementById('erSearch').addEventListener('input', () => {
      clearTimeout(errTimer);
      errTimer = setTimeout(loadErrors, 250);
    });
    ['erFilterStatus', 'erFilterCategory'].forEach((id) => {
      document.getElementById(id).addEventListener('change', loadErrors);
    });

    window.addEventListener('vr:themechange', () => {
      if (currentView === 'dashboard') renderTrendChart(lastTrendData);
    });
  }

  async function init() {
    VR.initTheme();
    VR.initPasswordToggles();
    VR.initSidebar();
    VR.bindLogout('logoutBtn', '/employee-login');

    try {
      const res = await VR.apiFetch('/api/auth/me');
      if (!res || !res.user) {
        window.location.href = '/employee-login';
        return;
      }
      currentUser = res.user;
      if (currentUser.role === 'admin') {
        window.location.href = '/admin';
        return;
      }
    } catch {
      window.location.href = '/employee-login';
      return;
    }

    VR.populateUserChrome(currentUser);
    VR.initProfileForms((updated) => {
      currentUser = updated;
      document.getElementById('wuEmployeeName').value = updated.full_name;
      document.getElementById('welcomeHeading').textContent = `Welcome back, ${updated.full_name}`;
    });
    initWorkUpdateForm();
    initErrorForm();
    wireEvents();
    loadDashboard();
  }

  init();
})();
