// ============================================================================
// Workers Management System - Financial Analysis & Cost Breakdowns
// ============================================================================

import {
  db,
  collection,
  onSnapshot,
  formatINR,
  toISODate,
  getCurrentMonthISO,
  getMonthDateRange,
  getMonthLabel,
  getLastNMonths,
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
  standardWorkHours: 8,
  breakdownMode: "weekly"
};

let catChart = null;
let workerChart = null;

function getSelectedRange() {
  const preset = document.getElementById("ana-period-preset")?.value || "all";
  const now = new Date();
  const todayISO = toISODate(now);

  if (preset === "today") return { startDate: todayISO, endDate: todayISO };
  if (preset === "week") {
    const start = new Date(now);
    start.setDate(start.getDate() - 6);
    return { startDate: toISODate(start), endDate: todayISO };
  }
  if (preset === "month") {
    const { start, end } = getMonthDateRange(getCurrentMonthISO());
    return { startDate: start, endDate: end };
  }
  if (preset === "year") {
    const y = now.getFullYear();
    return { startDate: `${y}-01-01`, endDate: `${y}-12-31` };
  }
  if (preset === "custom") {
    return {
      startDate: document.getElementById("ana-from-date")?.value || "",
      endDate: document.getElementById("ana-to-date")?.value || ""
    };
  }
  return { startDate: "", endDate: "" };
}

function sumOperationalExpenses(startDate = "", endDate = "") {
  return round2(
    state.expenses
      .filter((e) => {
        if (e.categoryName === "Worker Advances") return false;
        if (startDate && e.expenseDate < startDate) return false;
        if (endDate && e.expenseDate > endDate) return false;
        return true;
      })
      .reduce((s, e) => s + (Number(e.amount) || 0), 0)
  );
}

function renderAnalysis() {
  const { startDate, endDate } = getSelectedRange();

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
    standardWorkHours: state.standardWorkHours
  });

  const operationalExpenses = sumOperationalExpenses(startDate, endDate);
  const totalBusinessExpenses = round2(fin.totals.totalWorkerCost + operationalExpenses);

  document.getElementById("ana-total-wages").textContent = formatINR(fin.totals.totalEarnedWages);
  document.getElementById("ana-basic-wages").textContent = `Basic: ${formatINR(fin.totals.totalBasicWages)}`;
  document.getElementById("ana-ot-wages").textContent = formatINR(fin.totals.totalOvertimeWages);
  document.getElementById("ana-allowances").textContent = `Allowances: ${formatINR(fin.totals.totalAllowances)}`;
  document.getElementById("ana-worker-cost").textContent = formatINR(fin.totals.totalWorkerCost);
  document.getElementById("ana-total-payments").textContent = formatINR(fin.totals.totalPaymentsAllocated);
  document.getElementById("ana-pending-payments").textContent = `Pending: ${formatINR(fin.totals.totalPendingBalance)}`;
  document.getElementById("ana-total-advances").textContent = formatINR(fin.totals.totalAdvancesGiven);
  document.getElementById("ana-pending-advances").textContent = `Unrecovered: ${formatINR(fin.totals.totalPendingAdvances)}`;
  document.getElementById("ana-total-expenses").textContent = formatINR(operationalExpenses);
  document.getElementById("ana-business-total").textContent = formatINR(totalBusinessExpenses);

  // Expense Horizon Snapshot (Daily / Weekly / Monthly / Yearly)
  const now = new Date();
  const todayISO = toISODate(now);
  const weekStart = new Date(now);
  weekStart.setDate(weekStart.getDate() - 6);
  const monthBounds = getMonthDateRange(getCurrentMonthISO());
  const yearNum = now.getFullYear();

  document.getElementById("exp-snap-daily").textContent = formatINR(sumOperationalExpenses(todayISO, todayISO));
  document.getElementById("exp-snap-weekly").textContent = formatINR(sumOperationalExpenses(toISODate(weekStart), todayISO));
  document.getElementById("exp-snap-monthly").textContent = formatINR(sumOperationalExpenses(monthBounds.start, monthBounds.end));
  document.getElementById("exp-snap-yearly").textContent = formatINR(sumOperationalExpenses(`${yearNum}-01-01`, `${yearNum}-12-31`));

  renderCategoryBreakdown(startDate, endDate);
  renderWorkerBreakdown(fin.workerSummaries);
  renderPeriodicBreakdown();
}

function renderCategoryBreakdown(startDate, endDate) {
  const map = new Map();
  let totalAll = 0;

  state.expenses.forEach((e) => {
    if (startDate && e.expenseDate < startDate) return;
    if (endDate && e.expenseDate > endDate) return;
    const cat = e.categoryName || "Other Expenses";
    const amt = Number(e.amount) || 0;
    totalAll += amt;
    const curr = map.get(cat) || { category: cat, count: 0, amount: 0 };
    curr.count += 1;
    curr.amount = round2(curr.amount + amt);
    map.set(cat, curr);
  });

  const rows = [...map.values()].sort((a, b) => b.amount - a.amount);
  const tbody = document.getElementById("ana-cat-tbody");
  if (!rows.length) {
    tbody.innerHTML = `<tr><td colspan="4" class="text-center text-muted">No expenses recorded in this period.</td></tr>`;
  } else {
    tbody.innerHTML = rows
      .map((r) => {
        const pct = totalAll > 0 ? round2((r.amount / totalAll) * 100) : 0;
        return `
          <tr>
            <td><span class="badge badge-primary">${escapeHtml(r.category)}</span></td>
            <td class="text-right">${r.count}</td>
            <td class="text-right fw-700">${formatINR(r.amount)}</td>
            <td class="text-right">${pct}%</td>
          </tr>
        `;
      })
      .join("");
  }

  const isDark = document.documentElement.getAttribute("data-theme") === "dark";
  const textColor = isDark ? "#cbd5e1" : "#475569";
  const palette = ["#2563eb", "#10b981", "#f59e0b", "#ef4444", "#8b5cf6", "#06b6d4", "#ec4899", "#64748b", "#84cc16", "#6366f1"];

  const canvas = document.getElementById("ana-cat-chart");
  if (canvas && typeof Chart !== "undefined") {
    if (catChart) catChart.destroy();
    catChart = new Chart(canvas, {
      type: "doughnut",
      data: {
        labels: rows.length ? rows.map((r) => r.category) : ["No Data"],
        datasets: [
          {
            data: rows.length ? rows.map((r) => r.amount) : [1],
            backgroundColor: rows.length ? rows.map((_, idx) => palette[idx % palette.length]) : ["#cbd5e1"],
            borderWidth: 0
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { position: "right", labels: { color: textColor } } }
      }
    });
  }
}

function renderWorkerBreakdown(summaries) {
  const sorted = [...summaries].sort((a, b) => b.totalWorkerCost - a.totalWorkerCost);
  const tbody = document.getElementById("ana-worker-tbody");

  if (!sorted.length) {
    tbody.innerHTML = `<tr><td colspan="6" class="text-center text-muted">No worker financial data found.</td></tr>`;
  } else {
    tbody.innerHTML = sorted
      .map(
        (w) => `
        <tr>
          <td><strong>${escapeHtml(w.fullName)}</strong><div class="form-hint">${escapeHtml(w.workerId)}</div></td>
          <td class="text-right">${formatINR(round2(w.basicWages + w.overtimeWages))}</td>
          <td class="text-right">${formatINR(w.allowancesTotal)}</td>
          <td class="text-right fw-700 text-blue">${formatINR(w.totalWorkerCost)}</td>
          <td class="text-right text-success">${formatINR(w.paymentsAllocatedToWages)}</td>
          <td class="text-right text-danger">${formatINR(w.pendingBalance)}</td>
        </tr>
      `
      )
      .join("");
  }

  const isDark = document.documentElement.getAttribute("data-theme") === "dark";
  const textColor = isDark ? "#cbd5e1" : "#475569";
  const gridColor = isDark ? "rgba(148, 163, 184, 0.12)" : "rgba(15, 23, 42, 0.07)";
  const top = sorted.slice(0, 8);

  const canvas = document.getElementById("ana-worker-chart");
  if (canvas && typeof Chart !== "undefined") {
    if (workerChart) workerChart.destroy();
    workerChart = new Chart(canvas, {
      type: "bar",
      data: {
        labels: top.map((w) => w.fullName),
        datasets: [
          { label: "Total Worker Cost (₹)", data: top.map((w) => w.totalWorkerCost), backgroundColor: "#2563eb", borderRadius: 5 },
          { label: "Pending Balance (₹)", data: top.map((w) => Math.max(0, w.pendingBalance)), backgroundColor: "#ef4444", borderRadius: 5 }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { labels: { color: textColor } } },
        scales: {
          x: { ticks: { color: textColor }, grid: { color: gridColor } },
          y: { ticks: { color: textColor }, grid: { color: gridColor }, beginAtZero: true }
        }
      }
    });
  }
}

function renderPeriodicBreakdown() {
  const tbody = document.getElementById("ana-periodic-tbody");
  if (!tbody) return;
  const periods = [];
  const now = new Date();

  if (state.breakdownMode === "weekly") {
    // Last 4 rolling 7-day weeks
    for (let i = 0; i < 4; i++) {
      const end = new Date(now);
      end.setDate(end.getDate() - i * 7);
      const start = new Date(end);
      start.setDate(start.getDate() - 6);
      const sISO = toISODate(start);
      const eISO = toISODate(end);
      periods.push({ label: `Week ${4 - i} (${sISO.slice(5)} to ${eISO.slice(5)})`, startDate: sISO, endDate: eISO });
    }
    periods.reverse();
  } else if (state.breakdownMode === "monthly") {
    getLastNMonths(12).forEach((m) => {
      const range = getMonthDateRange(m);
      periods.push({ label: getMonthLabel(m), startDate: range.start, endDate: range.end });
    });
  } else {
    const currentYear = now.getFullYear();
    for (let y = currentYear - 2; y <= currentYear; y++) {
      periods.push({ label: `Year ${y}`, startDate: `${y}-01-01`, endDate: `${y}-12-31` });
    }
  }

  tbody.innerHTML = periods
    .map((p) => {
      const fin = computeWorkerFinancials({
        workers: state.workers,
        attendance: state.attendance,
        allowances: state.allowances,
        deductions: state.deductions,
        wageRecords: state.wageRecords,
        payments: state.payments,
        advances: state.advances,
        startDate: p.startDate,
        endDate: p.endDate,
        standardWorkHours: state.standardWorkHours
      });
      const opExp = sumOperationalExpenses(p.startDate, p.endDate);
      const bizTotal = round2(fin.totals.totalWorkerCost + opExp);

      return `
        <tr>
          <td class="fw-600">${escapeHtml(p.label)}</td>
          <td class="text-right">${formatINR(fin.totals.totalBasicWages)}</td>
          <td class="text-right text-warning">${formatINR(fin.totals.totalOvertimeWages)}</td>
          <td class="text-right">${formatINR(fin.totals.totalAllowances)}</td>
          <td class="text-right fw-600">${formatINR(fin.totals.totalWorkerCost)}</td>
          <td class="text-right text-danger">${formatINR(opExp)}</td>
          <td class="text-right fw-700 text-blue">${formatINR(bizTotal)}</td>
          <td class="text-right text-success">${formatINR(fin.totals.totalPaymentsAllocated)}</td>
        </tr>
      `;
    })
    .join("");
}

async function init() {
  const ctx = await initProtectedPage({
    activeNav: "analysis",
    title: "Financial Analysis",
    subtitle: "Worker Cost, Category Expenses & Periodic Business Expenditure"
  });

  if (ctx.unconfigured) return;
  state.standardWorkHours = Number(ctx.settings?.standardWorkHours) || 8;

  const presetEl = document.getElementById("ana-period-preset");
  const fromEl = document.getElementById("ana-from-date");
  const toEl = document.getElementById("ana-to-date");

  presetEl?.addEventListener("change", () => {
    const isCustom = presetEl.value === "custom";
    fromEl.classList.toggle("d-none", !isCustom);
    toEl.classList.toggle("d-none", !isCustom);
    renderAnalysis();
  });
  fromEl?.addEventListener("change", renderAnalysis);
  toEl?.addEventListener("change", renderAnalysis);

  document.querySelectorAll("[data-breakdown]").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("[data-breakdown]").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      state.breakdownMode = btn.getAttribute("data-breakdown");
      renderPeriodicBreakdown();
    });
  });

  window.addEventListener("wms-theme-changed", renderAnalysis);

  const bind = (name, key) => {
    onSnapshot(collection(db, name), (snap) => {
      state[key] = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      renderAnalysis();
    });
  };

  bind("workers", "workers");
  bind("attendance", "attendance");
  bind("allowances", "allowances");
  bind("deductions", "deductions");
  bind("wageRecords", "wageRecords");
  bind("payments", "payments");
  bind("advances", "advances");
  bind("expenses", "expenses");
}

init();
