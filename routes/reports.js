const express = require('express');
const ExcelJS = require('exceljs');
const PDFDocument = require('pdfkit');
const { pool } = require('../database/db');
const { requireAuth, requireAdmin } = require('../middleware/auth');

const router = express.Router();

router.use(requireAuth, requireAdmin);

function formatDateYMD(dateObj) {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function buildFilterRange(query) {
  const period = ['daily', 'weekly', 'monthly', 'custom', 'all'].includes(query.period)
    ? query.period
    : 'monthly';

  const now = new Date();
  let from = null;
  let to = null;

  if (period === 'daily') {
    from = formatDateYMD(now);
    to = formatDateYMD(now);
  } else if (period === 'weekly') {
    const start = new Date(now);
    start.setDate(now.getDate() - 6);
    from = formatDateYMD(start);
    to = formatDateYMD(now);
  } else if (period === 'monthly') {
    const start = new Date(now.getFullYear(), now.getMonth(), 1);
    from = formatDateYMD(start);
    to = formatDateYMD(now);
  } else if (period === 'custom') {
    if (query.from && /^\d{4}-\d{2}-\d{2}$/.test(query.from)) from = query.from;
    if (query.to && /^\d{4}-\d{2}-\d{2}$/.test(query.to)) to = query.to;
  }

  const employeeId = query.employee_id && /^\d+$/.test(query.employee_id)
    ? Number(query.employee_id)
    : null;

  return { period, from, to, employeeId };
}

function buildWhereClause(dateColumn, employeeColumn, filters) {
  const conditions = ['1=1'];
  const params = [];

  if (filters.from) {
    conditions.push(`${dateColumn} >= ?`);
    params.push(filters.from);
  }
  if (filters.to) {
    conditions.push(`${dateColumn} <= ?`);
    params.push(filters.to);
  }
  if (filters.employeeId) {
    conditions.push(`${employeeColumn} = ?`);
    params.push(filters.employeeId);
  }

  return { where: conditions.join(' AND '), params };
}

async function fetchReportData(filters) {
  const workFilter = buildWhereClause('w.work_date', 'w.employee_id', filters);
  const errFilter = buildWhereClause('DATE(e.reported_at)', 'e.employee_id', filters);

  const [[workSummary]] = await pool.execute(
    `SELECT
       COUNT(*) AS total_updates,
       COALESCE(SUM(w.total_data_collected), 0) AS total_data_collected,
       COALESCE(SUM(w.completed_quantity), 0) AS total_completed_quantity,
       COALESCE(ROUND(SUM(w.working_hours), 2), 0) AS total_working_hours,
       SUM(CASE WHEN w.task_status = 'Completed' THEN 1 ELSE 0 END) AS completed_tasks,
       SUM(CASE WHEN w.task_status = 'Pending' THEN 1 ELSE 0 END) AS pending_tasks,
       SUM(CASE WHEN w.task_status = 'In Progress' THEN 1 ELSE 0 END) AS in_progress_tasks,
       SUM(CASE WHEN w.task_status = 'Blocked' THEN 1 ELSE 0 END) AS blocked_tasks
     FROM work_updates w
     WHERE ${workFilter.where}`,
    workFilter.params
  );

  const [[errSummary]] = await pool.execute(
    `SELECT
       COUNT(*) AS total_errors,
       SUM(CASE WHEN e.status = 'Open' THEN 1 ELSE 0 END) AS open_errors,
       SUM(CASE WHEN e.status = 'In Progress' THEN 1 ELSE 0 END) AS in_progress_errors,
       SUM(CASE WHEN e.status = 'Resolved' THEN 1 ELSE 0 END) AS resolved_errors
     FROM error_reports e
     WHERE ${errFilter.where}`,
    errFilter.params
  );

  const [dailyTrend] = await pool.execute(
    `SELECT
       w.work_date AS label,
       COALESCE(SUM(w.total_data_collected), 0) AS data_collected,
       COALESCE(SUM(w.completed_quantity), 0) AS completed_quantity,
       COALESCE(ROUND(SUM(w.working_hours), 2), 0) AS working_hours,
       COUNT(*) AS updates_count
     FROM work_updates w
     WHERE ${workFilter.where}
     GROUP BY w.work_date
     ORDER BY w.work_date ASC`,
    workFilter.params
  );

  const [weeklyTrend] = await pool.execute(
    `SELECT
       CONCAT(YEAR(w.work_date), '-W', LPAD(WEEK(w.work_date, 3), 2, '0')) AS label,
       MIN(w.work_date) AS week_start,
       COALESCE(SUM(w.total_data_collected), 0) AS data_collected,
       COALESCE(SUM(w.completed_quantity), 0) AS completed_quantity,
       COALESCE(ROUND(SUM(w.working_hours), 2), 0) AS working_hours,
       COUNT(*) AS updates_count
     FROM work_updates w
     WHERE ${workFilter.where}
     GROUP BY YEAR(w.work_date), WEEK(w.work_date, 3)
     ORDER BY week_start ASC`,
    workFilter.params
  );

  const [monthlyTrend] = await pool.execute(
    `SELECT
       DATE_FORMAT(w.work_date, '%Y-%m') AS label,
       COALESCE(SUM(w.total_data_collected), 0) AS data_collected,
       COALESCE(SUM(w.completed_quantity), 0) AS completed_quantity,
       COALESCE(ROUND(SUM(w.working_hours), 2), 0) AS working_hours,
       COUNT(*) AS updates_count
     FROM work_updates w
     WHERE ${workFilter.where}
     GROUP BY DATE_FORMAT(w.work_date, '%Y-%m')
     ORDER BY label ASC`,
    workFilter.params
  );

  const empConditions = ["u.role = 'employee'"];
  const empParams = [];
  if (filters.employeeId) {
    empConditions.push('u.id = ?');
    empParams.push(filters.employeeId);
  }

  const workJoinConds = ['w.employee_id = u.id'];
  const workJoinParams = [];
  if (filters.from) {
    workJoinConds.push('w.work_date >= ?');
    workJoinParams.push(filters.from);
  }
  if (filters.to) {
    workJoinConds.push('w.work_date <= ?');
    workJoinParams.push(filters.to);
  }

  const errJoinConds = ['e.employee_id = u.id'];
  const errJoinParams = [];
  if (filters.from) {
    errJoinConds.push('DATE(e.reported_at) >= ?');
    errJoinParams.push(filters.from);
  }
  if (filters.to) {
    errJoinConds.push('DATE(e.reported_at) <= ?');
    errJoinParams.push(filters.to);
  }

  const [employeePerformance] = await pool.execute(
    `SELECT
       u.id, u.employee_code, u.full_name, u.department, u.designation,
       COALESCE(ws.total_updates, 0) AS total_updates,
       COALESCE(ws.total_data_collected, 0) AS total_data_collected,
       COALESCE(ws.total_completed_quantity, 0) AS total_completed_quantity,
       COALESCE(ws.total_working_hours, 0) AS total_working_hours,
       COALESCE(ws.completed_tasks, 0) AS completed_tasks,
       COALESCE(ws.pending_tasks, 0) AS pending_tasks,
       COALESCE(ws.in_progress_tasks, 0) AS in_progress_tasks,
       COALESCE(ws.blocked_tasks, 0) AS blocked_tasks,
       COALESCE(es.total_errors, 0) AS total_errors,
       COALESCE(es.open_errors, 0) AS open_errors
     FROM users u
     LEFT JOIN (
       SELECT
         w.employee_id,
         COUNT(*) AS total_updates,
         SUM(w.total_data_collected) AS total_data_collected,
         SUM(w.completed_quantity) AS total_completed_quantity,
         ROUND(SUM(w.working_hours), 2) AS total_working_hours,
         SUM(CASE WHEN w.task_status = 'Completed' THEN 1 ELSE 0 END) AS completed_tasks,
         SUM(CASE WHEN w.task_status = 'Pending' THEN 1 ELSE 0 END) AS pending_tasks,
         SUM(CASE WHEN w.task_status = 'In Progress' THEN 1 ELSE 0 END) AS in_progress_tasks,
         SUM(CASE WHEN w.task_status = 'Blocked' THEN 1 ELSE 0 END) AS blocked_tasks
       FROM work_updates w
       WHERE ${workJoinConds.filter((c) => c !== 'w.employee_id = u.id').join(' AND ') || '1=1'}
       GROUP BY w.employee_id
     ) ws ON ws.employee_id = u.id
     LEFT JOIN (
       SELECT
         e.employee_id,
         COUNT(*) AS total_errors,
         SUM(CASE WHEN e.status IN ('Open', 'In Progress') THEN 1 ELSE 0 END) AS open_errors
       FROM error_reports e
       WHERE ${errJoinConds.filter((c) => c !== 'e.employee_id = u.id').join(' AND ') || '1=1'}
       GROUP BY e.employee_id
     ) es ON es.employee_id = u.id
     WHERE ${empConditions.join(' AND ')}
     ORDER BY total_data_collected DESC, u.full_name ASC`,
    [...workJoinParams, ...errJoinParams, ...empParams]
  );

  const [errorsByCategory] = await pool.execute(
    `SELECT e.category AS label, COUNT(*) AS count
     FROM error_reports e
     WHERE ${errFilter.where}
     GROUP BY e.category
     ORDER BY count DESC`,
    errFilter.params
  );

  const [workUpdates] = await pool.execute(
    `SELECT w.id, u.employee_code, u.full_name AS employee_name, u.department,
            w.work_date, w.task_name, w.total_data_collected, w.completed_quantity,
            w.working_hours, w.task_status, w.work_description, w.admin_note
     FROM work_updates w
     JOIN users u ON u.id = w.employee_id
     WHERE ${workFilter.where}
     ORDER BY w.work_date DESC, w.created_at DESC`,
    workFilter.params
  );

  const [errorReports] = await pool.execute(
    `SELECT e.id, u.employee_code, u.full_name AS employee_name, e.title, e.task_name,
            e.category, e.reported_at, e.status, e.description, e.admin_response, e.resolved_at
     FROM error_reports e
     JOIN users u ON u.id = e.employee_id
     WHERE ${errFilter.where}
     ORDER BY e.reported_at DESC`,
    errFilter.params
  );

  const totalCollected = Number(workSummary.total_data_collected || 0);
  const totalCompletedQty = Number(workSummary.total_completed_quantity || 0);

  return {
    filters,
    summary: {
      total_updates: Number(workSummary.total_updates || 0),
      total_data_collected: totalCollected,
      total_completed_quantity: totalCompletedQty,
      total_working_hours: Number(workSummary.total_working_hours || 0),
      completion_rate: totalCollected > 0 ? Math.round((totalCompletedQty / totalCollected) * 100) : 0,
      completed_tasks: Number(workSummary.completed_tasks || 0),
      pending_tasks: Number(workSummary.pending_tasks || 0),
      in_progress_tasks: Number(workSummary.in_progress_tasks || 0),
      blocked_tasks: Number(workSummary.blocked_tasks || 0),
      total_errors: Number(errSummary.total_errors || 0),
      open_errors: Number(errSummary.open_errors || 0),
      in_progress_errors: Number(errSummary.in_progress_errors || 0),
      resolved_errors: Number(errSummary.resolved_errors || 0)
    },
    dailyTrend,
    weeklyTrend,
    monthlyTrend,
    employeePerformance: employeePerformance.map((e) => ({
      ...e,
      total_updates: Number(e.total_updates || 0),
      total_data_collected: Number(e.total_data_collected || 0),
      total_completed_quantity: Number(e.total_completed_quantity || 0),
      total_working_hours: Number(e.total_working_hours || 0),
      completed_tasks: Number(e.completed_tasks || 0),
      pending_tasks: Number(e.pending_tasks || 0),
      in_progress_tasks: Number(e.in_progress_tasks || 0),
      blocked_tasks: Number(e.blocked_tasks || 0),
      total_errors: Number(e.total_errors || 0),
      open_errors: Number(e.open_errors || 0),
      completion_rate: Number(e.total_data_collected) > 0
        ? Math.round((Number(e.total_completed_quantity) / Number(e.total_data_collected)) * 100)
        : 0
    })),
    errorsByCategory,
    workUpdates,
    errorReports
  };
}

function describeFilterRange(filters) {
  const parts = [`Period: ${filters.period.toUpperCase()}`];
  if (filters.from && filters.to) parts.push(`${filters.from} to ${filters.to}`);
  else if (filters.from) parts.push(`From ${filters.from}`);
  else if (filters.to) parts.push(`Up to ${filters.to}`);
  else parts.push('All Dates');
  if (filters.employeeId) parts.push(`Employee ID: ${filters.employeeId}`);
  return parts.join(' | ');
}

// GET /api/reports/analytics
router.get('/analytics', async (req, res, next) => {
  try {
    const filters = buildFilterRange(req.query);
    const data = await fetchReportData(filters);
    return res.json({
      filters: data.filters,
      summary: data.summary,
      dailyTrend: data.dailyTrend,
      weeklyTrend: data.weeklyTrend,
      monthlyTrend: data.monthlyTrend,
      employeePerformance: data.employeePerformance,
      errorsByCategory: data.errorsByCategory
    });
  } catch (err) {
    return next(err);
  }
});

// GET /api/reports/export/excel
router.get('/export/excel', async (req, res, next) => {
  try {
    const filters = buildFilterRange(req.query);
    const data = await fetchReportData(filters);

    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'VR DataTrack';
    workbook.created = new Date();

    const headerStyle = (row) => {
      row.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
      row.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1D4ED8' } };
      row.alignment = { vertical: 'middle', horizontal: 'left' };
      row.height = 24;
    };

    // Sheet 1: Summary
    const summarySheet = workbook.addWorksheet('Summary');
    summarySheet.columns = [
      { header: 'Metric', key: 'metric', width: 32 },
      { header: 'Value', key: 'value', width: 24 }
    ];
    headerStyle(summarySheet.getRow(1));
    summarySheet.addRows([
      { metric: 'Report Generated At', value: new Date().toLocaleString() },
      { metric: 'Filter Scope', value: describeFilterRange(filters) },
      { metric: 'Total Work Updates', value: data.summary.total_updates },
      { metric: 'Total Data Collected', value: data.summary.total_data_collected },
      { metric: 'Total Completed Quantity', value: data.summary.total_completed_quantity },
      { metric: 'Completion Rate (%)', value: `${data.summary.completion_rate}%` },
      { metric: 'Total VR Working Hours', value: data.summary.total_working_hours },
      { metric: 'Completed Tasks', value: data.summary.completed_tasks },
      { metric: 'In Progress Tasks', value: data.summary.in_progress_tasks },
      { metric: 'Pending Tasks', value: data.summary.pending_tasks },
      { metric: 'Blocked Tasks', value: data.summary.blocked_tasks },
      { metric: 'Total Reported Errors', value: data.summary.total_errors },
      { metric: 'Open Errors', value: data.summary.open_errors },
      { metric: 'In Progress Errors', value: data.summary.in_progress_errors },
      { metric: 'Resolved Errors', value: data.summary.resolved_errors }
    ]);

    // Sheet 2: Employee Performance
    const empSheet = workbook.addWorksheet('Employee Performance');
    empSheet.columns = [
      { header: 'Code', key: 'employee_code', width: 14 },
      { header: 'Employee Name', key: 'full_name', width: 26 },
      { header: 'Department', key: 'department', width: 22 },
      { header: 'Updates', key: 'total_updates', width: 12 },
      { header: 'Data Collected', key: 'total_data_collected', width: 16 },
      { header: 'Completed Qty', key: 'total_completed_quantity', width: 16 },
      { header: 'Completion %', key: 'completion_rate', width: 14 },
      { header: 'VR Hours', key: 'total_working_hours', width: 14 },
      { header: 'Completed Tasks', key: 'completed_tasks', width: 16 },
      { header: 'Pending Tasks', key: 'pending_tasks', width: 15 },
      { header: 'Total Errors', key: 'total_errors', width: 14 },
      { header: 'Open Errors', key: 'open_errors', width: 14 }
    ];
    headerStyle(empSheet.getRow(1));
    empSheet.addRows(data.employeePerformance);

    // Sheet 3: Work Updates
    const updatesSheet = workbook.addWorksheet('Work Updates');
    updatesSheet.columns = [
      { header: 'Date', key: 'work_date', width: 14 },
      { header: 'Code', key: 'employee_code', width: 12 },
      { header: 'Employee', key: 'employee_name', width: 24 },
      { header: 'Task Name', key: 'task_name', width: 28 },
      { header: 'Total Collected', key: 'total_data_collected', width: 16 },
      { header: 'Completed Qty', key: 'completed_quantity', width: 15 },
      { header: 'Hours', key: 'working_hours', width: 10 },
      { header: 'Status', key: 'task_status', width: 14 },
      { header: 'Work Description', key: 'work_description', width: 42 },
      { header: 'Admin Note', key: 'admin_note', width: 32 }
    ];
    headerStyle(updatesSheet.getRow(1));
    updatesSheet.addRows(data.workUpdates);

    // Sheet 4: Error Reports
    const errSheet = workbook.addWorksheet('Error Reports');
    errSheet.columns = [
      { header: 'Reported At', key: 'reported_at', width: 20 },
      { header: 'Code', key: 'employee_code', width: 12 },
      { header: 'Employee', key: 'employee_name', width: 24 },
      { header: 'Error Title', key: 'title', width: 28 },
      { header: 'Task Name', key: 'task_name', width: 24 },
      { header: 'Category', key: 'category', width: 20 },
      { header: 'Status', key: 'status', width: 14 },
      { header: 'Description', key: 'description', width: 40 },
      { header: 'Admin Response', key: 'admin_response', width: 32 }
    ];
    headerStyle(errSheet.getRow(1));
    errSheet.addRows(data.errorReports);

    const filename = `VR-DataTrack-Report-${formatDateYMD(new Date())}.xlsx`;
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);

    await workbook.xlsx.write(res);
    return res.end();
  } catch (err) {
    return next(err);
  }
});

// GET /api/reports/export/pdf
router.get('/export/pdf', async (req, res, next) => {
  try {
    const filters = buildFilterRange(req.query);
    const data = await fetchReportData(filters);

    const filename = `VR-DataTrack-Report-${formatDateYMD(new Date())}.pdf`;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);

    const doc = new PDFDocument({ margin: 40, size: 'A4', bufferPages: true });
    doc.pipe(res);

    // Header banner
    doc.rect(40, 36, 515, 58).fill('#1D4ED8');
    doc.fillColor('#FFFFFF').fontSize(20).font('Helvetica-Bold').text('VR DataTrack — Operations Report', 54, 48);
    doc.fontSize(9.5).font('Helvetica').fillColor('#DBEAFE')
      .text(`${describeFilterRange(filters)}  |  Generated: ${new Date().toLocaleString()}`, 54, 74);

    let y = 112;

    // Summary metrics grid
    doc.fillColor('#0F172A').fontSize(12).font('Helvetica-Bold').text('Performance Summary', 40, y);
    y += 18;

    const kpis = [
      ['Data Collected', String(data.summary.total_data_collected)],
      ['Completed Qty', String(data.summary.total_completed_quantity)],
      ['Completion Rate', `${data.summary.completion_rate}%`],
      ['VR Hours', String(data.summary.total_working_hours)],
      ['Completed Tasks', String(data.summary.completed_tasks)],
      ['Pending Tasks', String(data.summary.pending_tasks)],
      ['Total Errors', String(data.summary.total_errors)],
      ['Open Errors', String(data.summary.open_errors)]
    ];

    const boxW = 123;
    const boxH = 42;
    const gap = 7;
    kpis.forEach(([label, val], idx) => {
      const col = idx % 4;
      const row = Math.floor(idx / 4);
      const bx = 40 + col * (boxW + gap);
      const by = y + row * (boxH + gap);
      doc.roundedRect(bx, by, boxW, boxH, 4).fillAndStroke('#F8FAFC', '#CBD5E1');
      doc.fillColor('#64748B').fontSize(8).font('Helvetica').text(label, bx + 10, by + 8, { width: boxW - 20 });
      doc.fillColor('#0F172A').fontSize(14).font('Helvetica-Bold').text(val, bx + 10, by + 21, { width: boxW - 20 });
    });

    y += 2 * (boxH + gap) + 18;

    // Helper for clean table rendering
    function drawTable(title, columns, rows, emptyMessage) {
      if (y > 700) {
        doc.addPage();
        y = 44;
      }
      doc.fillColor('#0F172A').fontSize(12).font('Helvetica-Bold').text(title, 40, y);
      y += 16;

      if (rows.length === 0) {
        doc.fillColor('#64748B').fontSize(9.5).font('Helvetica-Oblique').text(emptyMessage, 40, y);
        y += 24;
        return;
      }

      const drawHeader = () => {
        doc.rect(40, y, 515, 20).fill('#E2E8F0');
        let x = 40;
        doc.fillColor('#1E293B').fontSize(8).font('Helvetica-Bold');
        columns.forEach((col) => {
          doc.text(col.label, x + 5, y + 6, { width: col.width - 10, ellipsis: true });
          x += col.width;
        });
        y += 20;
      };

      drawHeader();

      rows.forEach((r, idx) => {
        if (y > 760) {
          doc.addPage();
          y = 44;
          drawHeader();
        }
        if (idx % 2 === 1) {
          doc.rect(40, y, 515, 18).fill('#F8FAFC');
        }
        let x = 40;
        doc.fillColor('#334155').fontSize(7.8).font('Helvetica');
        columns.forEach((col) => {
          const textVal = r[col.key] == null ? '-' : String(r[col.key]);
          doc.text(textVal, x + 5, y + 5, { width: col.width - 10, lineBreak: false, ellipsis: true });
          x += col.width;
        });
        doc.moveTo(40, y + 18).lineTo(555, y + 18).lineWidth(0.5).stroke('#E2E8F0');
        y += 18;
      });
      y += 18;
    }

    drawTable(
      'Employee-Wise Performance',
      [
        { label: 'Code', key: 'employee_code', width: 58 },
        { label: 'Employee', key: 'full_name', width: 127 },
        { label: 'Collected', key: 'total_data_collected', width: 65 },
        { label: 'Completed', key: 'total_completed_quantity', width: 65 },
        { label: 'Rate %', key: 'completion_rate', width: 48 },
        { label: 'Hours', key: 'total_working_hours', width: 50 },
        { label: 'Tasks OK', key: 'completed_tasks', width: 52 },
        { label: 'Errors', key: 'total_errors', width: 50 }
      ],
      data.employeePerformance,
      'No employee records found for the selected period.'
    );

    drawTable(
      'Daily Work Updates (Latest 50)',
      [
        { label: 'Date', key: 'work_date', width: 64 },
        { label: 'Employee', key: 'employee_name', width: 105 },
        { label: 'Task', key: 'task_name', width: 130 },
        { label: 'Collected', key: 'total_data_collected', width: 56 },
        { label: 'Done', key: 'completed_quantity', width: 50 },
        { label: 'Hrs', key: 'working_hours', width: 42 },
        { label: 'Status', key: 'task_status', width: 68 }
      ],
      data.workUpdates.slice(0, 50),
      'No daily work updates found for the selected period.'
    );

    drawTable(
      'Reported Errors (Latest 40)',
      [
        { label: 'Reported', key: 'reported_at', width: 92 },
        { label: 'Employee', key: 'employee_name', width: 96 },
        { label: 'Error Title', key: 'title', width: 138 },
        { label: 'Category', key: 'category', width: 112 },
        { label: 'Status', key: 'status', width: 77 }
      ],
      data.errorReports.slice(0, 40),
      'No error reports found for the selected period.'
    );

    // Page numbers
    const pageCount = doc.bufferedPageRange().count;
    for (let i = 0; i < pageCount; i++) {
      doc.switchToPage(i);
      doc.fillColor('#94A3B8').fontSize(8)
        .text(`VR DataTrack  •  Page ${i + 1} of ${pageCount}`, 40, 804, { align: 'center', width: 515 });
    }

    doc.end();
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
