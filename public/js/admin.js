(() => {
  let currentUser = null;
  let currentView = 'dashboard';
  let charts = {};
  let cachedEmployees = [];
  let cachedUpdates = [];
  let cachedErrors = [];
  let cachedAnnouncements = [];
  let lastDashData = null;
  let lastReportData = null;

  const VIEW_TITLES = {
    dashboard: 'Admin Dashboard',
    employees: 'Employees',
    updates: 'Work Updates',
    errors: 'Error Reports',
    reports: 'Reports & Analytics',
    announcements: 'Announcements',
    profile: 'My Profile'
  };

  function destroyChart(key) {
    if (charts[key]) {
      charts[key].destroy();
      charts[key] = null;
    }
  }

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
    else if (viewName === 'employees') loadEmployees();
    else if (viewName === 'updates') loadAllUpdates();
    else if (viewName === 'errors') loadAllErrors();
    else if (viewName === 'reports') loadReports();
    else if (viewName === 'announcements') loadAnnouncements();
  }

  function renderDashboardCharts(data) {
    lastDashData = data;
    const colors = VR.getChartColors();

    // Daily trend
    destroyChart('dashDaily');
    const dailyCanvas = document.getElementById('adminDailyChart');
    if (dailyCanvas) {
      const trend = data.dailyTrend || [];
      charts.dashDaily = new Chart(dailyCanvas, {
        type: 'line',
        data: {
          labels: trend.length ? trend.map((r) => VR.formatDate(r.work_date)) : ['No data'],
          datasets: [
            {
              label: 'Data Collected',
              data: trend.length ? trend.map((r) => Number(r.data_collected || 0)) : [0],
              borderColor: colors.primary,
              backgroundColor: colors.primaryFill,
              fill: true,
              tension: 0.25,
              borderWidth: 2
            },
            {
              label: 'Completed Qty',
              data: trend.length ? trend.map((r) => Number(r.completed_quantity || 0)) : [0],
              borderColor: colors.success,
              backgroundColor: 'transparent',
              tension: 0.25,
              borderWidth: 2
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: { legend: { labels: { color: colors.text, boxWidth: 12 } } },
          scales: {
            x: { ticks: { color: colors.text }, grid: { display: false } },
            y: { beginAtZero: true, ticks: { color: colors.text, precision: 0 }, grid: { color: colors.grid } }
          }
        }
      });
    }

    // Status chart
    destroyChart('dashStatus');
    const statusCanvas = document.getElementById('adminStatusChart');
    if (statusCanvas) {
      const s = data.summary;
      charts.dashStatus = new Chart(statusCanvas, {
        type: 'doughnut',
        data: {
          labels: ['Completed', 'In Progress', 'Pending', 'Blocked'],
          datasets: [
            {
              data: [s.completed_tasks, s.in_progress_tasks, s.pending_tasks, s.blocked_tasks],
              backgroundColor: [colors.success, colors.info, colors.warning, colors.danger],
              borderWidth: 0
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: { legend: { position: 'bottom', labels: { color: colors.text, boxWidth: 12 } } }
        }
      });
    }
  }

  async function loadDashboard() {
    try {
      const data = await VR.apiFetch('/api/admin/dashboard');
      const s = data.summary;

      document.getElementById('adminDashDate').textContent = `Today: ${VR.formatDate(data.today)} • Real-time summary from employee-submitted records.`;
      document.getElementById('akpiEmployees').textContent = VR.formatNumber(s.total_employees);
      document.getElementById('akpiActiveEmployeesMeta').textContent = `${s.active_employees} active accounts`;

      document.getElementById('akpiTotalData').textContent = VR.formatNumber(s.total_data_collected);
      document.getElementById('akpiCompletionMeta').textContent = `${VR.formatNumber(s.total_completed_quantity)} completed (${s.completion_rate}%)`;
      document.getElementById('akpiCompletionBar').style.width = `${Math.min(100, s.completion_rate)}%`;

      document.getElementById('akpiTotalHours').textContent = VR.formatHours(s.total_working_hours);
      document.getElementById('akpiTodayHoursMeta').textContent = `${VR.formatHours(s.today_working_hours)} today • ${s.today_updates} updates today`;

      document.getElementById('akpiCompletedTasks').textContent = VR.formatNumber(s.completed_tasks);
      document.getElementById('akpiPendingMeta').textContent = `${s.pending_tasks} pending • ${s.in_progress_tasks} in progress`;

      document.getElementById('akpiTotalErrors').textContent = VR.formatNumber(s.total_errors);
      document.getElementById('akpiOpenErrorsMeta').textContent = `${s.open_errors} open • ${s.resolved_errors} resolved`;

      renderDashboardCharts(data);

      // Recent updates
      const updEl = document.getElementById('adminDashUpdates');
      if (!data.recentUpdates.length) {
        updEl.innerHTML = VR.emptyState('No daily work updates submitted yet.');
      } else {
        updEl.innerHTML = `
          <table>
            <thead>
              <tr>
                <th>Employee</th>
                <th>Task</th>
                <th>Date</th>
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
                  <td><div class="cell-main">${VR.escapeHtml(u.employee_name)}</div><div class="cell-sub">${VR.escapeHtml(u.employee_code)}</div></td>
                  <td>${VR.escapeHtml(u.task_name)}</td>
                  <td style="white-space:nowrap;">${VR.formatDate(u.work_date)}</td>
                  <td>${VR.formatNumber(u.completed_quantity)} / ${VR.formatNumber(u.total_data_collected)}</td>
                  <td style="white-space:nowrap;">${VR.formatHours(u.working_hours)}</td>
                  <td>${VR.statusBadge(u.task_status)}</td>
                </tr>`
                )
                .join('')}
            </tbody>
          </table>`;
      }

      // Top employees
      const topEl = document.getElementById('adminDashTopEmployees');
      if (!data.topEmployees.length) {
        topEl.innerHTML = VR.emptyState('No employee accounts yet. Click "+ Add Employee" to get started.');
      } else {
        topEl.innerHTML = `
          <table>
            <thead>
              <tr>
                <th>Employee</th>
                <th>Collected</th>
                <th>Hours</th>
              </tr>
            </thead>
            <tbody>
              ${data.topEmployees
                .map(
                  (e) => `
                <tr>
                  <td>
                    <div class="cell-main">${VR.escapeHtml(e.full_name)}</div>
                    <div class="cell-sub">${VR.escapeHtml(e.employee_code)} • ${e.completed_tasks} done</div>
                  </td>
                  <td>${VR.formatNumber(e.total_data_collected)}</td>
                  <td style="white-space:nowrap;">${VR.formatHours(e.total_working_hours)}</td>
                </tr>`
                )
                .join('')}
            </tbody>
          </table>`;
      }

      // Recent errors
      const errEl = document.getElementById('adminDashErrors');
      if (!data.recentErrors.length) {
        errEl.innerHTML = VR.emptyState('No errors reported.');
      } else {
        errEl.innerHTML = `
          <table>
            <thead>
              <tr>
                <th>Reported</th>
                <th>Employee</th>
                <th>Error Title</th>
                <th>Category</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              ${data.recentErrors
                .map(
                  (er) => `
                <tr>
                  <td style="white-space:nowrap;">${VR.formatDateTime(er.reported_at)}</td>
                  <td>${VR.escapeHtml(er.employee_name)}</td>
                  <td><div class="cell-main">${VR.escapeHtml(er.title)}</div><div class="cell-sub">${VR.escapeHtml(er.task_name)}</div></td>
                  <td>${VR.escapeHtml(er.category)}</td>
                  <td>${VR.statusBadge(er.status)}</td>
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

  async function populateEmployeeDropdowns() {
    try {
      const data = await VR.apiFetch('/api/admin/employees');
      const list = data.employees || [];
      ['updFilterEmp', 'errFilterEmp', 'repEmployee'].forEach((selectId) => {
        const sel = document.getElementById(selectId);
        if (!sel) return;
        const currentVal = sel.value;
        sel.innerHTML = `<option value="">All Employees</option>` +
          list.map((e) => `<option value="${e.id}">${VR.escapeHtml(e.full_name)} (${VR.escapeHtml(e.employee_code)})</option>`).join('');
        sel.value = currentVal;
      });
    } catch {
      // Ignore silently on dropdown refresh
    }
  }

  async function loadEmployees() {
    const params = new URLSearchParams();
    const search = document.getElementById('empSearch').value.trim();
    const status = document.getElementById('empFilterStatus').value;
    const dept = document.getElementById('empFilterDept').value;
    if (search) params.set('search', search);
    if (status) params.set('status', status);
    if (dept) params.set('department', dept);

    try {
      const data = await VR.apiFetch(`/api/admin/employees?${params.toString()}`);
      cachedEmployees = data.employees || [];

      const deptSelect = document.getElementById('empFilterDept');
      const currentDept = deptSelect.value;
      deptSelect.innerHTML = `<option value="">All Departments</option>` +
        (data.departments || []).map((d) => `<option value="${VR.escapeHtml(d)}">${VR.escapeHtml(d)}</option>`).join('');
      deptSelect.value = currentDept;

      const wrap = document.getElementById('employeesTableWrap');
      if (!cachedEmployees.length) {
        wrap.innerHTML = VR.emptyState('No employees found. Click "+ Add Employee" to create an account.');
        return;
      }

      wrap.innerHTML = `
        <table>
          <thead>
            <tr>
              <th>Employee</th>
              <th>Department</th>
              <th>Status</th>
              <th>Data Collected</th>
              <th>VR Hours</th>
              <th>Tasks (Done / Pend)</th>
              <th>Errors (Open)</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            ${cachedEmployees
              .map((e) => {
                const rate = Number(e.total_data_collected) > 0
                  ? Math.round((Number(e.total_completed_quantity) / Number(e.total_data_collected)) * 100)
                  : 0;
                return `
              <tr>
                <td>
                  <div class="cell-main">${VR.escapeHtml(e.full_name)}</div>
                  <div class="cell-sub">${VR.escapeHtml(e.employee_code)} • ${VR.escapeHtml(e.email)}</div>
                </td>
                <td>
                  <div>${VR.escapeHtml(e.department)}</div>
                  <div class="cell-sub">${VR.escapeHtml(e.designation)}</div>
                </td>
                <td>${e.is_active ? '<span class="badge badge-success">Active</span>' : '<span class="badge badge-muted">Inactive</span>'}</td>
                <td>
                  <div class="cell-main">${VR.formatNumber(e.total_data_collected)}</div>
                  <div class="progress" style="margin-top:4px;max-width:110px;"><div class="progress-bar green" style="width:${rate}%;"></div></div>
                </td>
                <td style="white-space:nowrap;">${VR.formatHours(e.total_working_hours)}</td>
                <td>${e.completed_tasks} / ${e.pending_tasks}</td>
                <td>${e.total_errors} (${e.open_errors})</td>
                <td>
                  <div class="table-actions">
                    <button type="button" class="btn btn-primary btn-sm" data-view-emp="${e.id}">Performance</button>
                    <button type="button" class="btn btn-secondary btn-sm" data-edit-emp="${e.id}">Edit</button>
                    <button type="button" class="btn btn-secondary btn-sm" data-reset-pw="${e.id}">Reset PW</button>
                  </div>
                </td>
              </tr>`;
              })
              .join('')}
          </tbody>
        </table>`;
    } catch (err) {
      VR.showToast(err.message, 'error');
    }
  }

  function openAddEmployeeModal() {
    VR.openModal({
      title: 'Create Employee Account',
      bodyHtml: `
        <div id="addEmpErr" class="form-error"></div>
        <form id="addEmpForm" novalidate>
          <div class="form-grid">
            <div class="form-group">
              <label class="form-label" for="newEmpName">Full Name *</label>
              <input type="text" id="newEmpName" class="form-control" required />
            </div>
            <div class="form-group">
              <label class="form-label" for="newEmpCode">Employee Code (Optional)</label>
              <input type="text" id="newEmpCode" class="form-control" placeholder="Auto-generated (e.g. EMP-001)" />
            </div>
            <div class="form-group full">
              <label class="form-label" for="newEmpEmail">Email Address *</label>
              <input type="email" id="newEmpEmail" class="form-control" required />
            </div>
            <div class="form-group">
              <label class="form-label" for="newEmpDept">Department</label>
              <input type="text" id="newEmpDept" class="form-control" value="VR Data Collection" />
            </div>
            <div class="form-group">
              <label class="form-label" for="newEmpDesig">Designation</label>
              <input type="text" id="newEmpDesig" class="form-control" value="VR Data Associate" />
            </div>
            <div class="form-group">
              <label class="form-label" for="newEmpPhone">Phone</label>
              <input type="tel" id="newEmpPhone" class="form-control" />
            </div>
            <div class="form-group">
              <label class="form-label" for="newEmpPass">Initial Password *</label>
              <input type="password" id="newEmpPass" class="form-control" minlength="8" placeholder="Min. 8 characters" required />
            </div>
          </div>
        </form>
      `,
      footerHtml: `
        <button type="button" class="btn btn-secondary" id="addEmpCancel">Cancel</button>
        <button type="button" class="btn btn-primary" id="addEmpSave">Create Account</button>
      `
    });

    document.getElementById('addEmpCancel').addEventListener('click', VR.closeModal);
    document.getElementById('addEmpSave').addEventListener('click', async () => {
      const errEl = document.getElementById('addEmpErr');
      const saveBtn = document.getElementById('addEmpSave');
      VR.showFormError(errEl, '');

      const body = {
        full_name: document.getElementById('newEmpName').value.trim(),
        employee_code: document.getElementById('newEmpCode').value.trim(),
        email: document.getElementById('newEmpEmail').value.trim(),
        department: document.getElementById('newEmpDept').value.trim(),
        designation: document.getElementById('newEmpDesig').value.trim(),
        phone: document.getElementById('newEmpPhone').value.trim(),
        password: document.getElementById('newEmpPass').value,
        role: 'employee'
      };

      if (body.full_name.length < 2) return VR.showFormError(errEl, 'Full name is required.');
      if (!body.email) return VR.showFormError(errEl, 'Valid email address is required.');
      if (body.password.length < 8) return VR.showFormError(errEl, 'Password must be at least 8 characters.');

      try {
        VR.setButtonLoading(saveBtn, true, 'Creating...');
        await VR.apiFetch('/api/admin/employees', { method: 'POST', body });
        VR.closeModal();
        VR.showToast('Employee account created.');
        await populateEmployeeDropdowns();
        if (currentView === 'employees') loadEmployees();
        else if (currentView === 'dashboard') loadDashboard();
      } catch (err) {
        VR.showFormError(errEl, err.message);
      } finally {
        VR.setButtonLoading(saveBtn, false);
      }
    });
  }

  function openEditEmployeeModal(emp) {
    VR.openModal({
      title: `Edit Employee — ${emp.employee_code}`,
      bodyHtml: `
        <div id="editEmpErr" class="form-error"></div>
        <div class="form-grid">
          <div class="form-group full">
            <label class="form-label" for="edEmpName">Full Name *</label>
            <input type="text" id="edEmpName" class="form-control" value="${VR.escapeHtml(emp.full_name)}" required />
          </div>
          <div class="form-group full">
            <label class="form-label" for="edEmpEmail">Email *</label>
            <input type="email" id="edEmpEmail" class="form-control" value="${VR.escapeHtml(emp.email)}" required />
          </div>
          <div class="form-group">
            <label class="form-label" for="edEmpDept">Department</label>
            <input type="text" id="edEmpDept" class="form-control" value="${VR.escapeHtml(emp.department)}" />
          </div>
          <div class="form-group">
            <label class="form-label" for="edEmpDesig">Designation</label>
            <input type="text" id="edEmpDesig" class="form-control" value="${VR.escapeHtml(emp.designation)}" />
          </div>
          <div class="form-group">
            <label class="form-label" for="edEmpPhone">Phone</label>
            <input type="tel" id="edEmpPhone" class="form-control" value="${VR.escapeHtml(emp.phone || '')}" />
          </div>
          <div class="form-group">
            <label class="form-label" for="edEmpActive">Account Status</label>
            <select id="edEmpActive" class="form-control">
              <option value="true" ${emp.is_active ? 'selected' : ''}>Active</option>
              <option value="false" ${!emp.is_active ? 'selected' : ''}>Inactive (Blocked)</option>
            </select>
          </div>
        </div>
      `,
      footerHtml: `
        <button type="button" class="btn btn-secondary" id="edEmpCancel">Cancel</button>
        <button type="button" class="btn btn-primary" id="edEmpSave">Save Changes</button>
      `
    });

    document.getElementById('edEmpCancel').addEventListener('click', VR.closeModal);
    document.getElementById('edEmpSave').addEventListener('click', async () => {
      const errEl = document.getElementById('editEmpErr');
      const saveBtn = document.getElementById('edEmpSave');
      VR.showFormError(errEl, '');

      const body = {
        full_name: document.getElementById('edEmpName').value.trim(),
        email: document.getElementById('edEmpEmail').value.trim(),
        department: document.getElementById('edEmpDept').value.trim(),
        designation: document.getElementById('edEmpDesig').value.trim(),
        phone: document.getElementById('edEmpPhone').value.trim(),
        is_active: document.getElementById('edEmpActive').value === 'true'
      };

      try {
        VR.setButtonLoading(saveBtn, true, 'Saving...');
        await VR.apiFetch(`/api/admin/employees/${emp.id}`, { method: 'PUT', body });
        VR.closeModal();
        VR.showToast('Employee account updated.');
        await populateEmployeeDropdowns();
        loadEmployees();
      } catch (err) {
        VR.showFormError(errEl, err.message);
      } finally {
        VR.setButtonLoading(saveBtn, false);
      }
    });
  }

  function openResetPasswordModal(emp) {
    VR.openModal({
      title: `Reset Password — ${emp.full_name}`,
      size: 'modal-sm',
      bodyHtml: `
        <div id="rpErr" class="form-error"></div>
        <div class="form-group">
          <label class="form-label" for="rpNewPassword">New Password *</label>
          <input type="password" id="rpNewPassword" class="form-control" minlength="8" placeholder="Minimum 8 characters" required />
        </div>
      `,
      footerHtml: `
        <button type="button" class="btn btn-secondary" id="rpCancel">Cancel</button>
        <button type="button" class="btn btn-primary" id="rpSave">Reset Password</button>
      `
    });
    document.getElementById('rpCancel').addEventListener('click', VR.closeModal);
    document.getElementById('rpSave').addEventListener('click', async () => {
      const errEl = document.getElementById('rpErr');
      const saveBtn = document.getElementById('rpSave');
      const new_password = document.getElementById('rpNewPassword').value;
      if (new_password.length < 8) {
        return VR.showFormError(errEl, 'Password must be at least 8 characters.');
      }
      try {
        VR.setButtonLoading(saveBtn, true, 'Resetting...');
        await VR.apiFetch(`/api/admin/employees/${emp.id}/reset-password`, {
          method: 'PUT',
          body: { new_password }
        });
        VR.closeModal();
        VR.showToast('Employee password reset successfully.');
      } catch (err) {
        VR.showFormError(errEl, err.message);
      } finally {
        VR.setButtonLoading(saveBtn, false);
      }
    });
  }

  async function openEmployeePerformanceModal(empId) {
    try {
      const data = await VR.apiFetch(`/api/admin/employees/${empId}`);
      const e = data.employee;
      const s = data.summary;

      const updatesHtml = data.updates.length
        ? `<div class="table-wrap"><table><thead><tr><th>Date</th><th>Task</th><th>Collected</th><th>Hours</th><th>Status</th></tr></thead><tbody>` +
          data.updates
            .slice(0, 15)
            .map(
              (u) => `<tr>
                <td style="white-space:nowrap;">${VR.formatDate(u.work_date)}</td>
                <td>${VR.escapeHtml(u.task_name)}</td>
                <td>${VR.formatNumber(u.completed_quantity)} / ${VR.formatNumber(u.total_data_collected)}</td>
                <td>${VR.formatHours(u.working_hours)}</td>
                <td>${VR.statusBadge(u.task_status)}</td>
              </tr>`
            )
            .join('') +
          `</tbody></table></div>`
        : VR.emptyState('No work updates submitted yet.');

      const errorsHtml = data.errors.length
        ? `<div class="table-wrap"><table><thead><tr><th>Date</th><th>Error</th><th>Category</th><th>Status</th></tr></thead><tbody>` +
          data.errors
            .slice(0, 10)
            .map(
              (er) => `<tr>
                <td style="white-space:nowrap;">${VR.formatDateTime(er.reported_at)}</td>
                <td>${VR.escapeHtml(er.title)}</td>
                <td>${VR.escapeHtml(er.category)}</td>
                <td>${VR.statusBadge(er.status)}</td>
              </tr>`
            )
            .join('') +
          `</tbody></table></div>`
        : VR.emptyState('No errors reported by this employee.');

      VR.openModal({
        title: `${e.full_name} (${e.employee_code}) — Performance`,
        size: 'modal-lg',
        bodyHtml: `
          <div style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:16px;">
            ${e.is_active ? '<span class="badge badge-success">Active</span>' : '<span class="badge badge-muted">Inactive</span>'}
            <span class="badge badge-muted">${VR.escapeHtml(e.department)}</span>
            <span class="badge badge-muted">${VR.escapeHtml(e.designation)}</span>
            <span class="badge badge-muted">${VR.escapeHtml(e.email)}</span>
          </div>
          <div class="kpi-grid" style="grid-template-columns:repeat(auto-fit,minmax(140px,1fr));">
            <div class="meta-box"><div class="meta-box-label">Collected</div><div class="meta-box-value">${VR.formatNumber(s.total_data_collected)}</div></div>
            <div class="meta-box"><div class="meta-box-label">Completion</div><div class="meta-box-value">${s.completion_rate}%</div></div>
            <div class="meta-box"><div class="meta-box-label">VR Hours</div><div class="meta-box-value">${VR.formatHours(s.total_working_hours)}</div></div>
            <div class="meta-box"><div class="meta-box-label">Tasks Done</div><div class="meta-box-value">${s.completed_tasks}</div></div>
            <div class="meta-box"><div class="meta-box-label">Errors (Open)</div><div class="meta-box-value">${s.total_errors} (${s.open_errors})</div></div>
          </div>
          <h4 class="mt-16" style="margin-bottom:8px;">Recent Work Updates</h4>
          ${updatesHtml}
          <h4 class="mt-20" style="margin-bottom:8px;">Reported Errors</h4>
          ${errorsHtml}
        `,
        footerHtml: `<button type="button" class="btn btn-primary" id="empPerfClose">Close</button>`
      });
      document.getElementById('empPerfClose').addEventListener('click', VR.closeModal);
    } catch (err) {
      VR.showToast(err.message, 'error');
    }
  }

  async function loadAllUpdates() {
    const params = new URLSearchParams();
    const search = document.getElementById('updSearch').value.trim();
    const empId = document.getElementById('updFilterEmp').value;
    const status = document.getElementById('updFilterStatus').value;
    const from = document.getElementById('updFrom').value;
    const to = document.getElementById('updTo').value;
    if (search) params.set('search', search);
    if (empId) params.set('employee_id', empId);
    if (status) params.set('status', status);
    if (from) params.set('from', from);
    if (to) params.set('to', to);

    try {
      const data = await VR.apiFetch(`/api/admin/work-updates?${params.toString()}`);
      cachedUpdates = data.updates || [];
      const wrap = document.getElementById('adminUpdatesTableWrap');

      if (!cachedUpdates.length) {
        wrap.innerHTML = VR.emptyState('No work updates match your filters.');
        return;
      }

      wrap.innerHTML = `
        <table>
          <thead>
            <tr>
              <th>Date</th>
              <th>Employee</th>
              <th>Task Name</th>
              <th>Collected</th>
              <th>Completed</th>
              <th>Hours</th>
              <th>Status</th>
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
                  <div class="cell-main">${VR.escapeHtml(u.employee_name)}</div>
                  <div class="cell-sub">${VR.escapeHtml(u.employee_code)}</div>
                </td>
                <td>
                  <div class="cell-main">${VR.escapeHtml(u.task_name)}</div>
                  <div class="cell-sub cell-desc" title="${VR.escapeHtml(u.work_description)}">${VR.escapeHtml(u.work_description)}</div>
                </td>
                <td>${VR.formatNumber(u.total_data_collected)}</td>
                <td>${VR.formatNumber(u.completed_quantity)}</td>
                <td style="white-space:nowrap;">${VR.formatHours(u.working_hours)}</td>
                <td>${VR.statusBadge(u.task_status)}</td>
                <td>
                  <div class="table-actions">
                    <button type="button" class="btn btn-primary btn-sm" data-review-update="${u.id}">Review</button>
                    <button type="button" class="btn btn-danger-outline btn-sm" data-admin-del-update="${u.id}">Delete</button>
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

  function openReviewUpdateModal(u) {
    VR.openModal({
      title: `Review Work Update — ${u.employee_name}`,
      bodyHtml: `
        <div id="revWuErr" class="form-error"></div>
        <div class="profile-meta-grid">
          <div class="meta-box"><div class="meta-box-label">Date</div><div class="meta-box-value">${VR.formatDate(u.work_date)}</div></div>
          <div class="meta-box"><div class="meta-box-label">Data Collected</div><div class="meta-box-value">${VR.formatNumber(u.completed_quantity)} / ${VR.formatNumber(u.total_data_collected)}</div></div>
          <div class="meta-box"><div class="meta-box-label">VR Hours</div><div class="meta-box-value">${VR.formatHours(u.working_hours)}</div></div>
        </div>
        <div class="form-group">
          <div class="form-label">Task Name</div>
          <div class="cell-main">${VR.escapeHtml(u.task_name)}</div>
        </div>
        <div class="form-group">
          <div class="form-label">Work Description</div>
          <p style="white-space:pre-wrap;color:var(--text-secondary);">${VR.escapeHtml(u.work_description)}</p>
        </div>
        <div class="form-group">
          <label class="form-label" for="revWuStatus">Task Status</label>
          <select id="revWuStatus" class="form-control">
            ${['Pending', 'In Progress', 'Completed', 'Blocked']
              .map((s) => `<option value="${s}" ${u.task_status === s ? 'selected' : ''}>${s}</option>`)
              .join('')}
          </select>
        </div>
        <div class="form-group">
          <label class="form-label" for="revWuNote">Admin Note / Feedback</label>
          <textarea id="revWuNote" class="form-control" maxlength="1500" placeholder="Optional feedback visible to the employee...">${VR.escapeHtml(u.admin_note || '')}</textarea>
        </div>
      `,
      footerHtml: `
        <button type="button" class="btn btn-secondary" id="revWuCancel">Cancel</button>
        <button type="button" class="btn btn-primary" id="revWuSave">Save Review</button>
      `
    });

    document.getElementById('revWuCancel').addEventListener('click', VR.closeModal);
    document.getElementById('revWuSave').addEventListener('click', async () => {
      const errEl = document.getElementById('revWuErr');
      const btn = document.getElementById('revWuSave');
      try {
        VR.setButtonLoading(btn, true, 'Saving...');
        await VR.apiFetch(`/api/admin/work-updates/${u.id}`, {
          method: 'PUT',
          body: {
            task_status: document.getElementById('revWuStatus').value,
            admin_note: document.getElementById('revWuNote').value.trim()
          }
        });
        VR.closeModal();
        VR.showToast('Review saved.');
        loadAllUpdates();
      } catch (err) {
        VR.showFormError(errEl, err.message);
      } finally {
        VR.setButtonLoading(btn, false);
      }
    });
  }

  async function loadAllErrors() {
    const params = new URLSearchParams();
    const search = document.getElementById('errSearch').value.trim();
    const empId = document.getElementById('errFilterEmp').value;
    const status = document.getElementById('errFilterStatus').value;
    const category = document.getElementById('errFilterCategory').value;
    if (search) params.set('search', search);
    if (empId) params.set('employee_id', empId);
    if (status) params.set('status', status);
    if (category) params.set('category', category);

    try {
      const data = await VR.apiFetch(`/api/admin/errors?${params.toString()}`);
      cachedErrors = data.errors || [];
      const wrap = document.getElementById('adminErrorsTableWrap');

      if (!cachedErrors.length) {
        wrap.innerHTML = VR.emptyState('No error reports match your filters.');
        return;
      }

      wrap.innerHTML = `
        <table>
          <thead>
            <tr>
              <th>Reported</th>
              <th>Employee</th>
              <th>Error Title</th>
              <th>Task</th>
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
                <td><div class="cell-main">${VR.escapeHtml(er.employee_name)}</div><div class="cell-sub">${VR.escapeHtml(er.employee_code)}</div></td>
                <td>
                  <div class="cell-main">${VR.escapeHtml(er.title)}</div>
                  ${er.screenshot_path ? `<div class="cell-sub" style="color:var(--primary);">Screenshot attached</div>` : ''}
                </td>
                <td>${VR.escapeHtml(er.task_name)}</td>
                <td>${VR.escapeHtml(er.category)}</td>
                <td>${VR.statusBadge(er.status)}</td>
                <td>
                  <div class="table-actions">
                    <button type="button" class="btn btn-primary btn-sm" data-manage-error="${er.id}">Manage</button>
                    <button type="button" class="btn btn-danger-outline btn-sm" data-admin-del-error="${er.id}">Delete</button>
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

  function openManageErrorModal(er) {
    VR.openModal({
      title: `Manage Error — ${er.title}`,
      size: 'modal-lg',
      bodyHtml: `
        <div id="mngErrAlert" class="form-error"></div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:14px;">
          ${VR.statusBadge(er.status)}
          <span class="badge badge-muted">${VR.escapeHtml(er.category)}</span>
          <span class="badge badge-muted">By ${VR.escapeHtml(er.employee_name)}</span>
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
        <div class="form-grid mt-16">
          <div class="form-group">
            <label class="form-label" for="mngErrStatus">Update Status</label>
            <select id="mngErrStatus" class="form-control">
              ${['Open', 'In Progress', 'Resolved']
                .map((s) => `<option value="${s}" ${er.status === s ? 'selected' : ''}>${s}</option>`)
                .join('')}
            </select>
          </div>
          <div class="form-group full">
            <label class="form-label" for="mngErrResp">Admin Response / Resolution Note</label>
            <textarea id="mngErrResp" class="form-control" maxlength="2000" placeholder="Provide status update or resolution steps...">${VR.escapeHtml(er.admin_response || '')}</textarea>
          </div>
        </div>
      `,
      footerHtml: `
        <button type="button" class="btn btn-secondary" id="mngErrCancel">Cancel</button>
        <button type="button" class="btn btn-primary" id="mngErrSave">Update Error Report</button>
      `
    });

    document.getElementById('mngErrCancel').addEventListener('click', VR.closeModal);
    document.getElementById('mngErrSave').addEventListener('click', async () => {
      const errEl = document.getElementById('mngErrAlert');
      const btn = document.getElementById('mngErrSave');
      try {
        VR.setButtonLoading(btn, true, 'Updating...');
        await VR.apiFetch(`/api/admin/errors/${er.id}`, {
          method: 'PUT',
          body: {
            status: document.getElementById('mngErrStatus').value,
            admin_response: document.getElementById('mngErrResp').value.trim()
          }
        });
        VR.closeModal();
        VR.showToast('Error report updated.');
        loadAllErrors();
      } catch (err) {
        VR.showFormError(errEl, err.message);
      } finally {
        VR.setButtonLoading(btn, false);
      }
    });
  }

  function getReportQueryString() {
    const params = new URLSearchParams();
    const period = document.getElementById('repPeriod').value;
    const empId = document.getElementById('repEmployee').value;
    params.set('period', period);
    if (empId) params.set('employee_id', empId);
    if (period === 'custom') {
      const from = document.getElementById('repFrom').value;
      const to = document.getElementById('repTo').value;
      if (from) params.set('from', from);
      if (to) params.set('to', to);
    }
    return params.toString();
  }

  function renderReportCharts(data) {
    lastReportData = data;
    const c = VR.getChartColors();

    // 1. Employee-wise performance
    destroyChart('repEmp');
    charts.repEmp = new Chart(document.getElementById('repEmpChart'), {
      type: 'bar',
      data: {
        labels: data.employeePerformance.length
          ? data.employeePerformance.map((e) => e.full_name)
          : ['No employees'],
        datasets: [
          {
            label: 'Data Collected',
            data: data.employeePerformance.length
              ? data.employeePerformance.map((e) => e.total_data_collected)
              : [0],
            backgroundColor: c.primary,
            borderRadius: 5
          },
          {
            label: 'Completed Qty',
            data: data.employeePerformance.length
              ? data.employeePerformance.map((e) => e.total_completed_quantity)
              : [0],
            backgroundColor: c.success,
            borderRadius: 5
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { labels: { color: c.text, boxWidth: 12 } } },
        scales: {
          x: { ticks: { color: c.text }, grid: { display: false } },
          y: { beginAtZero: true, ticks: { color: c.text, precision: 0 }, grid: { color: c.grid } }
        }
      }
    });

    // 2. Daily data collection
    destroyChart('repDaily');
    charts.repDaily = new Chart(document.getElementById('repDailyChart'), {
      type: 'line',
      data: {
        labels: data.dailyTrend.length ? data.dailyTrend.map((r) => VR.formatDate(r.label)) : ['No data'],
        datasets: [
          {
            label: 'Data Collected',
            data: data.dailyTrend.length ? data.dailyTrend.map((r) => Number(r.data_collected || 0)) : [0],
            borderColor: c.primary,
            backgroundColor: c.primaryFill,
            fill: true,
            tension: 0.25,
            borderWidth: 2
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { labels: { color: c.text, boxWidth: 12 } } },
        scales: {
          x: { ticks: { color: c.text }, grid: { display: false } },
          y: { beginAtZero: true, ticks: { color: c.text, precision: 0 }, grid: { color: c.grid } }
        }
      }
    });

    // 3. Weekly progress
    destroyChart('repWeekly');
    charts.repWeekly = new Chart(document.getElementById('repWeeklyChart'), {
      type: 'bar',
      data: {
        labels: data.weeklyTrend.length ? data.weeklyTrend.map((r) => r.label) : ['No data'],
        datasets: [
          {
            label: 'Collected',
            data: data.weeklyTrend.length ? data.weeklyTrend.map((r) => Number(r.data_collected || 0)) : [0],
            backgroundColor: c.info,
            borderRadius: 5
          },
          {
            label: 'VR Hours',
            data: data.weeklyTrend.length ? data.weeklyTrend.map((r) => Number(r.working_hours || 0)) : [0],
            backgroundColor: c.purple,
            borderRadius: 5
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { labels: { color: c.text, boxWidth: 12 } } },
        scales: {
          x: { ticks: { color: c.text }, grid: { display: false } },
          y: { beginAtZero: true, ticks: { color: c.text }, grid: { color: c.grid } }
        }
      }
    });

    // 4. Monthly performance
    destroyChart('repMonthly');
    charts.repMonthly = new Chart(document.getElementById('repMonthlyChart'), {
      type: 'bar',
      data: {
        labels: data.monthlyTrend.length ? data.monthlyTrend.map((r) => r.label) : ['No data'],
        datasets: [
          {
            label: 'Collected',
            data: data.monthlyTrend.length ? data.monthlyTrend.map((r) => Number(r.data_collected || 0)) : [0],
            backgroundColor: c.primary,
            borderRadius: 5
          },
          {
            label: 'Completed Qty',
            data: data.monthlyTrend.length ? data.monthlyTrend.map((r) => Number(r.completed_quantity || 0)) : [0],
            backgroundColor: c.success,
            borderRadius: 5
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { labels: { color: c.text, boxWidth: 12 } } },
        scales: {
          x: { ticks: { color: c.text }, grid: { display: false } },
          y: { beginAtZero: true, ticks: { color: c.text, precision: 0 }, grid: { color: c.grid } }
        }
      }
    });

    // 5. Completed vs Pending tasks
    const s = data.summary;
    destroyChart('repTasks');
    charts.repTasks = new Chart(document.getElementById('repTasksChart'), {
      type: 'doughnut',
      data: {
        labels: ['Completed', 'In Progress', 'Pending', 'Blocked'],
        datasets: [
          {
            data: [s.completed_tasks, s.in_progress_tasks, s.pending_tasks, s.blocked_tasks],
            backgroundColor: [c.success, c.info, c.warning, c.danger],
            borderWidth: 0
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { position: 'bottom', labels: { color: c.text, boxWidth: 12 } } }
      }
    });

    // 6. Errors by status
    destroyChart('repErrors');
    charts.repErrors = new Chart(document.getElementById('repErrorsChart'), {
      type: 'doughnut',
      data: {
        labels: ['Open', 'In Progress', 'Resolved'],
        datasets: [
          {
            data: [s.open_errors, s.in_progress_errors, s.resolved_errors],
            backgroundColor: [c.danger, c.warning, c.success],
            borderWidth: 0
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { position: 'bottom', labels: { color: c.text, boxWidth: 12 } } }
      }
    });
  }

  async function loadReports() {
    try {
      const data = await VR.apiFetch(`/api/reports/analytics?${getReportQueryString()}`);
      const s = data.summary;

      document.getElementById('rkpiCollected').textContent = VR.formatNumber(s.total_data_collected);
      document.getElementById('rkpiCompletedQty').textContent = `${VR.formatNumber(s.total_completed_quantity)} completed qty`;
      document.getElementById('rkpiHours').textContent = VR.formatHours(s.total_working_hours);
      document.getElementById('rkpiUpdates').textContent = `${s.total_updates} updates`;
      document.getElementById('rkpiRate').textContent = `${s.completion_rate}%`;
      document.getElementById('rkpiRateBar').style.width = `${Math.min(100, s.completion_rate)}%`;
      document.getElementById('rkpiTasks').textContent = `${s.completed_tasks} / ${s.pending_tasks}`;
      document.getElementById('rkpiInProg').textContent = `${s.in_progress_tasks} in progress • ${s.blocked_tasks} blocked`;
      document.getElementById('rkpiErrors').textContent = VR.formatNumber(s.total_errors);
      document.getElementById('rkpiErrBreak').textContent = `${s.open_errors} open • ${s.resolved_errors} resolved`;

      renderReportCharts(data);

      const wrap = document.getElementById('repEmpTableWrap');
      if (!data.employeePerformance.length) {
        wrap.innerHTML = VR.emptyState('No employee data available for this period.');
        return;
      }

      wrap.innerHTML = `
        <table>
          <thead>
            <tr>
              <th>Code</th>
              <th>Employee</th>
              <th>Updates</th>
              <th>Collected</th>
              <th>Completed Qty</th>
              <th>Rate</th>
              <th>VR Hours</th>
              <th>Tasks (Done/Pend)</th>
              <th>Errors</th>
            </tr>
          </thead>
          <tbody>
            ${data.employeePerformance
              .map(
                (e) => `
              <tr>
                <td>${VR.escapeHtml(e.employee_code)}</td>
                <td><div class="cell-main">${VR.escapeHtml(e.full_name)}</div><div class="cell-sub">${VR.escapeHtml(e.department)}</div></td>
                <td>${e.total_updates}</td>
                <td>${VR.formatNumber(e.total_data_collected)}</td>
                <td>${VR.formatNumber(e.total_completed_quantity)}</td>
                <td>${e.completion_rate}%</td>
                <td style="white-space:nowrap;">${VR.formatHours(e.total_working_hours)}</td>
                <td>${e.completed_tasks} / ${e.pending_tasks}</td>
                <td>${e.total_errors} (${e.open_errors} open)</td>
              </tr>`
              )
              .join('')}
          </tbody>
        </table>`;
    } catch (err) {
      VR.showToast(err.message, 'error');
    }
  }

  async function loadAnnouncements() {
    try {
      const data = await VR.apiFetch('/api/admin/announcements');
      cachedAnnouncements = data.announcements || [];
      const wrap = document.getElementById('adminAnnouncementsList');

      if (!cachedAnnouncements.length) {
        wrap.innerHTML = VR.emptyState('No announcements posted yet.');
        return;
      }

      wrap.innerHTML = `<div class="announcement-list">${cachedAnnouncements
        .map(
          (a) => `
        <div class="announcement-item">
          <div class="announcement-head">
            <div class="announcement-title">${VR.escapeHtml(a.title)}</div>
            <div style="display:flex;gap:6px;align-items:center;">
              ${VR.priorityBadge(a.priority)}
              ${a.is_active ? '<span class="badge badge-success">Active</span>' : '<span class="badge badge-muted">Hidden</span>'}
            </div>
          </div>
          <div class="announcement-body">${VR.escapeHtml(a.message)}</div>
          <div class="announcement-meta">
            <span>By ${VR.escapeHtml(a.author_name)} • ${VR.formatDateTime(a.created_at)}</span>
            <div class="table-actions">
              <button type="button" class="btn btn-secondary btn-sm" data-toggle-ann="${a.id}">${a.is_active ? 'Hide' : 'Publish'}</button>
              <button type="button" class="btn btn-danger-outline btn-sm" data-del-ann="${a.id}">Delete</button>
            </div>
          </div>
        </div>`
        )
        .join('')}</div>`;
    } catch (err) {
      VR.showToast(err.message, 'error');
    }
  }

  function initAnnouncementForm() {
    const form = document.getElementById('announcementForm');
    const errEl = document.getElementById('annFormError');
    const btn = document.getElementById('annSubmitBtn');

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      VR.showFormError(errEl, '');
      const title = document.getElementById('annTitle').value.trim();
      const priority = document.getElementById('annPriority').value;
      const message = document.getElementById('annMessage').value.trim();
      if (title.length < 3) return VR.showFormError(errEl, 'Title must be at least 3 characters.');
      if (message.length < 5) return VR.showFormError(errEl, 'Message must be at least 5 characters.');
      try {
        VR.setButtonLoading(btn, true, 'Posting...');
        await VR.apiFetch('/api/admin/announcements', {
          method: 'POST',
          body: { title, priority, message }
        });
        form.reset();
        VR.showToast('Announcement posted successfully.');
        loadAnnouncements();
      } catch (err) {
        VR.showFormError(errEl, err.message);
      } finally {
        VR.setButtonLoading(btn, false);
      }
    });
  }

  function wireEvents() {
    document.querySelectorAll('.nav-item').forEach((btn) => {
      btn.addEventListener('click', () => switchView(btn.getAttribute('data-view')));
    });

    document.getElementById('addEmployeeBtn').addEventListener('click', openAddEmployeeModal);
    document.getElementById('dashAddEmpBtn').addEventListener('click', openAddEmployeeModal);
    document.getElementById('refreshBtn').addEventListener('click', () => {
      switchView(currentView);
      VR.showToast('Data refreshed.');
    });

    // Global delegated clicks
    document.addEventListener('click', async (e) => {
      const gotoBtn = e.target.closest('[data-goto]');
      if (gotoBtn) return switchView(gotoBtn.getAttribute('data-goto'));

      const viewEmp = e.target.closest('[data-view-emp]');
      if (viewEmp) return openEmployeePerformanceModal(Number(viewEmp.getAttribute('data-view-emp')));

      const editEmp = e.target.closest('[data-edit-emp]');
      if (editEmp) {
        const emp = cachedEmployees.find((x) => x.id === Number(editEmp.getAttribute('data-edit-emp')));
        if (emp) openEditEmployeeModal(emp);
        return;
      }

      const resetPw = e.target.closest('[data-reset-pw]');
      if (resetPw) {
        const emp = cachedEmployees.find((x) => x.id === Number(resetPw.getAttribute('data-reset-pw')));
        if (emp) openResetPasswordModal(emp);
        return;
      }

      const revWu = e.target.closest('[data-review-update]');
      if (revWu) {
        const u = cachedUpdates.find((x) => x.id === Number(revWu.getAttribute('data-review-update')));
        if (u) openReviewUpdateModal(u);
        return;
      }

      const delWu = e.target.closest('[data-admin-del-update]');
      if (delWu) {
        const id = Number(delWu.getAttribute('data-admin-del-update'));
        const ok = await VR.confirmDialog({
          title: 'Delete Work Update',
          message: 'Permanently delete this employee work update?',
          confirmText: 'Delete',
          danger: true
        });
        if (!ok) return;
        try {
          await VR.apiFetch(`/api/admin/work-updates/${id}`, { method: 'DELETE' });
          VR.showToast('Work update deleted.');
          loadAllUpdates();
        } catch (err) {
          VR.showToast(err.message, 'error');
        }
        return;
      }

      const mngErr = e.target.closest('[data-manage-error]');
      if (mngErr) {
        const er = cachedErrors.find((x) => x.id === Number(mngErr.getAttribute('data-manage-error')));
        if (er) openManageErrorModal(er);
        return;
      }

      const delErr = e.target.closest('[data-admin-del-error]');
      if (delErr) {
        const id = Number(delErr.getAttribute('data-admin-del-error'));
        const ok = await VR.confirmDialog({
          title: 'Delete Error Report',
          message: 'Permanently delete this error report and any attached screenshot?',
          confirmText: 'Delete',
          danger: true
        });
        if (!ok) return;
        try {
          await VR.apiFetch(`/api/admin/errors/${id}`, { method: 'DELETE' });
          VR.showToast('Error report deleted.');
          loadAllErrors();
        } catch (err) {
          VR.showToast(err.message, 'error');
        }
        return;
      }

      const toggleAnn = e.target.closest('[data-toggle-ann]');
      if (toggleAnn) {
        const a = cachedAnnouncements.find((x) => x.id === Number(toggleAnn.getAttribute('data-toggle-ann')));
        if (!a) return;
        try {
          await VR.apiFetch(`/api/admin/announcements/${a.id}`, {
            method: 'PUT',
            body: { title: a.title, message: a.message, priority: a.priority, is_active: !a.is_active }
          });
          VR.showToast(a.is_active ? 'Announcement hidden.' : 'Announcement published.');
          loadAnnouncements();
        } catch (err) {
          VR.showToast(err.message, 'error');
        }
        return;
      }

      const delAnn = e.target.closest('[data-del-ann]');
      if (delAnn) {
        const id = Number(delAnn.getAttribute('data-del-ann'));
        const ok = await VR.confirmDialog({
          title: 'Delete Announcement',
          message: 'Delete this announcement permanently?',
          confirmText: 'Delete',
          danger: true
        });
        if (!ok) return;
        try {
          await VR.apiFetch(`/api/admin/announcements/${id}`, { method: 'DELETE' });
          VR.showToast('Announcement deleted.');
          loadAnnouncements();
        } catch (err) {
          VR.showToast(err.message, 'error');
        }
      }
    });

    // Employee filters
    let empTimer;
    document.getElementById('empSearch').addEventListener('input', () => {
      clearTimeout(empTimer);
      empTimer = setTimeout(loadEmployees, 250);
    });
    ['empFilterStatus', 'empFilterDept'].forEach((id) => {
      document.getElementById(id).addEventListener('change', loadEmployees);
    });
    document.getElementById('empClearFiltersBtn').addEventListener('click', () => {
      document.getElementById('empSearch').value = '';
      document.getElementById('empFilterStatus').value = '';
      document.getElementById('empFilterDept').value = '';
      loadEmployees();
    });

    // Work updates filters
    let updTimer;
    document.getElementById('updSearch').addEventListener('input', () => {
      clearTimeout(updTimer);
      updTimer = setTimeout(loadAllUpdates, 250);
    });
    ['updFilterEmp', 'updFilterStatus', 'updFrom', 'updTo'].forEach((id) => {
      document.getElementById(id).addEventListener('change', loadAllUpdates);
    });
    document.getElementById('updClearBtn').addEventListener('click', () => {
      ['updSearch', 'updFilterEmp', 'updFilterStatus', 'updFrom', 'updTo'].forEach((id) => {
        document.getElementById(id).value = '';
      });
      loadAllUpdates();
    });

    // Errors filters
    let errTimer;
    document.getElementById('errSearch').addEventListener('input', () => {
      clearTimeout(errTimer);
      errTimer = setTimeout(loadAllErrors, 250);
    });
    ['errFilterEmp', 'errFilterStatus', 'errFilterCategory'].forEach((id) => {
      document.getElementById(id).addEventListener('change', loadAllErrors);
    });
    document.getElementById('errClearBtn').addEventListener('click', () => {
      ['errSearch', 'errFilterEmp', 'errFilterStatus', 'errFilterCategory'].forEach((id) => {
        document.getElementById(id).value = '';
      });
      loadAllErrors();
    });

    // Reports filters & exports
    document.getElementById('repPeriod').addEventListener('change', (e) => {
      const custom = e.target.value === 'custom';
      document.getElementById('repFrom').style.display = custom ? '' : 'none';
      document.getElementById('repTo').style.display = custom ? '' : 'none';
    });
    document.getElementById('repApplyBtn').addEventListener('click', loadReports);
    document.getElementById('exportExcelBtn').addEventListener('click', () => {
      window.location.href = `/api/reports/export/excel?${getReportQueryString()}`;
    });
    document.getElementById('exportPdfBtn').addEventListener('click', () => {
      window.location.href = `/api/reports/export/pdf?${getReportQueryString()}`;
    });

    window.addEventListener('vr:themechange', () => {
      if (currentView === 'dashboard' && lastDashData) renderDashboardCharts(lastDashData);
      else if (currentView === 'reports' && lastReportData) renderReportCharts(lastReportData);
    });
  }

  async function init() {
    VR.initTheme();
    VR.initPasswordToggles();
    VR.initSidebar();
    VR.bindLogout('logoutBtn', '/admin-login');

    try {
      const res = await VR.apiFetch('/api/auth/me');
      if (!res || !res.user) {
        window.location.href = '/admin-login';
        return;
      }
      currentUser = res.user;
      if (currentUser.role !== 'admin') {
        window.location.href = '/employee';
        return;
      }
    } catch {
      window.location.href = '/admin-login';
      return;
    }

    VR.populateUserChrome(currentUser);
    VR.initProfileForms((updated) => {
      currentUser = updated;
    });
    initAnnouncementForm();
    wireEvents();
    await populateEmployeeDropdowns();
    loadDashboard();
  }

  init();
})();
