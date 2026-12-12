// ============================================================================
// Workers Management System - Real-time Dashboard & Analytics Charts
// ============================================================================

import {
  db,
  collection,
  query,
  orderBy,
  limit,
  onSnapshot,
  formatINR,
  formatDateIN,
  formatDateTimeIN,
  toISODate,
  getCurrentMonthISO,
  getLastNMonths,
  getMonthLabel,
  computeWorkerFinancials,
  round2,
  escapeHtml
} from "./firebase-config.js";
import { initProtectedPage } from "./auth.js";

const state = {
  workers: [],
  attendance: [],
  allowances: [],
  deductions: [],
  wageRecords: [],
  payments: [],
  advances: [],
  expenses: [],
  activityLogs: [],
  settings: null
};

const charts = {};

function getChartThemeColors() {
  const isDark = document.documentElement.getAttribute("data-theme") === "dark";
  return {
    textColor: isDark ? "#cbd5e1" : "#475569",
    gridColor: isDark ? "rgba(148, 163, 184, 0.12)" : "rgba(15, 23, 42, 0.07)"
  };
}

function getPeriodBounds(period) {
  const now = new Date();
  if (period === "month") {
    const m = getCurrentMonthISO();
    const [y, mm] = m.split("-").map(Number);
    const lastDay = new Date(y, mm, 0).getDate();
    return {
      startDate: `${m}-01`,
      endDate: `${m}-${String(lastDay).padStart(2, "0")}`
    };
  }
  if (period === "year") {
    const y = now.getFullYear();
    return { startDate: `${y}-01-01`, endDate: `${y}-12-31` };
  }
  return { startDate: "", endDate: "" };
}

function renderDashboard() {
  const period = document.getElementById("dash-period-filter")?.value || "all";
  const { startDate, endDate } = getPeriodBounds(period);
  const standardWorkHours = Number(state.settings?.standardWorkHours) || 8;
  const todayISO = toISODate(new Date());

  const todayBadge = document.getElementById("today-date-badge");
  if (todayBadge) {
    todayBadge.innerHTML = `<i class="fa-regular fa-calendar"></i> Today: ${formatDateIN(todayISO)}`;
  }

  // Today's attendance counts
  const todayRecords = state.attendance.filter((a) => a.date === todayISO);
  const presentToday = todayRecords.filter((a) => a.status === "Present").length;
  const halfDayToday = todayRecords.filter((a) => a.status === "Half-Day").length;
  const absentToday = todayRecords.filter((a) => a.status === "Absent").length;
  const leaveToday = todayRecords.filter((a) => a.status === "Leave").length;

  const activeWorkers = state.workers.filter((w) => w.status !== "Inactive").length;

  const fin = computeWorkerFinancials({
    workers: state.workers,
    attendance: state.attendance,
    allowances: state.allowances,
    deductions: state.deductions,
    wageRecords: state.wageRecords,
    payments: state.payments,
    advances: state.advances,
    startDate,
    endDate,
    standardWorkHours
  });

  // Operational expenses in period (excluding Worker Advances category if tracked separately, or show total operational expenses)
  const periodExpenses = state.expenses.filter((exp) => {
    if (startDate && exp.expenseDate < startDate) return false;
    if (endDate && exp.expenseDate > endDate) return false;
    return true;
  });
  const totalOperationalExpenses = round2(
    periodExpenses
      .filter((e) => e.categoryName !== "Worker Advances")
      .reduce((sum, e) => sum + (Number(e.amount) || 0), 0)
  );

  // Total Business Expenditure = Total Worker Cost + Operational Expenses
  const totalBusinessExpenditure = round2(fin.totals.totalWorkerCost + totalOperationalExpenses);

  // Update KPI Cards
  setText("kpi-total-workers", state.workers.length);
  setText("kpi-active-workers", `${activeWorkers} Active / ${state.workers.length - activeWorkers} Inactive`);
  setText("kpi-present-today", presentToday);
  setText("kpi-halfday-today", `${halfDayToday} Half-Day`);
  setText("kpi-absent-today", absentToday);
  setText("kpi-leave-today", `${leaveToday} On Leave`);
  setText("kpi-working-hours", `${fin.totals.totalWorkingHours} hrs`);
  setText("kpi-overtime-hours", `${fin.totals.totalOvertimeHours} hrs`);
  setText("kpi-overtime-cost", `OT Wages: ${formatINR(fin.totals.totalOvertimeWages)}`);
  setText("kpi-total-wages", formatINR(fin.totals.totalEarnedWages));
  setText("kpi-total-payments", formatINR(fin.totals.totalPaymentsAllocated));
  setText("kpi-pending-payments", formatINR(fin.totals.totalPendingBalance));
  setText("kpi-total-expenses", formatINR(totalOperationalExpenses));
  setText("kpi-total-advances", formatINR(fin.totals.totalAdvancesGiven));
  setText("kpi-pending-advances", `Pending recovery: ${formatINR(fin.totals.totalPendingAdvances)}`);
  setText("kpi-total-expenditure", formatINR(totalBusinessExpenditure));

  renderPendingBalancesTable(fin.workerSummaries);
  renderActivityLogsTable();
  renderAllCharts(fin, standardWorkHours);
}

function setText(id, val) {
  const el = document.getElementById(id);
  if (el) el.textContent = String(val);
}

function renderPendingBalancesTable(summaries) {
  const tbody = document.getElementById("dash-pending-tbody");
  if (!tbody) return;
  const pendingList = [...summaries]
    .filter((w) => w.pendingBalance > 0)
    .sort((a, b) => b.pendingBalance - a.pendingBalance)
    .slice(0, 6);

  if (!pendingList.length) {
    tbody.innerHTML = `<tr><td colspan="4" class="text-center text-muted">No pending worker wage balances.</td></tr>`;
    return;
  }

  tbody.innerHTML = pendingList
    .map(
      (w) => `
      <tr>
        <td>
          <strong>${escapeHtml(w.fullName)}</strong>
          <div class="form-hint">${escapeHtml(w.workerId)} &bull; ${escapeHtml(w.jobRole)}</div>
        </td>
        <td class="text-right">${formatINR(w.totalEarnedWages)}</td>
        <td class="text-right text-success">${formatINR(w.paymentsAllocatedToWages)}</td>
        <td class="text-right fw-700 text-danger">${formatINR(w.pendingBalance)}</td>
      </tr>
    `
    )
    .join("");
}

function renderActivityLogsTable() {
  const tbody = document.getElementById("dash-activity-tbody");
  if (!tbody) return;
  if (!state.activityLogs.length) {
    tbody.innerHTML = `<tr><td colspan="3" class="text-center text-muted">No activity logs recorded yet.</td></tr>`;
    return;
  }
  tbody.innerHTML = state.activityLogs
    .slice(0, 7)
    .map(
      (log) => `
      <tr>
        <td><span class="badge badge-primary">${escapeHtml(log.module || "System")}</span></td>
        <td>${escapeHtml(log.description || log.action)}</td>
        <td class="text-muted" style="white-space: nowrap;">${formatDateTimeIN(log.timestamp)}</td>
      </tr>
    `
    )
    .join("");
}

function upsertChart(key, canvasId, config) {
  const canvas = document.getElementById(canvasId);
  if (!canvas || typeof Chart === "undefined") return;
  if (charts[key]) {
    charts[key].destroy();
  }
  charts[key] = new Chart(canvas, config);
}

function renderAllCharts(allFin, standardWorkHours) {
  const { textColor, gridColor } = getChartThemeColors();
  const months = getLastNMonths(6);
  const labels = months.map(getMonthLabel);

  const baseScaleOptions = {
    x: { ticks: { color: textColor }, grid: { color: gridColor } },
    y: { ticks: { color: textColor }, grid: { color: gridColor }, beginAtZero: true }
  };

  // Monthly aggregates for last 6 months
  const monthlyStats = months.map((m) => {
    const startDate = `${m}-01`;
    const [y, mm] = m.split("-").map(Number);
    const lastDay = new Date(y, mm, 0).getDate();
    const endDate = `${m}-${String(lastDay).padStart(2, "0")}`;

    const att = state.attendance.filter((a) => a.date >= startDate && a.date <= endDate);
    const fin = computeWorkerFinancials({
      workers: state.workers,
      attendance: state.attendance,
      allowances: state.allowances,
      deductions: state.deductions,
      wageRecords: state.wageRecords,
      payments: state.payments,
      advances: state.advances,
      startDate,
      endDate,
      standardWorkHours
    });
    const exps = state.expenses.filter(
      (e) => e.expenseDate >= startDate && e.expenseDate <= endDate && e.categoryName !== "Worker Advances"
    );
    const totalExp = round2(exps.reduce((s, e) => s + (Number(e.amount) || 0), 0));
    const totalBusinessExp = round2(fin.totals.totalWorkerCost + totalExp);

    return {
      present: att.filter((a) => a.status === "Present").length,
      absent: att.filter((a) => a.status === "Absent").length,
      halfDay: att.filter((a) => a.status === "Half-Day").length,
      basicWages: fin.totals.totalBasicWages,
      overtimeWages: fin.totals.totalOvertimeWages,
      payments: fin.totals.totalPaymentsAllocated,
      expenses: totalExp,
      overtimeHours: fin.totals.totalOvertimeHours,
      totalBusinessExp
    };
  });

  // 1. Monthly Attendance Chart
  upsertChart("attendance", "chart-monthly-attendance", {
    type: "bar",
    data: {
      labels,
      datasets: [
        { label: "Present", data: monthlyStats.map((s) => s.present), backgroundColor: "#10b981", borderRadius: 4 },
        { label: "Half-Day", data: monthlyStats.map((s) => s.halfDay), backgroundColor: "#f59e0b", borderRadius: 4 },
        { label: "Absent", data: monthlyStats.map((s) => s.absent), backgroundColor: "#ef4444", borderRadius: 4 }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { labels: { color: textColor } } },
      scales: baseScaleOptions
    }
  });

  // 2. Monthly Wages Chart
  upsertChart("wages", "chart-monthly-wages", {
    type: "bar",
    data: {
      labels,
      datasets: [
        { label: "Basic Wages (₹)", data: monthlyStats.map((s) => s.basicWages), backgroundColor: "#2563eb", borderRadius: 4 },
        { label: "Overtime Wages (₹)", data: monthlyStats.map((s) => s.overtimeWages), backgroundColor: "#f59e0b", borderRadius: 4 }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { labels: { color: textColor } } },
      scales: {
        x: { ...baseScaleOptions.x, stacked: true },
        y: { ...baseScaleOptions.y, stacked: true }
      }
    }
  });

  // 3. Monthly Payments Chart
  upsertChart("payments", "chart-monthly-payments", {
    type: "line",
    data: {
      labels,
      datasets: [
        {
          label: "Payments Made (₹)",
          data: monthlyStats.map((s) => s.payments),
          borderColor: "#10b981",
          backgroundColor: "rgba(16, 185, 129, 0.16)",
          fill: true,
          tension: 0.35,
          borderWidth: 2.5
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { labels: { color: textColor } } },
      scales: baseScaleOptions
    }
  });

  // 4. Monthly Expenses Chart
  upsertChart("expenses", "chart-monthly-expenses", {
    type: "bar",
    data: {
      labels,
      datasets: [
        {
          label: "Operational Expenses (₹)",
          data: monthlyStats.map((s) => s.expenses),
          backgroundColor: "#ef4444",
          borderRadius: 6
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { labels: { color: textColor } } },
      scales: baseScaleOptions
    }
  });

  // 5. Worker-wise Wage Analysis (Top 8 workers by earned wages)
  const topWorkers = [...allFin.workerSummaries]
    .sort((a, b) => b.totalEarnedWages - a.totalEarnedWages)
    .slice(0, 8);

  upsertChart("workerWages", "chart-worker-wages", {
    type: "bar",
    data: {
      labels: topWorkers.map((w) => w.fullName),
      datasets: [
        { label: "Earned Wages (₹)", data: topWorkers.map((w) => w.totalEarnedWages), backgroundColor: "#3b82f6", borderRadius: 4 },
        { label: "Paid (₹)", data: topWorkers.map((w) => w.paymentsAllocatedToWages), backgroundColor: "#10b981", borderRadius: 4 }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { labels: { color: textColor } } },
      scales: baseScaleOptions
    }
  });

  // 6. Income / Budget vs Expenditure
  const monthlyBudget = Number(state.settings?.monthlyBudget) || 0;
  upsertChart("incomeExp", "chart-income-vs-exp", {
    type: "line",
    data: {
      labels,
      datasets: [
        {
          label: monthlyBudget > 0 ? "Monthly Income / Budget (₹)" : "Payments Disbursed (₹)",
          data: monthlyStats.map((s) => (monthlyBudget > 0 ? monthlyBudget : s.payments)),
          borderColor: "#3b82f6",
          backgroundColor: "rgba(59, 130, 246, 0.12)",
          fill: false,
          tension: 0.3,
          borderWidth: 2.5
        },
        {
          label: "Total Expenditure (Worker Cost + Expenses) (₹)",
          data: monthlyStats.map((s) => s.totalBusinessExp),
          borderColor: "#f59e0b",
          backgroundColor: "rgba(245, 158, 11, 0.14)",
          fill: true,
          tension: 0.3,
          borderWidth: 2.5
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { labels: { color: textColor } } },
      scales: baseScaleOptions
    }
  });

  // 7. Overtime Analysis (Dual Axis: OT Hours & OT Wages)
  upsertChart("overtime", "chart-overtime-analysis", {
    type: "bar",
    data: {
      labels,
      datasets: [
        {
          label: "Overtime Hours",
          data: monthlyStats.map((s) => s.overtimeHours),
          backgroundColor: "rgba(245, 158, 11, 0.78)",
          borderRadius: 5,
          yAxisID: "y"
        },
        {
          label: "Overtime Wages (₹)",
          data: monthlyStats.map((s) => s.overtimeWages),
          type: "line",
          borderColor: "#2563eb",
          backgroundColor: "#2563eb",
          tension: 0.35,
          borderWidth: 2.5,
          yAxisID: "y1"
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { labels: { color: textColor } } },
      scales: {
        x: baseScaleOptions.x,
        y: { ...baseScaleOptions.y, position: "left", title: { display: true, text: "Hours", color: textColor } },
        y1: {
          ticks: { color: textColor },
          grid: { drawOnChartArea: false },
          beginAtZero: true,
          position: "right",
          title: { display: true, text: "Overtime Cost (₹)", color: textColor }
        }
      }
    }
  });
}

async function init() {
  const ctx = await initProtectedPage({
    activeNav: "dashboard",
    title: "Dashboard",
    subtitle: "Real-time Workforce, Payroll & Financial Overview"
  });

  if (ctx.unconfigured) return;
  state.settings = ctx.settings;

  document.getElementById("dash-period-filter")?.addEventListener("change", renderDashboard);
  window.addEventListener("wms-theme-changed", renderDashboard);

  // Real-time listeners on all Firestore collections
  const bindCollection = (name, key, q = null) => {
    const refQuery = q || collection(db, name);
    onSnapshot(
      refQuery,
      (snap) => {
        state[key] = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        renderDashboard();
      },
      (err) => console.warn(`Listener error on ${name}:`, err)
    );
  };

  bindCollection("workers", "workers");
  bindCollection("attendance", "attendance");
  bindCollection("allowances", "allowances");
  bindCollection("deductions", "deductions");
  bindCollection("wageRecords", "wageRecords");
  bindCollection("payments", "payments");
  bindCollection("advances", "advances");
  bindCollection("expenses", "expenses");
  bindCollection(
    "activityLogs",
    "activityLogs",
    query(collection(db, "activityLogs"), orderBy("timestamp", "desc"), limit(15))
  );
}

init();
