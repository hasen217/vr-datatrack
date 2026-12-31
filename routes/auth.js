const express = require('express');
const bcrypt = require('bcryptjs');
const { body, validationResult } = require('express-validator');
const { pool } = require('../database/db');
const { safeUser, issueToken, clearToken, requireAuth } = require('../middleware/auth');

const router = express.Router();

function handleValidation(req, res) {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    res.status(400).json({ error: errors.array()[0].msg, errors: errors.array() });
    return false;
  }
  return true;
}

// POST /api/auth/login
router.post(
  '/login',
  [
    body('email').trim().isEmail().withMessage('Please enter a valid email address.').normalizeEmail(),
    body('password').isString().notEmpty().withMessage('Password is required.')
  ],
  async (req, res, next) => {
    try {
      if (!handleValidation(req, res)) return;

      const { email, password, expected_role } = req.body;
      const [rows] = await pool.execute(
        `SELECT id, employee_code, full_name, email, password_hash, role, department, designation, phone, is_active, created_at, updated_at
         FROM users
         WHERE LOWER(email) = LOWER(?)
         LIMIT 1`,
        [email]
      );

      if (rows.length === 0) {
        return res.status(401).json({ error: 'Invalid email or password.' });
      }

      const user = rows[0];
      const match = await bcrypt.compare(password, user.password_hash);
      if (!match) {
        return res.status(401).json({ error: 'Invalid email or password.' });
      }

      if (!user.is_active) {
        return res.status(403).json({ error: 'Your account is deactivated. Please contact your administrator.' });
      }

      if (expected_role === 'admin' && user.role !== 'admin') {
        return res.status(403).json({ error: 'This is an Employee account. Please sign in using the Employee Login page.' });
      }
      if (expected_role === 'employee' && user.role !== 'employee') {
        return res.status(403).json({ error: 'This is an Administrator account. Please sign in using the Admin Login page.' });
      }

      const token = issueToken(res, user);
      return res.json({
        message: 'Signed in successfully.',
        token,
        user: safeUser(user)
      });
    } catch (err) {
      return next(err);
    }
  }
);

// POST /api/auth/logout
router.post('/logout', (_req, res) => {
  clearToken(res);
  return res.json({ message: 'Signed out successfully.' });
});

// GET /api/auth/me
router.get('/me', requireAuth, (req, res) => {
  return res.json({ user: req.user });
});

// PUT /api/auth/profile
router.put(
  '/profile',
  requireAuth,
  [
    body('full_name')
      .trim()
      .isLength({ min: 2, max: 120 })
      .withMessage('Full name must be between 2 and 120 characters.'),
    body('phone')
      .optional({ values: 'falsy' })
      .trim()
      .isLength({ max: 30 })
      .withMessage('Phone number must be at most 30 characters.')
      .matches(/^[0-9+\-()\s]*$/)
      .withMessage('Phone number contains invalid characters.')
  ],
  async (req, res, next) => {
    try {
      if (!handleValidation(req, res)) return;

      const fullName = req.body.full_name.trim();
      const phone = (req.body.phone || '').trim();

      await pool.execute(
        `UPDATE users SET full_name = ?, phone = ? WHERE id = ?`,
        [fullName, phone, req.user.id]
      );

      const [rows] = await pool.execute(
        `SELECT id, employee_code, full_name, email, role, department, designation, phone, is_active, created_at, updated_at
         FROM users WHERE id = ? LIMIT 1`,
        [req.user.id]
      );

      return res.json({
        message: 'Profile updated successfully.',
        user: safeUser(rows[0])
      });
    } catch (err) {
      return next(err);
    }
  }
);

// PUT /api/auth/password
router.put(
  '/password',
  requireAuth,
  [
    body('current_password').isString().notEmpty().withMessage('Current password is required.'),
    body('new_password')
      .isString()
      .isLength({ min: 8, max: 100 })
      .withMessage('New password must be at least 8 characters long.')
  ],
  async (req, res, next) => {
    try {
      if (!handleValidation(req, res)) return;

      const { current_password, new_password } = req.body;
      const [rows] = await pool.execute(
        `SELECT password_hash FROM users WHERE id = ? LIMIT 1`,
        [req.user.id]
      );

      if (rows.length === 0) {
        return res.status(404).json({ error: 'Account not found.' });
      }

      const match = await bcrypt.compare(current_password, rows[0].password_hash);
      if (!match) {
        return res.status(400).json({ error: 'Current password is incorrect.' });
      }

      const newHash = await bcrypt.hash(new_password, 12);
      await pool.execute(`UPDATE users SET password_hash = ? WHERE id = ?`, [newHash, req.user.id]);

      return res.json({ message: 'Password updated successfully.' });
    } catch (err) {
      return next(err);
    }
  }
);

module.exports = router;
