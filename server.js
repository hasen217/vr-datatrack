const path = require('path');
const fs = require('fs');
const express = require('express');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const rateLimit = require('express-rate-limit');
require('dotenv').config();

const { testConnection, pool } = require('./database/db');
const { requireAuth } = require('./middleware/auth');
const { UPLOADS_DIR } = require('./middleware/upload');

const authRoutes = require('./routes/auth');
const employeeRoutes = require('./routes/employee');
const adminRoutes = require('./routes/admin');
const reportsRoutes = require('./routes/reports');

const app = express();
const PORT = Number(process.env.PORT || 4000);

// Trust Render/cloud reverse proxy so secure cookies and rate limiting work properly
if (process.env.NODE_ENV === 'production') {
  app.set('trust proxy', 1);
}

// Security headers (allow local assets & inline-safe styles/data URLs for images/charts)
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:', 'blob:'],
        connectSrc: ["'self'"],
        fontSrc: ["'self'"],
        objectSrc: ["'none'"],
        frameAncestors: ["'none'"]
      }
    }
  })
);

app.use(cookieParser());
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));

// Rate limiting on authentication endpoint
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many sign-in attempts. Please wait a few minutes and try again.' }
});
app.use('/api/auth/login', loginLimiter);

// Health check
app.get('/api/health', async (_req, res) => {
  try {
    await testConnection();
    res.json({ status: 'ok', database: 'connected', app: 'VR DataTrack' });
  } catch {
    res.status(503).json({ status: 'error', database: 'disconnected' });
  }
});

// Authenticated screenshot download/view (admin or owning employee only)
app.get('/api/uploads/:filename', requireAuth, async (req, res, next) => {
  try {
    const filename = path.basename(req.params.filename || '');
    if (!filename || !/^[a-zA-Z0-9._-]+$/.test(filename)) {
      return res.status(400).json({ error: 'Invalid file name.' });
    }

    const [rows] = await pool.execute(
      `SELECT employee_id, screenshot_path FROM error_reports WHERE screenshot_path = ? LIMIT 1`,
      [filename]
    );

    if (rows.length === 0) {
      return res.status(404).json({ error: 'Screenshot not found.' });
    }
    if (req.user.role !== 'admin' && rows[0].employee_id !== req.user.id) {
      return res.status(403).json({ error: 'Access denied.' });
    }

    const filePath = path.join(UPLOADS_DIR, filename);
    if (!fs.existsSync(filePath)) {
      return res.status(404).json({ error: 'Screenshot file missing on server.' });
    }

    return res.sendFile(filePath);
  } catch (err) {
    return next(err);
  }
});

// API Routes
app.use('/api/auth', authRoutes);
app.use('/api/employee', employeeRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/reports', reportsRoutes);

// Serve local Chart.js bundle (works offline without CDN dependency)
app.get('/vendor/chart.js', (_req, res) => {
  res.sendFile(path.join(__dirname, 'node_modules', 'chart.js', 'dist', 'chart.umd.js'));
});

// Static frontend files
app.use(express.static(path.join(__dirname, 'public')));

// Clean page routes
app.get('/login', (_req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});
app.get('/employee-login', (_req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'employee-login.html'));
});
app.get('/admin-login', (_req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'admin-login.html'));
});
app.get('/employee', (_req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'employee.html'));
});
app.get('/admin', (_req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'admin.html'));
});

// Unknown API route
app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

// Central error handler
app.use((err, _req, res, _next) => {
  console.error('[VR DataTrack Error]', err);
  if (res.headersSent) return;
  const status = err.status || 500;
  res.status(status).json({
    error: status === 500 ? 'An unexpected server error occurred. Please try again.' : err.message
  });
});

async function startServer() {
  try {
    await testConnection();
    app.listen(PORT, () => {
      console.log(`VR DataTrack server running at http://localhost:${PORT}`);
    });
  } catch (err) {
    console.error('Failed to connect to MySQL database:', err.message);
    console.error('Make sure MySQL/MariaDB is running and run "npm run init-db".');
    process.exit(1);
  }
}

startServer();
