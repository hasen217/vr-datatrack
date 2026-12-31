const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');
const mysql = require('mysql2/promise');
require('dotenv').config();

async function initDatabase() {
  const host = process.env.DB_HOST || '127.0.0.1';
  const port = Number(process.env.DB_PORT || 3306);
  const user = process.env.DB_USER || 'root';
  const password = process.env.DB_PASSWORD || '';
  const dbName = process.env.DB_NAME || 'vr_datatrack';

  if (!/^[a-zA-Z0-9_]+$/.test(dbName)) {
    throw new Error('Invalid DB_NAME in .env. Use only letters, numbers, and underscores.');
  }

  const useSsl = String(process.env.DB_SSL || '').toLowerCase() === 'true';
  const sslOpts = useSsl ? { ssl: { minVersion: 'TLSv1.2', rejectUnauthorized: false } } : {};

  let connection;
  try {
    connection = await mysql.createConnection({
      host,
      port,
      user,
      password,
      multipleStatements: true,
      ...sslOpts
    });
    await connection.query(
      `CREATE DATABASE IF NOT EXISTS \`${dbName}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;`
    );
    await connection.query(`USE \`${dbName}\`;`);
  } catch (err) {
    if (connection) {
      await connection.end().catch(() => {});
    }
    // Some managed MySQL providers restrict CREATE DATABASE; connect directly to DB_NAME.
    connection = await mysql.createConnection({
      host,
      port,
      user,
      password,
      database: dbName,
      multipleStatements: true,
      ...sslOpts
    });
  }

  try {
    const schemaPath = path.join(__dirname, '..', 'database', 'schema.sql');
    const schemaSql = fs.readFileSync(schemaPath, 'utf8');
    await connection.query(schemaSql);

    // Seed ONLY the initial admin account if no admin exists yet.
    // No fake employee accounts, work updates, or error reports are created.
    const [admins] = await connection.query(
      `SELECT id, email FROM users WHERE role = 'admin' LIMIT 1`
    );

    if (admins.length === 0) {
      const adminName = (process.env.ADMIN_NAME || 'System Administrator').trim();
      const adminEmail = (process.env.ADMIN_EMAIL || 'admin@vrdatatrack.local').trim().toLowerCase();
      const adminPassword = process.env.ADMIN_PASSWORD || 'ChangeMe@123';
      const passwordHash = await bcrypt.hash(adminPassword, 12);

      await connection.execute(
        `INSERT INTO users (employee_code, full_name, email, password_hash, role, department, designation, phone, is_active)
         VALUES (?, ?, ?, ?, 'admin', 'Administration', 'Operations Admin', '', 1)`,
        ['ADM-001', adminName, adminEmail, passwordHash]
      );

      console.log(`Initial admin account created: ${adminEmail}`);
      console.log('Please sign in and update the default password immediately.');
    } else {
      console.log(`Admin account already exists (${admins[0].email}). Skipping seed.`);
    }

    console.log(`Database "${dbName}" is initialized and ready.`);
  } finally {
    await connection.end();
  }
}

initDatabase().catch((err) => {
  console.error('Database initialization failed:', err.message);
  process.exit(1);
});
