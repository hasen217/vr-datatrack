const fs = require('fs');
const path = require('path');
const express = require('express');
const bcrypt = require('bcryptjs');
const { body, param, validationResult } = require('express-validator');
const { pool } = require('../database/db');
const { requireAuth, requireAdmin, safeUser } = require('../middleware/auth');
const { UPLOADS_DIR } = require('../middleware/upload');

const router = express.Router();

const TASK_STATUSES = ['Pending', 'In Progress', 'Completed', 'Blocked'];
const ERROR_STATUSES = ['Open', 'In Progress', 'Resolved'];
const ERROR_CATEGORIES = [
  'Hardware / Headset',
  'Software / App',
  'Data Quality',
  'Network / Sync',
  'Calibration',
  'Other'
];
const PRIORITIES = ['Normal', 'Important', 'Urgent'];

router.use(requireAuth, requireAdmin);

function handleValidation(req, res) {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    res.status(400).json({ error: errors.array()[0].msg, errors: errors.array() });
    return false;
  }
  return true;
}

function getTodayDateString() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function removeUploadedFile(filename) {
  if (!filename) return;
  const safeName = path.basename(filename);
  const fullPath = path.join(UPLOADS_DIR, safeName);
  if (fs.existsSync(fullPath)) {
    fs.unlink(fullPath, () => {});
  }
}

async function generateNextEmployeeCode() {
  const [rows] = await pool.query(
    `SELECT employee_code FROM users WHERE employee_code LIKE 'EMP-%'`
  );
  let maxNum = 0;
  for (const r of rows) {
    const match = /^EMP-(\d+)$/i.exec(r.employee_code);
    if (match) {
      const n = Number(match[1]);
      if (n > maxNum) maxNum = n;
    }
  }
  return `EMP-${String(maxNum + 1).padStart(3, '0')}`;
}

// GET /api/admin/dashboard
router.get('/dashboard', async (_req, res, next) => {
  try {
    const today = getTodayDateString();

    const [[empStats]] = await pool.execute(
      `SELECT
         COUNT(*) AS total_employees,
         SUM(CASE WHEN is_active = 1 THEN 1 ELSE 0 END) AS active_employees
       FROM users
       WHERE role = 'employee'`
    );

    const [[workStats]] = await pool.execute(
      `SELECT
         COALESCE(SUM(total_data_collected), 0) AS total_data_collected,
         COALESCE(SUM(completed_quantity), 0) AS total_completed_quantity,
         COALESCE(ROUND(SUM(working_hours), 2), 0) AS total_working_hours,
         COUNT(*) AS total_updates,
         SUM(CASE WHEN work_date = ? THEN 1 ELSE 0 END) AS today_updates,
         SUM(CASE WHEN work_date = ? THEN total_data_collected ELSE 0 END) AS today_data_collected,
         COALESCE(ROUND(SUM(CASE WHEN work_date = ? THEN working_hours ELSE 0 END), 2), 0) AS today_working_hours,
         SUM(CASE WHEN task_status = 'Completed' THEN 1 ELSE 0 END) AS completed_tasks,
         SUM(CASE WHEN task_status = 'Pending' THEN 1 ELSE 0 END) AS pending_tasks,
         SUM(CASE WHEN task_status = 'In Progress' THEN 1 ELSE 0 END) AS in_progress_tasks,
         SUM(CASE WHEN task_status = 'Blocked' THEN 1 ELSE 0 END) AS blocked_tasks
       FROM work_updates`,
      [today, today, today]
    );

    const [[errStats]] = await pool.execute(
      `SELECT
         COUNT(*) AS total_errors,
         SUM(CASE WHEN status = 'Open' THEN 1 ELSE 0 END) AS open_errors,
         SUM(CASE WHEN status = 'In Progress' THEN 1 ELSE 0 END) AS in_progress_errors,
         SUM(CASE WHEN status = 'Resolved' THEN 1 ELSE 0 END) AS resolved_errors
       FROM error_reports`
    );

    const [recentUpdates] = await pool.execute(
      `SELECT w.id, w.employee_id, u.full_name AS employee_name, u.employee_code,
              w.work_date, w.task_name, w.total_data_collected, w.completed_quantity,
              w.working_hours, w.task_status, w.work_description, w.admin_note, w.created_at
       FROM work_updates w
       JOIN users u ON u.id = w.employee_id
       ORDER BY w.created_at DESC
       LIMIT 8`
    );

    const [recentErrors] = await pool.execute(
      `SELECT e.id, e.employee_id, u.full_name AS employee_name, u.employee_code,
              e.title, e.task_name, e.category, e.status, e.reported_at, e.screenshot_path
       FROM error_reports e
       JOIN users u ON u.id = e.employee_id
       ORDER BY e.created_at DESC
       LIMIT 6`
    );

    const [topEmployees] = await pool.execute(
      `SELECT
         u.id, u.employee_code, u.full_name, u.department, u.is_active,
         COALESCE(SUM(w.total_data_collected), 0) AS total_data_collected,
         COALESCE(SUM(w.completed_quantity), 0) AS total_completed_quantity,
         COALESCE(ROUND(SUM(w.working_hours), 2), 0) AS total_working_hours,
         SUM(CASE WHEN w.task_status = 'Completed' THEN 1 ELSE 0 END) AS completed_tasks
       FROM users u
       LEFT JOIN work_updates w ON w.employee_id = u.id
       WHERE u.role = 'employee'
       GROUP BY u.id
       ORDER BY total_data_collected DESC, u.full_name ASC
       LIMIT 6`
    );

    const [dailyTrend] = await pool.execute(
      `SELECT
         work_date,
         SUM(total_data_collected) AS data_collected,
         SUM(completed_quantity) AS completed_quantity,
         ROUND(SUM(working_hours), 2) AS working_hours
       FROM work_updates
       GROUP BY work_date
       ORDER BY work_date DESC
       LIMIT 14`
    );

    const [announcements] = await pool.execute(
      `SELECT a.id, a.title, a.message, a.priority, a.is_active, a.created_at, u.full_name AS author_name
       FROM announcements a
       JOIN users u ON u.id = a.created_by
       ORDER BY a.created_at DESC
       LIMIT 5`
    );

    const totalCollected = Number(workStats.total_data_collected || 0);
    const totalCompletedQty = Number(workStats.total_completed_quantity || 0);

    return res.json({
      today,
      summary: {
        total_employees: Number(empStats.total_employees || 0),
        active_employees: Number(empStats.active_employees || 0),
        total_data_collected: totalCollected,
        total_completed_quantity: totalCompletedQty,
        total_working_hours: Number(workStats.total_working_hours || 0),
        total_updates: Number(workStats.total_updates || 0),
        today_updates: Number(workStats.today_updates || 0),
        today_data_collected: Number(workStats.today_data_collected || 0),
        today_working_hours: Number(workStats.today_working_hours || 0),
        completed_tasks: Number(workStats.completed_tasks || 0),
        pending_tasks: Number(workStats.pending_tasks || 0),
        in_progress_tasks: Number(workStats.in_progress_tasks || 0),
        blocked_tasks: Number(workStats.blocked_tasks || 0),
        completion_rate: totalCollected > 0 ? Math.round((totalCompletedQty / totalCollected) * 100) : 0,
        total_errors: Number(errStats.total_errors || 0),
        open_errors: Number(errStats.open_errors || 0),
        in_progress_errors: Number(errStats.in_progress_errors || 0),
        resolved_errors: Number(errStats.resolved_errors || 0)
      },
      recentUpdates,
      recentErrors,
      topEmployees,
      dailyTrend: dailyTrend.reverse(),
      announcements
    });
  } catch (err) {
    return next(err);
  }
});

// GET /api/admin/employees
router.get('/employees', async (req, res, next) => {
  try {
    const conditions = ["u.role = 'employee'"];
    const params = [];

    if (req.query.includeAdmins === 'true') {
      conditions.length = 0;
      conditions.push('1=1');
    }
    if (req.query.status === 'active') {
      conditions.push('u.is_active = 1');
    } else if (req.query.status === 'inactive') {
      conditions.push('u.is_active = 0');
    }
    if (req.query.department && req.query.department.trim()) {
      conditions.push('u.department = ?');
      params.push(req.query.department.trim());
    }
    if (req.query.search && req.query.search.trim()) {
      const q = `%${req.query.search.trim()}%`;
      conditions.push('(u.full_name LIKE ? OR u.email LIKE ? OR u.employee_code LIKE ? OR u.designation LIKE ?)');
      params.push(q, q, q, q);
    }

    const [rows] = await pool.execute(
      `SELECT
         u.id, u.employee_code, u.full_name, u.email, u.role, u.department,
         u.designation, u.phone, u.is_active, u.created_at, u.updated_at,
         COALESCE(w.total_updates, 0) AS total_updates,
         COALESCE(w.total_data_collected, 0) AS total_data_collected,
         COALESCE(w.total_completed_quantity, 0) AS total_completed_quantity,
         COALESCE(w.total_working_hours, 0) AS total_working_hours,
         COALESCE(w.completed_tasks, 0) AS completed_tasks,
         COALESCE(w.pending_tasks, 0) AS pending_tasks,
         COALESCE(w.last_update_date, NULL) AS last_update_date,
         COALESCE(e.total_errors, 0) AS total_errors,
         COALESCE(e.open_errors, 0) AS open_errors
       FROM users u
       LEFT JOIN (
         SELECT
           employee_id,
           COUNT(*) AS total_updates,
           SUM(total_data_collected) AS total_data_collected,
           SUM(completed_quantity) AS total_completed_quantity,
           ROUND(SUM(working_hours), 2) AS total_working_hours,
           SUM(CASE WHEN task_status = 'Completed' THEN 1 ELSE 0 END) AS completed_tasks,
           SUM(CASE WHEN task_status = 'Pending' THEN 1 ELSE 0 END) AS pending_tasks,
           MAX(work_date) AS last_update_date
         FROM work_updates
         GROUP BY employee_id
       ) w ON w.employee_id = u.id
       LEFT JOIN (
         SELECT
           employee_id,
           COUNT(*) AS total_errors,
           SUM(CASE WHEN status IN ('Open', 'In Progress') THEN 1 ELSE 0 END) AS open_errors
         FROM error_reports
         GROUP BY employee_id
       ) e ON e.employee_id = u.id
       WHERE ${conditions.join(' AND ')}
       ORDER BY u.is_active DESC, u.full_name ASC`,
      params
    );

    const [departments] = await pool.query(
      `SELECT DISTINCT department FROM users WHERE role = 'employee' ORDER BY department ASC`
    );

    return res.json({
      employees: rows.map((r) => ({ ...r, is_active: Boolean(r.is_active) })),
      departments: departments.map((d) => d.department)
    });
  } catch (err) {
    return next(err);
  }
});

// GET /api/admin/employees/:id
router.get(
  '/employees/:id',
  [param('id').isInt({ min: 1 }).withMessage('Invalid employee ID.')],
  async (req, res, next) => {
    try {
      if (!handleValidation(req, res)) return;
      const empId = Number(req.params.id);

      const [users] = await pool.execute(
        `SELECT id, employee_code, full_name, email, role, department, designation, phone, is_active, created_at, updated_at
         FROM users WHERE id = ? LIMIT 1`,
        [empId]
      );
      if (users.length === 0) {
        return res.status(404).json({ error: 'Employee not found.' });
      }

      const [[stats]] = await pool.execute(
        `SELECT
           COUNT(*) AS total_updates,
           COALESCE(SUM(total_data_collected), 0) AS total_data_collected,
           COALESCE(SUM(completed_quantity), 0) AS total_completed_quantity,
           COALESCE(ROUND(SUM(working_hours), 2), 0) AS total_working_hours,
           SUM(CASE WHEN task_status = 'Completed' THEN 1 ELSE 0 END) AS completed_tasks,
           SUM(CASE WHEN task_status = 'Pending' THEN 1 ELSE 0 END) AS pending_tasks,
           SUM(CASE WHEN task_status = 'In Progress' THEN 1 ELSE 0 END) AS in_progress_tasks,
           SUM(CASE WHEN task_status = 'Blocked' THEN 1 ELSE 0 END) AS blocked_tasks
         FROM work_updates
         WHERE employee_id = ?`,
        [empId]
      );

      const [[errStats]] = await pool.execute(
        `SELECT
           COUNT(*) AS total_errors,
           SUM(CASE WHEN status = 'Open' THEN 1 ELSE 0 END) AS open_errors,
           SUM(CASE WHEN status = 'In Progress' THEN 1 ELSE 0 END) AS in_progress_errors,
           SUM(CASE WHEN status = 'Resolved' THEN 1 ELSE 0 END) AS resolved_errors
         FROM error_reports
         WHERE employee_id = ?`,
        [empId]
      );

      const [updates] = await pool.execute(
        `SELECT id, work_date, task_name, total_data_collected, completed_quantity,
                working_hours, task_status, work_description, admin_note, created_at, updated_at
         FROM work_updates
         WHERE employee_id = ?
         ORDER BY work_date DESC, created_at DESC`,
        [empId]
      );

      const [errors] = await pool.execute(
        `SELECT id, title, description, task_name, category, screenshot_path,
                screenshot_original_name, reported_at, status, admin_response, resolved_at
         FROM error_reports
         WHERE employee_id = ?
         ORDER BY reported_at DESC, created_at DESC`,
        [empId]
      );

      const totalCollected = Number(stats.total_data_collected || 0);
      const totalCompletedQty = Number(stats.total_completed_quantity || 0);

      return res.json({
        employee: safeUser(users[0]),
        summary: {
          total_updates: Number(stats.total_updates || 0),
          total_data_collected: totalCollected,
          total_completed_quantity: totalCompletedQty,
          total_working_hours: Number(stats.total_working_hours || 0),
          completed_tasks: Number(stats.completed_tasks || 0),
          pending_tasks: Number(stats.pending_tasks || 0),
          in_progress_tasks: Number(stats.in_progress_tasks || 0),
          blocked_tasks: Number(stats.blocked_tasks || 0),
          completion_rate: totalCollected > 0 ? Math.round((totalCompletedQty / totalCollected) * 100) : 0,
          total_errors: Number(errStats.total_errors || 0),
          open_errors: Number(errStats.open_errors || 0),
          in_progress_errors: Number(errStats.in_progress_errors || 0),
          resolved_errors: Number(errStats.resolved_errors || 0)
        },
        updates,
        errors
      });
    } catch (err) {
      return next(err);
    }
  }
);

// POST /api/admin/employees
router.post(
  '/employees',
  [
    body('full_name').trim().isLength({ min: 2, max: 120 }).withMessage('Full name must be 2–120 characters.'),
    body('email').trim().isEmail().withMessage('Please enter a valid email address.').normalizeEmail(),
    body('password').isString().isLength({ min: 8, max: 100 }).withMessage('Password must be at least 8 characters.'),
    body('employee_code').optional({ values: 'falsy' }).trim().isLength({ min: 2, max: 30 }).withMessage('Employee code must be 2–30 characters.'),
    body('department').optional({ values: 'falsy' }).trim().isLength({ max: 80 }).withMessage('Department is too long.'),
    body('designation').optional({ values: 'falsy' }).trim().isLength({ max: 80 }).withMessage('Designation is too long.'),
    body('phone').optional({ values: 'falsy' }).trim().isLength({ max: 30 }).withMessage('Phone number is too long.'),
    body('role').optional().isIn(['employee', 'admin']).withMessage('Role must be employee or admin.')
  ],
  async (req, res, next) => {
    try {
      if (!handleValidation(req, res)) return;

      const email = req.body.email.trim().toLowerCase();
      const [existingEmail] = await pool.execute(
        `SELECT id FROM users WHERE LOWER(email) = LOWER(?) LIMIT 1`,
        [email]
      );
      if (existingEmail.length > 0) {
        return res.status(409).json({ error: 'An account with this email already exists.' });
      }

      const employeeCode = (req.body.employee_code || '').trim().toUpperCase() || (await generateNextEmployeeCode());
      const [existingCode] = await pool.execute(
        `SELECT id FROM users WHERE UPPER(employee_code) = UPPER(?) LIMIT 1`,
        [employeeCode]
      );
      if (existingCode.length > 0) {
        return res.status(409).json({ error: 'An account with this employee code already exists.' });
      }

      const passwordHash = await bcrypt.hash(req.body.password, 12);
      const role = req.body.role === 'admin' ? 'admin' : 'employee';
      const department = (req.body.department || 'VR Data Collection').trim();
      const designation = (req.body.designation || 'VR Data Associate').trim();
      const phone = (req.body.phone || '').trim();

      const [result] = await pool.execute(
        `INSERT INTO users
           (employee_code, full_name, email, password_hash, role, department, designation, phone, is_active)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)`,
        [employeeCode, req.body.full_name.trim(), email, passwordHash, role, department, designation, phone]
      );

      const [rows] = await pool.execute(
        `SELECT id, employee_code, full_name, email, role, department, designation, phone, is_active, created_at, updated_at
         FROM users WHERE id = ? LIMIT 1`,
        [result.insertId]
      );

      return res.status(201).json({
        message: 'Employee account created successfully.',
        employee: safeUser(rows[0])
      });
    } catch (err) {
      return next(err);
    }
  }
);

// PUT /api/admin/employees/:id
router.put(
  '/employees/:id',
  [
    param('id').isInt({ min: 1 }).withMessage('Invalid employee ID.'),
    body('full_name').trim().isLength({ min: 2, max: 120 }).withMessage('Full name must be 2–120 characters.'),
    body('email').trim().isEmail().withMessage('Please enter a valid email address.').normalizeEmail(),
    body('department').optional({ values: 'falsy' }).trim().isLength({ max: 80 }),
    body('designation').optional({ values: 'falsy' }).trim().isLength({ max: 80 }),
    body('phone').optional({ values: 'falsy' }).trim().isLength({ max: 30 }),
    body('is_active').optional().isBoolean().withMessage('Invalid status value.')
  ],
  async (req, res, next) => {
    try {
      if (!handleValidation(req, res)) return;
      const empId = Number(req.params.id);

      const [existing] = await pool.execute(
        `SELECT id, role, is_active FROM users WHERE id = ? LIMIT 1`,
        [empId]
      );
      if (existing.length === 0) {
        return res.status(404).json({ error: 'Account not found.' });
      }

      const email = req.body.email.trim().toLowerCase();
      const [dup] = await pool.execute(
        `SELECT id FROM users WHERE LOWER(email) = LOWER(?) AND id <> ? LIMIT 1`,
        [email, empId]
      );
      if (dup.length > 0) {
        return res.status(409).json({ error: 'Another account already uses this email.' });
      }

      const nextActive = typeof req.body.is_active === 'boolean'
        ? (req.body.is_active ? 1 : 0)
        : existing[0].is_active;

      if (empId === req.user.id && nextActive === 0) {
        return res.status(400).json({ error: 'You cannot deactivate your own admin account.' });
      }

      await pool.execute(
        `UPDATE users
         SET full_name = ?, email = ?, department = ?, designation = ?, phone = ?, is_active = ?
         WHERE id = ?`,
        [
          req.body.full_name.trim(),
          email,
          (req.body.department || 'VR Data Collection').trim(),
          (req.body.designation || 'VR Data Associate').trim(),
          (req.body.phone || '').trim(),
          nextActive,
          empId
        ]
      );

      const [rows] = await pool.execute(
        `SELECT id, employee_code, full_name, email, role, department, designation, phone, is_active, created_at, updated_at
         FROM users WHERE id = ? LIMIT 1`,
        [empId]
      );

      return res.json({
        message: 'Employee account updated successfully.',
        employee: safeUser(rows[0])
      });
    } catch (err) {
      return next(err);
    }
  }
);

// PUT /api/admin/employees/:id/reset-password
router.put(
  '/employees/:id/reset-password',
  [
    param('id').isInt({ min: 1 }).withMessage('Invalid employee ID.'),
    body('new_password').isString().isLength({ min: 8, max: 100 }).withMessage('Password must be at least 8 characters.')
  ],
  async (req, res, next) => {
    try {
      if (!handleValidation(req, res)) return;
      const empId = Number(req.params.id);

      const [existing] = await pool.execute(`SELECT id FROM users WHERE id = ? LIMIT 1`, [empId]);
      if (existing.length === 0) {
        return res.status(404).json({ error: 'Employee not found.' });
      }

      const passwordHash = await bcrypt.hash(req.body.new_password, 12);
      await pool.execute(`UPDATE users SET password_hash = ? WHERE id = ?`, [passwordHash, empId]);

      return res.json({ message: 'Password reset successfully.' });
    } catch (err) {
      return next(err);
    }
  }
);

// GET /api/admin/work-updates
router.get('/work-updates', async (req, res, next) => {
  try {
    const conditions = ['1=1'];
    const params = [];

    if (req.query.employee_id && /^\d+$/.test(req.query.employee_id)) {
      conditions.push('w.employee_id = ?');
      params.push(Number(req.query.employee_id));
    }
    if (req.query.status && TASK_STATUSES.includes(req.query.status)) {
      conditions.push('w.task_status = ?');
      params.push(req.query.status);
    }
    if (req.query.from && /^\d{4}-\d{2}-\d{2}$/.test(req.query.from)) {
      conditions.push('w.work_date >= ?');
      params.push(req.query.from);
    }
    if (req.query.to && /^\d{4}-\d{2}-\d{2}$/.test(req.query.to)) {
      conditions.push('w.work_date <= ?');
      params.push(req.query.to);
    }
    if (req.query.search && req.query.search.trim()) {
      const q = `%${req.query.search.trim()}%`;
      conditions.push('(u.full_name LIKE ? OR u.employee_code LIKE ? OR w.task_name LIKE ? OR w.work_description LIKE ?)');
      params.push(q, q, q, q);
    }

    const [rows] = await pool.execute(
      `SELECT w.id, w.employee_id, u.full_name AS employee_name, u.employee_code, u.department,
              w.work_date, w.task_name, w.total_data_collected, w.completed_quantity,
              w.working_hours, w.task_status, w.work_description, w.admin_note,
              w.created_at, w.updated_at
       FROM work_updates w
       JOIN users u ON u.id = w.employee_id
       WHERE ${conditions.join(' AND ')}
       ORDER BY w.work_date DESC, w.created_at DESC`,
      params
    );

    return res.json({ updates: rows });
  } catch (err) {
    return next(err);
  }
});

// PUT /api/admin/work-updates/:id (review note / status)
router.put(
  '/work-updates/:id',
  [
    param('id').isInt({ min: 1 }).withMessage('Invalid update ID.'),
    body('task_status').optional().isIn(TASK_STATUSES).withMessage('Invalid task status.'),
    body('admin_note').optional({ values: 'null' }).isString().isLength({ max: 1500 }).withMessage('Admin note is too long.')
  ],
  async (req, res, next) => {
    try {
      if (!handleValidation(req, res)) return;
      const updateId = Number(req.params.id);

      const [existing] = await pool.execute(
        `SELECT id, task_status, admin_note FROM work_updates WHERE id = ? LIMIT 1`,
        [updateId]
      );
      if (existing.length === 0) {
        return res.status(404).json({ error: 'Work update not found.' });
      }

      const nextStatus = req.body.task_status || existing[0].task_status;
      const nextNote = typeof req.body.admin_note === 'string' ? req.body.admin_note.trim() : existing[0].admin_note;

      await pool.execute(
        `UPDATE work_updates SET task_status = ?, admin_note = ? WHERE id = ?`,
        [nextStatus, nextNote || null, updateId]
      );

      const [rows] = await pool.execute(
        `SELECT w.id, w.employee_id, u.full_name AS employee_name, u.employee_code,
                w.work_date, w.task_name, w.total_data_collected, w.completed_quantity,
                w.working_hours, w.task_status, w.work_description, w.admin_note, w.updated_at
         FROM work_updates w
         JOIN users u ON u.id = w.employee_id
         WHERE w.id = ? LIMIT 1`,
        [updateId]
      );

      return res.json({ message: 'Work update review saved.', update: rows[0] });
    } catch (err) {
      return next(err);
    }
  }
);

// DELETE /api/admin/work-updates/:id
router.delete(
  '/work-updates/:id',
  [param('id').isInt({ min: 1 }).withMessage('Invalid update ID.')],
  async (req, res, next) => {
    try {
      if (!handleValidation(req, res)) return;
      const [result] = await pool.execute(`DELETE FROM work_updates WHERE id = ?`, [Number(req.params.id)]);
      if (result.affectedRows === 0) {
        return res.status(404).json({ error: 'Work update not found.' });
      }
      return res.json({ message: 'Work update deleted.' });
    } catch (err) {
      return next(err);
    }
  }
);

// GET /api/admin/errors
router.get('/errors', async (req, res, next) => {
  try {
    const conditions = ['1=1'];
    const params = [];

    if (req.query.employee_id && /^\d+$/.test(req.query.employee_id)) {
      conditions.push('e.employee_id = ?');
      params.push(Number(req.query.employee_id));
    }
    if (req.query.status && ERROR_STATUSES.includes(req.query.status)) {
      conditions.push('e.status = ?');
      params.push(req.query.status);
    }
    if (req.query.category && ERROR_CATEGORIES.includes(req.query.category)) {
      conditions.push('e.category = ?');
      params.push(req.query.category);
    }
    if (req.query.from && /^\d{4}-\d{2}-\d{2}$/.test(req.query.from)) {
      conditions.push('DATE(e.reported_at) >= ?');
      params.push(req.query.from);
    }
    if (req.query.to && /^\d{4}-\d{2}-\d{2}$/.test(req.query.to)) {
      conditions.push('DATE(e.reported_at) <= ?');
      params.push(req.query.to);
    }
    if (req.query.search && req.query.search.trim()) {
      const q = `%${req.query.search.trim()}%`;
      conditions.push('(e.title LIKE ? OR e.task_name LIKE ? OR e.description LIKE ? OR u.full_name LIKE ?)');
      params.push(q, q, q, q);
    }

    const [rows] = await pool.execute(
      `SELECT e.id, e.employee_id, u.full_name AS employee_name, u.employee_code,
              e.title, e.description, e.task_name, e.category,
              e.screenshot_path, e.screenshot_original_name,
              e.reported_at, e.status, e.admin_response, e.resolved_at,
              e.created_at, e.updated_at
       FROM error_reports e
       JOIN users u ON u.id = e.employee_id
       WHERE ${conditions.join(' AND ')}
       ORDER BY e.reported_at DESC, e.created_at DESC`,
      params
    );

    return res.json({ errors: rows });
  } catch (err) {
    return next(err);
  }
});

// PUT /api/admin/errors/:id
router.put(
  '/errors/:id',
  [
    param('id').isInt({ min: 1 }).withMessage('Invalid error ID.'),
    body('status').isIn(ERROR_STATUSES).withMessage('Status must be Open, In Progress, or Resolved.'),
    body('admin_response').optional({ values: 'null' }).isString().isLength({ max: 2000 }).withMessage('Response is too long.')
  ],
  async (req, res, next) => {
    try {
      if (!handleValidation(req, res)) return;
      const reportId = Number(req.params.id);

      const [existing] = await pool.execute(
        `SELECT id, status, resolved_at FROM error_reports WHERE id = ? LIMIT 1`,
        [reportId]
      );
      if (existing.length === 0) {
        return res.status(404).json({ error: 'Error report not found.' });
      }

      const nextStatus = req.body.status;
      const adminResponse = typeof req.body.admin_response === 'string'
        ? req.body.admin_response.trim() || null
        : null;

      let resolvedSql = 'resolved_at';
      if (nextStatus === 'Resolved' && existing[0].status !== 'Resolved') {
        resolvedSql = 'NOW()';
      } else if (nextStatus !== 'Resolved') {
        resolvedSql = 'NULL';
      }

      await pool.execute(
        `UPDATE error_reports
         SET status = ?, admin_response = ?, resolved_at = ${resolvedSql}
         WHERE id = ?`,
        [nextStatus, adminResponse, reportId]
      );

      const [rows] = await pool.execute(
        `SELECT e.id, e.employee_id, u.full_name AS employee_name, u.employee_code,
                e.title, e.description, e.task_name, e.category,
                e.screenshot_path, e.screenshot_original_name,
                e.reported_at, e.status, e.admin_response, e.resolved_at, e.updated_at
         FROM error_reports e
         JOIN users u ON u.id = e.employee_id
         WHERE e.id = ? LIMIT 1`,
        [reportId]
      );

      return res.json({
        message: 'Error report updated successfully.',
        errorReport: rows[0]
      });
    } catch (err) {
      return next(err);
    }
  }
);

// DELETE /api/admin/errors/:id
router.delete(
  '/errors/:id',
  [param('id').isInt({ min: 1 }).withMessage('Invalid error ID.')],
  async (req, res, next) => {
    try {
      if (!handleValidation(req, res)) return;
      const reportId = Number(req.params.id);

      const [existing] = await pool.execute(
        `SELECT id, screenshot_path FROM error_reports WHERE id = ? LIMIT 1`,
        [reportId]
      );
      if (existing.length === 0) {
        return res.status(404).json({ error: 'Error report not found.' });
      }

      await pool.execute(`DELETE FROM error_reports WHERE id = ?`, [reportId]);
      removeUploadedFile(existing[0].screenshot_path);

      return res.json({ message: 'Error report deleted.' });
    } catch (err) {
      return next(err);
    }
  }
);

// GET /api/admin/announcements
router.get('/announcements', async (_req, res, next) => {
  try {
    const [rows] = await pool.execute(
      `SELECT a.id, a.title, a.message, a.priority, a.is_active, a.created_at, a.updated_at,
              u.full_name AS author_name
       FROM announcements a
       JOIN users u ON u.id = a.created_by
       ORDER BY a.created_at DESC`
    );
    return res.json({
      announcements: rows.map((a) => ({ ...a, is_active: Boolean(a.is_active) }))
    });
  } catch (err) {
    return next(err);
  }
});

// POST /api/admin/announcements
router.post(
  '/announcements',
  [
    body('title').trim().isLength({ min: 3, max: 180 }).withMessage('Title must be 3–180 characters.'),
    body('message').trim().isLength({ min: 5, max: 3000 }).withMessage('Message must be 5–3000 characters.'),
    body('priority').optional().isIn(PRIORITIES).withMessage('Invalid priority level.')
  ],
  async (req, res, next) => {
    try {
      if (!handleValidation(req, res)) return;

      const priority = req.body.priority || 'Normal';
      const [result] = await pool.execute(
        `INSERT INTO announcements (created_by, title, message, priority, is_active)
         VALUES (?, ?, ?, ?, 1)`,
        [req.user.id, req.body.title.trim(), req.body.message.trim(), priority]
      );

      const [rows] = await pool.execute(
        `SELECT a.id, a.title, a.message, a.priority, a.is_active, a.created_at, u.full_name AS author_name
         FROM announcements a
         JOIN users u ON u.id = a.created_by
         WHERE a.id = ? LIMIT 1`,
        [result.insertId]
      );

      return res.status(201).json({
        message: 'Announcement posted successfully.',
        announcement: { ...rows[0], is_active: Boolean(rows[0].is_active) }
      });
    } catch (err) {
      return next(err);
    }
  }
);

// PUT /api/admin/announcements/:id
router.put(
  '/announcements/:id',
  [
    param('id').isInt({ min: 1 }).withMessage('Invalid announcement ID.'),
    body('title').trim().isLength({ min: 3, max: 180 }).withMessage('Title must be 3–180 characters.'),
    body('message').trim().isLength({ min: 5, max: 3000 }).withMessage('Message must be 5–3000 characters.'),
    body('priority').optional().isIn(PRIORITIES).withMessage('Invalid priority level.'),
    body('is_active').optional().isBoolean().withMessage('Invalid status value.')
  ],
  async (req, res, next) => {
    try {
      if (!handleValidation(req, res)) return;
      const id = Number(req.params.id);

      const [existing] = await pool.execute(
        `SELECT id, priority, is_active FROM announcements WHERE id = ? LIMIT 1`,
        [id]
      );
      if (existing.length === 0) {
        return res.status(404).json({ error: 'Announcement not found.' });
      }

      const priority = req.body.priority || existing[0].priority;
      const isActive = typeof req.body.is_active === 'boolean'
        ? (req.body.is_active ? 1 : 0)
        : existing[0].is_active;

      await pool.execute(
        `UPDATE announcements SET title = ?, message = ?, priority = ?, is_active = ? WHERE id = ?`,
        [req.body.title.trim(), req.body.message.trim(), priority, isActive, id]
      );

      const [rows] = await pool.execute(
        `SELECT a.id, a.title, a.message, a.priority, a.is_active, a.created_at, a.updated_at, u.full_name AS author_name
         FROM announcements a
         JOIN users u ON u.id = a.created_by
         WHERE a.id = ? LIMIT 1`,
        [id]
      );

      return res.json({
        message: 'Announcement updated.',
        announcement: { ...rows[0], is_active: Boolean(rows[0].is_active) }
      });
    } catch (err) {
      return next(err);
    }
  }
);

// DELETE /api/admin/announcements/:id
router.delete(
  '/announcements/:id',
  [param('id').isInt({ min: 1 }).withMessage('Invalid announcement ID.')],
  async (req, res, next) => {
    try {
      if (!handleValidation(req, res)) return;
      const [result] = await pool.execute(`DELETE FROM announcements WHERE id = ?`, [Number(req.params.id)]);
      if (result.affectedRows === 0) {
        return res.status(404).json({ error: 'Announcement not found.' });
      }
      return res.json({ message: 'Announcement deleted.' });
    } catch (err) {
      return next(err);
    }
  }
);

module.exports = router;
