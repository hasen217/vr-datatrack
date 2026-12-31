# VR DataTrack — VR Data Collection Management Website

**VR DataTrack** is a simple, secure, and responsive web application for managing and monitoring VR data collection work submitted transparently by employees.

## Features

- **Secure Authentication & RBAC**: Bcrypt-hashed passwords, HttpOnly JWT cookie sessions, login rate limiting, role-based access (`admin` / `employee`), and active-account verification on every request.
- **Employee Portal**:
  - Personal dashboard with Total Data Collected, Today's Completed Tasks, Total VR Working Hours, Pending Tasks, Reported Errors, Daily Work Summary, 7-day trend chart, and Announcements.
  - Daily Work Update submission (Date, auto-filled Employee Name, Task Name, Total Data Collected, Completed Quantity, Working Hours, Task Status, Work Description) with live completion preview and validation.
  - Work History with search/status/date filters and edit/delete for **own records only**.
  - Error Reporting with category, date & time, optional screenshot upload (PNG/JPG/WEBP/GIF up to 5 MB), status tracking (`Open`, `In Progress`, `Resolved`), and admin replies.
  - Profile view/edit & password change.
- **Admin Console**:
  - Global operations dashboard with live KPIs, daily trend chart, task status breakdown, recent work updates, top contributors, and recent error reports.
  - Employee Management: create accounts, search/filter by status & department, view individual performance drill-down, edit details, activate/deactivate accounts, and reset passwords.
  - Work Updates Review: search/filter across all employees, add admin review notes, update status, delete.
  - Error Reports Management: inspect attached screenshots, update status (`Open` / `In Progress` / `Resolved`), write resolution notes.
  - Reports & Analytics: Daily, Weekly, Monthly, Custom Range, and All-Time filters with 6 Chart.js visualizations plus **Export Excel (`.xlsx`)** and **Export PDF** generated from live MySQL data.
  - Announcements management (create, publish/hide, delete).
- **UI & Design**: Clean enterprise layout, sidebar navigation, responsive mobile drawer, Light & Dark mode toggle, zero hidden monitoring, zero fake employee data.

## Technology Stack

- **Frontend**: HTML5, CSS3, Vanilla JavaScript, Chart.js (served locally from `node_modules`)
- **Backend**: Node.js, Express.js
- **Database**: MySQL / MariaDB (`vr_datatrack`)
- **Exports**: `exceljs` (`.xlsx`) and `pdfkit` (`.pdf`)

## Setup Instructions

1. **Install dependencies**:
   ```bash
   npm install
   ```

2. **Configure environment**:
   Copy `.env.example` to `.env` and update your MySQL credentials and `JWT_SECRET`.

3. **Initialize the database**:
   Make sure MySQL or MariaDB is running, then run:
   ```bash
   npm run init-db
   ```
   This creates the `vr_datatrack` database, all tables, and **only** the initial Admin account (no fake employee records or reports are inserted).

   Default initial admin login (configured in `.env`):
   - **Email**: `admin@vrdatatrack.local`
   - **Password**: `ChangeMe@123`

   Please sign in and change this password right away from **My Profile → Change Password**.

4. **Start the server**:
   ```bash
   npm start
   ```
   Open `http://localhost:4000` in your browser:
   - **Portal Chooser**: `http://localhost:4000/`
   - **Employee Login**: `http://localhost:4000/employee-login`
   - **Admin Login**: `http://localhost:4000/admin-login`

## Free Public Deployment (Render + Free MySQL)

This project includes a ready-to-use `render.yaml` Blueprint and optional `DB_SSL=true` support for cloud MySQL providers:

1. Create a free MySQL-compatible database on **TiDB Cloud Serverless** (https://tidbcloud.com) or **Aiven** (https://aiven.io) and copy its `host`, `port`, `user`, `password`, and `database`.
2. Sign in to **Render** (https://render.com) with GitHub.
3. Click **New + → Blueprint** and select **`hasen217/vr-datatrack`**.
4. Enter the prompted environment variables (`DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`, and your chosen `ADMIN_PASSWORD`).
   - `DB_SSL=true`, `NODE_ENV=production`, and a secure `JWT_SECRET` are configured automatically.
5. Click **Apply** — Render installs dependencies, runs `npm run init-db`, starts the server, and gives you a free public `https://vr-datatrack.onrender.com` link anyone can open.

> **Note**: GitHub Pages only serves static HTML/CSS/JS and cannot run Node.js, Express, or MySQL. Use Render + free MySQL so login, daily updates, error uploads, charts, and PDF/Excel exports all work live.

## Project Structure

```
VR DataTrack/
├── database/
│   ├── db.js           # MySQL connection pool
│   └── schema.sql      # Database tables and indexes
├── middleware/
│   ├── auth.js         # JWT auth & role checks
│   └── upload.js       # Validated screenshot uploads
├── routes/
│   ├── auth.js         # Login, logout, profile, password
│   ├── employee.js     # Employee dashboard, updates, errors, announcements
│   ├── admin.js        # Admin management endpoints
│   └── reports.js      # Analytics + PDF & Excel exports
├── scripts/
│   └── init-db.js      # Schema setup & initial admin seed
├── public/
│   ├── css/style.css   # Responsive light/dark theme stylesheet
│   ├── js/             # api.js, auth.js, employee.js, admin.js
│   ├── index.html      # Login page
│   ├── employee.html   # Employee portal
│   └── admin.html      # Admin console
└── server.js           # Express app entry point
```

## Security & Privacy Notes

- All work records are submitted explicitly by employees; no hidden tracking is implemented.
- Every employee API route verifies `employee_id === req.user.id` server-side so employees can never view or edit another employee's records or screenshots.
- Error screenshots are served through an authenticated endpoint (`/api/uploads/:filename`) that allows access only to the owning employee or an administrator.
- All database queries use parameterized prepared statements and all rendered HTML values are escaped.
