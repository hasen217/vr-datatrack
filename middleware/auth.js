const jwt = require('jsonwebtoken');
const { pool } = require('../database/db');

const COOKIE_NAME = 'vr_token';

function getJwtSecret() {
  if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 16) {
    throw new Error('JWT_SECRET must be set in .env (at least 16 characters).');
  }
  return process.env.JWT_SECRET;
}

function safeUser(row) {
  return {
    id: row.id,
    employee_code: row.employee_code,
    full_name: row.full_name,
    email: row.email,
    role: row.role,
    department: row.department,
    designation: row.designation,
    phone: row.phone,
    is_active: Boolean(row.is_active),
    created_at: row.created_at,
    updated_at: row.updated_at
  };
}

function issueToken(res, user) {
  const token = jwt.sign(
    { sub: user.id, role: user.role },
    getJwtSecret(),
    { expiresIn: '12h' }
  );

  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: 12 * 60 * 60 * 1000,
    path: '/'
  });

  return token;
}

function clearToken(res) {
  res.clearCookie(COOKIE_NAME, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/'
  });
}

function extractToken(req) {
  if (req.cookies && req.cookies[COOKIE_NAME]) {
    return req.cookies[COOKIE_NAME];
  }
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  return null;
}

async function requireAuth(req, res, next) {
  try {
    const token = extractToken(req);
    if (!token) {
      return res.status(401).json({ error: 'Authentication required. Please sign in.' });
    }

    let payload;
    try {
      payload = jwt.verify(token, getJwtSecret());
    } catch {
      clearToken(res);
      return res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
    }

    const [rows] = await pool.execute(
      `SELECT id, employee_code, full_name, email, role, department, designation, phone, is_active, created_at, updated_at
       FROM users
       WHERE id = ?
       LIMIT 1`,
      [payload.sub]
    );

    if (rows.length === 0) {
      clearToken(res);
      return res.status(401).json({ error: 'Account not found.' });
    }

    const user = rows[0];
    if (!user.is_active) {
      clearToken(res);
      return res.status(403).json({ error: 'Your account has been deactivated. Contact an administrator.' });
    }

    req.user = safeUser(user);
    return next();
  } catch (err) {
    return next(err);
  }
}

function requireAdmin(req, res, next) {
  if (!req.user || req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Administrator access required.' });
  }
  return next();
}

module.exports = {
  COOKIE_NAME,
  safeUser,
  issueToken,
  clearToken,
  requireAuth,
  requireAdmin
};
