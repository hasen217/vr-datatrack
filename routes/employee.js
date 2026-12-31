const fs = require('fs');
const path = require('path');
const express = require('express');
const { body, param, validationResult } = require('express-validator');
const { pool } = require('../database/db');
const { requireAuth } = require('../middleware/auth');
const { UPLOADS_DIR, uploadScreenshot } = require('../middleware/upload');

const router = express.Router();

const TASK_STATUSES = ['Pending', 'In Progress', 'Completed', 'Blocked'];
const ERROR_CATEGORIES = [
  'Hardware / Headset',
  'Software / App',
  'Data Quality',
  'Network / Sync',
  'Calibration',
  'Other'
];

router.use(requireAuth);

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

function normalizeDateTimeForMySQL(value) {
  if (!value) {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    const ss = String(now.getSeconds()).padStart(2, '0');
    return `${y}-${m}-${d} ${hh}:${mm}:${ss}`;
  }
  const str = String(value).trim().replace('T', ' ');
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(str)) {
    return `${str}:00`;
  }
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(str)) {
    return str;
  }
  return null;
}

function removeUploadedFile(filename) {
  if (!filename) return;
  const safeName = path.basename(filename);
  const fullPath = path.join(UPLOADS_DIR, safeName);
  if (fs.existsSync(fullPath)) {
    fs.unlink(fullPath, () => {});
  }
}

// GET /api/employee/dashboard
router.get('/dashboard', async (req, res, next) => {
  try {
    const employeeId = req.user.id;
    const today = getTodayDateString();

    const [[stats]] = await pool.execute(
      `SELECT
         COALESCE(SUM(total_data_collected), 0) AS total_data_collected,
         COALESCE(SUM(completed_quantity), 0) AS total_completed_quantity,
         COALESCE(ROUND(SUM(working_hours), 2), 0) AS total_working_hours,
         COUNT(*) AS total_updates,
         SUM(CASE WHEN work_date = ? AND task_status = 'Completed' THEN 1 ELSE 0 END) AS today_completed_tasks,
         SUM(CASE WHEN work_date = ? THEN total_data_collected ELSE 0 END) AS today_data_collected,
         COALESCE(ROUND(SUM(CASE WHEN work_date = ? THEN working_hours ELSE 0 END), 2), 0) AS today_working_hours,
         SUM(CASE WHEN task_status = 'Completed' THEN 1 ELSE 0 END) AS completed_tasks,
         SUM(CASE WHEN task_status = 'Pending' THEN 1 ELSE 0 END) AS pending_tasks,
         SUM(CASE WHEN task_status = 'In Progress' THEN 1 ELSE 0 END) AS in_progress_tasks,
         SUM(CASE WHEN task_status = 'Blocked' THEN 1 ELSE 0 END) AS blocked_tasks
       FROM work_updates
       WHERE employee_id = ?`,
      [today, today, today, employeeId]
    );

    const [[errorStats]] = await pool.execute(
      `SELECT
         COUNT(*) AS total_errors,
         SUM(CASE WHEN status = 'Open' THEN 1 ELSE 0 END) AS open_errors,
         SUM(CASE WHEN status = 'In Progress' THEN 1 ELSE 0 END) AS in_progress_errors,
         SUM(CASE WHEN status = 'Resolved' THEN 1 ELSE 0 END) AS resolved_errors
       FROM error_reports
       WHERE employee_id = ?`,
      [employeeId]
    );

    const [todayUpdates] = await pool.execute(
      `SELECT id, work_date, task_name, total_data_collected, completed_quantity, working_hours, task_status, work_description, admin_note, created_at, updated_at
       FROM work_updates
       WHERE employee_id = ? AND work_date = ?
       ORDER BY created_at DESC`,
      [employeeId, today]
    );

    const [recentUpdates] = await pool.execute(
      `SELECT id, work_date, task_name, total_data_collected, completed_quantity, working_hours, task_status, work_description, admin_note, created_at, updated_at
       FROM work_updates
       WHERE employee_id = ?
       ORDER BY work_date DESC, created_at DESC
       LIMIT 6`,
      [employeeId]
    );

    const [recentErrors] = await pool.execute(
      `SELECT id, title, task_name, category, status, reported_at, admin_response, screenshot_path
       FROM error_reports
       WHERE employee_id = ?
       ORDER BY reported_at DESC, created_at DESC
       LIMIT 5`,
      [employeeId]
    );

    const [dailyTrend] = await pool.execute(
      `SELECT
         work_date,
         SUM(total_data_collected) AS data_collected,
         SUM(completed_quantity) AS completed_quantity,
         ROUND(SUM(working_hours), 2) AS working_hours
       FROM work_updates
       WHERE employee_id = ?
       GROUP BY work_date
       ORDER BY work_date DESC
       LIMIT 7`,
      [employeeId]
    );

    const [announcements] = await pool.execute(
      `SELECT a.id, a.title, a.message, a.priority, a.created_at, u.full_name AS author_name
       FROM announcements a
       JOIN users u ON u.id = a.created_by
       WHERE a.is_active = 1
       ORDER BY a.created_at DESC
       LIMIT 5`
    );

    const totalCollected = Number(stats.total_data_collected || 0);
    const totalCompletedQty = Number(stats.total_completed_quantity || 0);
    const completionRate = totalCollected > 0
      ? Math.round((totalCompletedQty / totalCollected) * 100)
      : 0;

    return res.json({
      today,
      summary: {
        total_data_collected: totalCollected,
        total_completed_quantity: totalCompletedQty,
        total_working_hours: Number(stats.total_working_hours || 0),
        total_updates: Number(stats.total_updates || 0),
        today_completed_tasks: Number(stats.today_completed_tasks || 0),
        today_data_collected: Number(stats.today_data_collected || 0),
        today_working_hours: Number(stats.today_working_hours || 0),
        completed_tasks: Number(stats.completed_tasks || 0),
        pending_tasks: Number(stats.pending_tasks || 0),
        in_progress_tasks: Number(stats.in_progress_tasks || 0),
        blocked_tasks: Number(stats.blocked_tasks || 0),
        completion_rate: completionRate,
        total_errors: Number(errorStats.total_errors || 0),
        open_errors: Number(errorStats.open_errors || 0),
        in_progress_errors: Number(errorStats.in_progress_errors || 0),
        resolved_errors: Number(errorStats.resolved_errors || 0)
      },
      todayUpdates,
      recentUpdates,
      recentErrors,
      dailyTrend: dailyTrend.reverse(),
      announcements
    });
  } catch (err) {
    return next(err);
  }
});

// GET /api/employee/work-updates
router.get('/work-updates', async (req, res, next) => {
  try {
    const conditions = ['w.employee_id = ?'];
    const params = [req.user.id];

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
      conditions.push('(w.task_name LIKE ? OR w.work_description LIKE ?)');
      params.push(q, q);
    }

    const [rows] = await pool.execute(
      `SELECT w.id, w.employee_id, u.full_name AS employee_name, w.work_date, w.task_name,
              w.total_data_collected, w.completed_quantity, w.working_hours,
              w.task_status, w.work_description, w.admin_note, w.created_at, w.updated_at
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

const workUpdateValidation = [
  body('work_date')
    .matches(/^\d{4}-\d{2}-\d{2}$/)
    .withMessage('Please provide a valid date (YYYY-MM-DD).')
    .custom((value) => {
      const parsed = new Date(`${value}T00:00:00`);
      if (Number.isNaN(parsed.getTime())) {
        throw new Error('Invalid date.');
      }
      const tomorrow = new Date();
      tomorrow.setDate(tomorrow.getDate() + 1);
      if (parsed > tomorrow) {
        throw new Error('Work date cannot be in the future.');
      }
      return true;
    }),
  body('task_name')
    .trim()
    .isLength({ min: 2, max: 160 })
    .withMessage('Task name must be between 2 and 160 characters.'),
  body('total_data_collected')
    .isInt({ min: 0, max: 10000000 })
    .withMessage('Total data collected must be a non-negative whole number.')
    .toInt(),
  body('completed_quantity')
    .isInt({ min: 0, max: 10000000 })
    .withMessage('Completed quantity must be a non-negative whole number.')
    .toInt()
    .custom((value, { req }) => {
      const total = Number(req.body.total_data_collected);
      if (!Number.isNaN(total) && Number(value) > total) {
        throw new Error('Completed quantity cannot exceed total data collected.');
      }
      return true;
    }),
  body('working_hours')
    .isFloat({ min: 0.1, max: 24 })
    .withMessage('Working hours must be between 0.1 and 24.')
    .toFloat(),
  body('task_status')
    .isIn(TASK_STATUSES)
    .withMessage(`Task status must be one of: ${TASK_STATUSES.join(', ')}.`),
  body('work_description')
    .trim()
    .isLength({ min: 5, max: 2000 })
    .withMessage('Work description must be between 5 and 2000 characters.')
];

// POST /api/employee/work-updates
router.post('/work-updates', workUpdateValidation, async (req, res, next) => {
  try {
    if (!handleValidation(req, res)) return;

    const {
      work_date,
      task_name,
      total_data_collected,
      completed_quantity,
      working_hours,
      task_status,
      work_description
    } = req.body;

    // Always bind to authenticated employee id
    const [result] = await pool.execute(
      `INSERT INTO work_updates
         (employee_id, work_date, task_name, total_data_collected, completed_quantity, working_hours, task_status, work_description)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        req.user.id,
        work_date,
        task_name.trim(),
        Number(total_data_collected),
        Number(completed_quantity),
        Number(Number(working_hours).toFixed(2)),
        task_status,
        work_description.trim()
      ]
    );

    const [rows] = await pool.execute(
      `SELECT w.id, w.employee_id, u.full_name AS employee_name, w.work_date, w.task_name,
              w.total_data_collected, w.completed_quantity, w.working_hours,
              w.task_status, w.work_description, w.admin_note, w.created_at, w.updated_at
       FROM work_updates w
       JOIN users u ON u.id = w.employee_id
       WHERE w.id = ? LIMIT 1`,
      [result.insertId]
    );

    return res.status(201).json({
      message: 'Daily work update submitted successfully.',
      update: rows[0]
    });
  } catch (err) {
    return next(err);
  }
});

// PUT /api/employee/work-updates/:id (own records only)
router.put(
  '/work-updates/:id',
  [param('id').isInt({ min: 1 }).withMessage('Invalid update ID.'), ...workUpdateValidation],
  async (req, res, next) => {
    try {
      if (!handleValidation(req, res)) return;

      const updateId = Number(req.params.id);
      const [existing] = await pool.execute(
        `SELECT id, employee_id FROM work_updates WHERE id = ? LIMIT 1`,
        [updateId]
      );

      if (existing.length === 0) {
        return res.status(404).json({ error: 'Work update not found.' });
      }
      if (existing[0].employee_id !== req.user.id) {
        return res.status(403).json({ error: 'You cannot edit another employee\'s work record.' });
      }

      const {
        work_date,
        task_name,
        total_data_collected,
        completed_quantity,
        working_hours,
        task_status,
        work_description
      } = req.body;

      await pool.execute(
        `UPDATE work_updates
         SET work_date = ?, task_name = ?, total_data_collected = ?, completed_quantity = ?,
             working_hours = ?, task_status = ?, work_description = ?
         WHERE id = ? AND employee_id = ?`,
        [
          work_date,
          task_name.trim(),
          Number(total_data_collected),
          Number(completed_quantity),
          Number(Number(working_hours).toFixed(2)),
          task_status,
          work_description.trim(),
          updateId,
          req.user.id
        ]
      );

      const [rows] = await pool.execute(
        `SELECT w.id, w.employee_id, u.full_name AS employee_name, w.work_date, w.task_name,
                w.total_data_collected, w.completed_quantity, w.working_hours,
                w.task_status, w.work_description, w.admin_note, w.created_at, w.updated_at
         FROM work_updates w
         JOIN users u ON u.id = w.employee_id
         WHERE w.id = ? LIMIT 1`,
        [updateId]
      );

      return res.json({
        message: 'Work update saved successfully.',
        update: rows[0]
      });
    } catch (err) {
      return next(err);
    }
  }
);

// DELETE /api/employee/work-updates/:id (own records only)
router.delete(
  '/work-updates/:id',
  [param('id').isInt({ min: 1 }).withMessage('Invalid update ID.')],
  async (req, res, next) => {
    try {
      if (!handleValidation(req, res)) return;

      const updateId = Number(req.params.id);
      const [existing] = await pool.execute(
        `SELECT id, employee_id FROM work_updates WHERE id = ? LIMIT 1`,
        [updateId]
      );

      if (existing.length === 0) {
        return res.status(404).json({ error: 'Work update not found.' });
      }
      if (existing[0].employee_id !== req.user.id) {
        return res.status(403).json({ error: 'You cannot delete another employee\'s work record.' });
      }

      await pool.execute(
        `DELETE FROM work_updates WHERE id = ? AND employee_id = ?`,
        [updateId, req.user.id]
      );

      return res.json({ message: 'Work update deleted successfully.' });
    } catch (err) {
      return next(err);
    }
  }
);

// GET /api/employee/errors
router.get('/errors', async (req, res, next) => {
  try {
    const conditions = ['e.employee_id = ?'];
    const params = [req.user.id];

    if (req.query.status && ['Open', 'In Progress', 'Resolved'].includes(req.query.status)) {
      conditions.push('e.status = ?');
      params.push(req.query.status);
    }
    if (req.query.category && ERROR_CATEGORIES.includes(req.query.category)) {
      conditions.push('e.category = ?');
      params.push(req.query.category);
    }
    if (req.query.search && req.query.search.trim()) {
      const q = `%${req.query.search.trim()}%`;
      conditions.push('(e.title LIKE ? OR e.task_name LIKE ? OR e.description LIKE ?)');
      params.push(q, q, q);
    }

    const [rows] = await pool.execute(
      `SELECT e.id, e.employee_id, u.full_name AS employee_name, e.title, e.description,
              e.task_name, e.category, e.screenshot_path, e.screenshot_original_name,
              e.reported_at, e.status, e.admin_response, e.resolved_at, e.created_at, e.updated_at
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

// POST /api/employee/errors (multipart/form-data with optional screenshot)
router.post(
  '/errors',
  (req, res, next) => {
    uploadScreenshot.single('screenshot')(req, res, (err) => {
      if (err) {
        if (err.code === 'LIMIT_FILE_SIZE') {
          return res.status(400).json({ error: 'Screenshot file must be 5 MB or smaller.' });
        }
        return res.status(400).json({ error: err.message || 'Invalid screenshot upload.' });
      }
      return next();
    });
  },
  [
    body('title')
      .trim()
      .isLength({ min: 3, max: 180 })
      .withMessage('Error title must be between 3 and 180 characters.'),
    body('description')
      .trim()
      .isLength({ min: 5, max: 3000 })
      .withMessage('Error description must be between 5 and 3000 characters.'),
    body('task_name')
      .trim()
      .isLength({ min: 2, max: 160 })
      .withMessage('Task name must be between 2 and 160 characters.'),
    body('category')
      .isIn(ERROR_CATEGORIES)
      .withMessage('Please select a valid error category.')
  ],
  async (req, res, next) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        if (req.file) removeUploadedFile(req.file.filename);
        return res.status(400).json({ error: errors.array()[0].msg, errors: errors.array() });
      }

      const reportedAt = normalizeDateTimeForMySQL(req.body.reported_at);
      if (!reportedAt) {
        if (req.file) removeUploadedFile(req.file.filename);
        return res.status(400).json({ error: 'Please provide a valid date and time.' });
      }

      const screenshotPath = req.file ? req.file.filename : null;
      const screenshotOriginal = req.file ? req.file.originalname.slice(0, 255) : null;

      // Employees always create errors with status 'Open'
      const [result] = await pool.execute(
        `INSERT INTO error_reports
           (employee_id, title, description, task_name, category, screenshot_path, screenshot_original_name, reported_at, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Open')`,
        [
          req.user.id,
          req.body.title.trim(),
          req.body.description.trim(),
          req.body.task_name.trim(),
          req.body.category,
          screenshotPath,
          screenshotOriginal,
          reportedAt
        ]
      );

      const [rows] = await pool.execute(
        `SELECT e.id, e.employee_id, u.full_name AS employee_name, e.title, e.description,
                e.task_name, e.category, e.screenshot_path, e.screenshot_original_name,
                e.reported_at, e.status, e.admin_response, e.resolved_at, e.created_at, e.updated_at
         FROM error_reports e
         JOIN users u ON u.id = e.employee_id
         WHERE e.id = ? LIMIT 1`,
        [result.insertId]
      );

      return res.status(201).json({
        message: 'Error report submitted successfully.',
        errorReport: rows[0]
      });
    } catch (err) {
      if (req.file) removeUploadedFile(req.file.filename);
      return next(err);
    }
  }
);

// DELETE /api/employee/errors/:id (own Open reports only)
router.delete(
  '/errors/:id',
  [param('id').isInt({ min: 1 }).withMessage('Invalid error report ID.')],
  async (req, res, next) => {
    try {
      if (!handleValidation(req, res)) return;

      const reportId = Number(req.params.id);
      const [existing] = await pool.execute(
        `SELECT id, employee_id, status, screenshot_path FROM error_reports WHERE id = ? LIMIT 1`,
        [reportId]
      );

      if (existing.length === 0) {
        return res.status(404).json({ error: 'Error report not found.' });
      }
      if (existing[0].employee_id !== req.user.id) {
        return res.status(403).json({ error: 'You cannot delete another employee\'s error report.' });
      }
      if (existing[0].status !== 'Open') {
        return res.status(400).json({ error: 'Only open error reports can be deleted.' });
      }

      await pool.execute(
        `DELETE FROM error_reports WHERE id = ? AND employee_id = ?`,
        [reportId, req.user.id]
      );
      removeUploadedFile(existing[0].screenshot_path);

      return res.json({ message: 'Error report deleted successfully.' });
    } catch (err) {
      return next(err);
    }
  }
);

// GET /api/employee/announcements
router.get('/announcements', async (_req, res, next) => {
  try {
    const [rows] = await pool.execute(
      `SELECT a.id, a.title, a.message, a.priority, a.created_at, u.full_name AS author_name
       FROM announcements a
       JOIN users u ON u.id = a.created_by
       WHERE a.is_active = 1
       ORDER BY a.created_at DESC`
    );
    return res.json({ announcements: rows });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
