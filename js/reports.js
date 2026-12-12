// ============================================================================
// Workers Management System - System Reports & Individual Worker Reports
// ============================================================================

import {
  db,
  collection,
  onSnapshot,
  formatINR,
  formatDateIN,
  toISODate,
  getCurrentMonthISO,
  getMonthDateRange,
  getMonthLabel,
  computeWorkerFinancials,
  round2,
  showToast,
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
  settings: null,
  standardWorkHours: 8,
  currentReport: { title: "", headers: [], rows: [], filename: "report" },
  currentWorkerReport: null
};

// Format INR cleanly for PDF/Excel/CSV without broken glyphs in Helvetica
function pdfNum(val) {
  return `Rs. ${(Number(val) || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
}

function updateReportFilterVisibility() {
  const type = document.getElementById("rep-type-select").value;
  const dateEl = document.getElementById("rep-date-input");
  const monthEl = document.getElementById("rep-month-input");
  const yearEl = document.getElementById("rep-year-select");

  dateEl.classList.toggle("d-none", type !== "daily-attendance");
  monthEl.classList.toggle(
    "d-none",
    !["monthly-attendance", "worker-wages", "overtime", "payments", "expenses", "monthly-financial"].includes(type)
  );
  yearEl.classList.toggle("d-none", type !== "yearly-financial");
}

function buildAllSystemReport() {
  const type = document.getElementById("rep-type-select").value;
  const dateVal = document.getElementById("rep-date-input").value || toISODate(new Date());
  const monthVal = document.getElementById("rep-month-input").value || getCurrentMonthISO();
  const yearVal = document.getElementById("rep-year-select").value || String(new Date().getFullYear());
  const monthBounds = getMonthDateRange(monthVal);

  let title = "";
  let summary = "";
  let headers = [];
  let rows = [];
  let filename = type;

  if (type === "daily-attendance") {
    title = `Daily Attendance Report (${formatDateIN(dateVal)})`;
    filename = `daily-attendance_${dateVal}`;
    const recs = state.attendance.filter((a) => a.date === dateVal);
    headers = ["Worker ID", "Worker Name", "Status", "Check-In", "Check-Out", "Total Hrs", "Overtime Hrs", "Notes"];
    rows = recs.map((r) => [
      r.workerId,
      r.workerName,
      r.status,
      r.checkIn || "-",
      r.checkOut || "-",
      r.totalHours ?? 0,
      r.overtimeHours ?? 0,
      r.notes || "-"
    ]);
    summary = `Date: ${formatDateIN(dateVal)} | Records: ${recs.length} | Present: ${recs.filter((r) => r.status === "Present").length}`;
  } else if (type === "monthly-attendance") {
    title = `Monthly Attendance Report (${getMonthLabel(monthVal)})`;
    filename = `monthly-attendance_${monthVal}`;
    const fin = computeWorkerFinancials({
      workers: state.workers,
      attendance: state.attendance,
      startDate: monthBounds.start,
      endDate: monthBounds.end,
      standardWorkHours: state.standardWorkHours
    });
    headers = ["Worker ID", "Name", "Present", "Half-Day", "Absent", "Leave", "Total Hrs", "Overtime Hrs"];
    rows = fin.workerSummaries.map((w) => [
      w.workerId,
      w.fullName,
      w.presentDays,
      w.halfDays,
      w.absentDays,
      w.leaveDays,
      w.totalHours,
      w.overtimeHours
    ]);
    summary = `Month: ${getMonthLabel(monthVal)} | Total Working Hours: ${fin.totals.totalWorkingHours} hrs | Total OT: ${fin.totals.totalOvertimeHours} hrs`;
  } else if (type === "worker-wages") {
    title = `Worker Wage Report (${getMonthLabel(monthVal)})`;
    filename = `worker-wages_${monthVal}`;
    const fin = computeWorkerFinancials({
      ...state,
      startDate: monthBounds.start,
      endDate: monthBounds.end
    });
    headers = ["Worker ID", "Name", "Type", "Basic Wages", "Overtime", "Allowances", "Deductions", "Adjustments", "Total Earned"];
    rows = fin.workerSummaries.map((w) => [
      w.workerId,
      w.fullName,
      w.paymentType,
      pdfNum(w.basicWages),
      pdfNum(w.overtimeWages),
      pdfNum(w.allowancesTotal),
      pdfNum(w.deductionsTotal),
      pdfNum(w.adjustmentsTotal),
      pdfNum(w.totalEarnedWages)
    ]);
    summary = `Month: ${getMonthLabel(monthVal)} | Total Earned Wages: ${formatINR(fin.totals.totalEarnedWages)}`;
  } else if (type === "overtime") {
    title = `Overtime Report (${getMonthLabel(monthVal)})`;
    filename = `overtime-report_${monthVal}`;
    const fin = computeWorkerFinancials({
      ...state,
      startDate: monthBounds.start,
      endDate: monthBounds.end
    });
    headers = ["Worker ID", "Name", "Job Role", "OT Rate/hr", "Overtime Hours", "Overtime Wages"];
    rows = fin.workerSummaries
      .filter((w) => w.overtimeHours > 0)
      .map((w) => [w.workerId, w.fullName, w.jobRole, pdfNum(w.overtimeRate), w.overtimeHours, pdfNum(w.overtimeWages)]);
    summary = `Month: ${getMonthLabel(monthVal)} | Total Overtime Hours: ${fin.totals.totalOvertimeHours} hrs | Total OT Cost: ${formatINR(fin.totals.totalOvertimeWages)}`;
  } else if (type === "payments") {
    title = `Payment Report (${getMonthLabel(monthVal)})`;
    filename = `payment-report_${monthVal}`;
    const list = state.payments
      .filter((p) => p.paymentDate >= monthBounds.start && p.paymentDate <= monthBounds.end)
      .sort((a, b) => String(b.paymentDate || "").localeCompare(String(a.paymentDate || "")));
    headers = ["Receipt #", "Date", "Worker ID", "Worker Name", "Type", "Method", "Amount", "Notes"];
    rows = list.map((p) => [
      p.receiptNo || p.id.slice(0, 8),
      formatDateIN(p.paymentDate),
      p.workerId,
      p.workerName,
      p.paymentType || "Partial",
      p.paymentMethod,
      pdfNum(p.amount),
      p.notes || "-"
    ]);
    const total = round2(list.reduce((s, p) => s + (Number(p.amount) || 0), 0));
    summary = `Month: ${getMonthLabel(monthVal)} | Transactions: ${list.length} | Total Paid: ${formatINR(total)}`;
  } else if (type === "pending-payments") {
    title = "Pending Payment Report (All-Time Cumulative)";
    filename = `pending-payments_${toISODate(new Date())}`;
    const fin = computeWorkerFinancials({ ...state });
    const list = fin.workerSummaries.filter((w) => w.pendingBalance > 0);
    headers = ["Worker ID", "Name", "Mobile", "Total Earned", "Total Paid", "Pending Balance", "Pending Advance"];
    rows = list.map((w) => [
      w.workerId,
      w.fullName,
      w.mobile,
      pdfNum(w.totalEarnedWages),
      pdfNum(w.paymentsAllocatedToWages),
      pdfNum(w.pendingBalance),
      pdfNum(w.pendingAdvances)
    ]);
    summary = `Workers with Pending Pay: ${list.length} | Total Pending Wages: ${formatINR(fin.totals.totalPendingBalance)}`;
  } else if (type === "expenses") {
    title = `Expense Report (${getMonthLabel(monthVal)})`;
    filename = `expense-report_${monthVal}`;
    const list = state.expenses
      .filter((e) => e.expenseDate >= monthBounds.start && e.expenseDate <= monthBounds.end)
      .sort((a, b) => String(b.expenseDate || "").localeCompare(String(a.expenseDate || "")));
    headers = ["Expense #", "Date", "Category", "Description", "Method", "Amount"];
    rows = list.map((e) => [
      e.expenseNo || e.id.slice(0, 8),
      formatDateIN(e.expenseDate),
      e.categoryName,
      e.description,
      e.paymentMethod,
      pdfNum(e.amount)
    ]);
    const total = round2(list.reduce((s, e) => s + (Number(e.amount) || 0), 0));
    summary = `Month: ${getMonthLabel(monthVal)} | Entries: ${list.length} | Total Expenses: ${formatINR(total)}`;
  } else if (type === "monthly-financial") {
    title = `Monthly Financial Report (${getMonthLabel(monthVal)})`;
    filename = `monthly-financial_${monthVal}`;
    const fin = computeWorkerFinancials({
      ...state,
      startDate: monthBounds.start,
      endDate: monthBounds.end
    });
    const opExp = round2(
      state.expenses
        .filter((e) => e.expenseDate >= monthBounds.start && e.expenseDate <= monthBounds.end && e.categoryName !== "Worker Advances")
        .reduce((s, e) => s + (Number(e.amount) || 0), 0)
    );
    const bizTotal = round2(fin.totals.totalWorkerCost + opExp);
    headers = ["Financial Line Item", "Amount"];
    rows = [
      ["Basic Worker Wages", pdfNum(fin.totals.totalBasicWages)],
      ["Overtime Wages", pdfNum(fin.totals.totalOvertimeWages)],
      ["Allowances", pdfNum(fin.totals.totalAllowances)],
      ["Deductions", pdfNum(fin.totals.totalDeductions)],
      ["Wage Adjustments", pdfNum(fin.totals.totalAdjustments)],
      ["Total Worker Cost (Basic + OT + Allowances)", pdfNum(fin.totals.totalWorkerCost)],
      ["Total Operational Expenses", pdfNum(opExp)],
      ["Total Business Expenses (Worker Cost + Operational)", pdfNum(bizTotal)],
      ["Payments Disbursed to Wages", pdfNum(fin.totals.totalPaymentsAllocated)],
      ["Pending Wages (Earned - Payments)", pdfNum(fin.totals.totalPendingBalance)],
      ["Advances Issued", pdfNum(fin.totals.totalAdvancesGiven)]
    ];
    summary = `Monthly Total Business Expenditure: ${formatINR(bizTotal)}`;
  } else if (type === "yearly-financial") {
    title = `Yearly Financial Report (${yearVal})`;
    filename = `yearly-financial_${yearVal}`;
    headers = ["Month", "Basic Wages", "Overtime", "Allowances", "Worker Cost", "Operational Exp.", "Total Business Exp.", "Payments"];
    let yrTotal = 0;
    for (let m = 1; m <= 12; m++) {
      const mISO = `${yearVal}-${String(m).padStart(2, "0")}`;
      const b = getMonthDateRange(mISO);
      const fin = computeWorkerFinancials({ ...state, startDate: b.start, endDate: b.end });
      const opExp = round2(
        state.expenses
          .filter((e) => e.expenseDate >= b.start && e.expenseDate <= b.end && e.categoryName !== "Worker Advances")
          .reduce((s, e) => s + (Number(e.amount) || 0), 0)
      );
      const biz = round2(fin.totals.totalWorkerCost + opExp);
      yrTotal = round2(yrTotal + biz);
      rows.push([
        getMonthLabel(mISO),
        pdfNum(fin.totals.totalBasicWages),
        pdfNum(fin.totals.totalOvertimeWages),
        pdfNum(fin.totals.totalAllowances),
        pdfNum(fin.totals.totalWorkerCost),
        pdfNum(opExp),
        pdfNum(biz),
        pdfNum(fin.totals.totalPaymentsAllocated)
      ]);
    }
    summary = `Year ${yearVal} Total Business Expenditure: ${formatINR(yrTotal)}`;
  }

  state.currentReport = { title, headers, rows, filename };
  document.getElementById("rep-summary-line").textContent = `${title} — ${summary}`;
  document.getElementById("rep-all-thead").innerHTML = `<tr>${headers.map((h) => `<th>${escapeHtml(h)}</th>`).join("")}</tr>`;
  document.getElementById("rep-all-tbody").innerHTML = rows.length
    ? rows.map((r) => `<tr>${r.map((cell) => `<td>${escapeHtml(cell)}</td>`).join("")}</tr>`).join("")
    : `<tr><td colspan="${headers.length}" class="text-center text-muted">No records found for this report.</td></tr>`;
}

function populateWorkerAndYearDropdowns() {
  const yearSel = document.getElementById("rep-year-select");
  if (yearSel && !yearSel.options.length) {
    const curY = new Date().getFullYear();
    for (let y = curY; y >= curY - 4; y--) {
      yearSel.innerHTML += `<option value="${y}">${y}</option>`;
    }
  }

  const workerSel = document.getElementById("ind-worker-select");
  if (workerSel) {
    const prev = workerSel.value || new URLSearchParams(window.location.search).get("workerId") || "";
    workerSel.innerHTML = state.workers
      .map((w) => `<option value="${w.id}">${escapeHtml(w.workerId)} - ${escapeHtml(w.fullName)}</option>`)
      .join("");
    if (prev && state.workers.some((w) => w.id === prev)) workerSel.value = prev;
  }
}

function buildIndividualWorkerReport() {
  const workerDocId = document.getElementById("ind-worker-select")?.value;
  const worker = state.workers.find((w) => w.id === workerDocId);
  const container = document.getElementById("ind-profile-container");
  const attBody = document.getElementById("ind-attendance-tbody");

  if (!worker) {
    container.innerHTML = `<div class="empty-state"><p>Select a worker to view their full report.</p></div>`;
    attBody.innerHTML = "";
    state.currentWorkerReport = null;
    return;
  }

  const startDate = document.getElementById("ind-from-date")?.value || "";
  const endDate = document.getElementById("ind-to-date")?.value || "";

  const fin = computeWorkerFinancials({
    workers: [worker],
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
  const s = fin.workerSummaries[0];

  const attHistory = state.attendance
    .filter((a) => {
      if (a.workerDocId !== workerDocId) return false;
      if (startDate && a.date < startDate) return false;
      if (endDate && a.date > endDate) return false;
      return true;
    })
    .sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));

  state.currentWorkerReport = { worker, summary: s, attHistory, startDate, endDate };

  container.innerHTML = `
    <div class="profile-header-card">
      <div class="profile-identity">
        <div class="profile-avatar-lg">${escapeHtml((worker.fullName || "W").charAt(0).toUpperCase())}</div>
        <div>
          <h3>${escapeHtml(worker.fullName)}</h3>
          <div style="color:#cbd5e1; font-size:0.85rem;">
            ${escapeHtml(worker.workerId)} &bull; ${escapeHtml(worker.jobRole)} &bull; ${escapeHtml(worker.mobile)}
          </div>
          <div style="color:#94a3b8; font-size:0.78rem;">
            Joined: ${formatDateIN(worker.joiningDate)} &bull; Type: ${escapeHtml(worker.paymentType)} (${formatINR(worker.dailyWage)}/day, ${formatINR(worker.hourlyWage)}/hr)
          </div>
        </div>
      </div>
      <span class="badge ${worker.status === "Active" ? "badge-success" : "badge-danger"}">${escapeHtml(worker.status || "Active")}</span>
    </div>

    <div class="summary-strip">
      <div class="summary-mini"><span>Present Days</span><strong>${s.presentDays}</strong></div>
      <div class="summary-mini"><span>Absent Days</span><strong class="text-danger">${s.absentDays}</strong></div>
      <div class="summary-mini"><span>Half-Days</span><strong class="text-warning">${s.halfDays}</strong></div>
      <div class="summary-mini"><span>Working Hours</span><strong>${s.totalHours} hrs</strong></div>
      <div class="summary-mini"><span>Overtime Hours</span><strong class="text-warning">${s.overtimeHours} hrs</strong></div>
    </div>

    <div class="summary-strip">
      <div class="summary-mini"><span>Total Earned Wages</span><strong class="text-blue">${formatINR(s.totalEarnedWages)}</strong></div>
      <div class="summary-mini"><span>Payments Received</span><strong class="text-success">${formatINR(s.paymentsAllocatedToWages)}</strong></div>
      <div class="summary-mini"><span>Advances Received</span><strong class="text-warning">${formatINR(s.advancesGiven)}</strong></div>
      <div class="summary-mini"><span>Pending Balance</span><strong class="text-danger">${formatINR(s.pendingBalance)}</strong></div>
    </div>
  `;

  attBody.innerHTML = attHistory.length
    ? attHistory
        .map(
          (r) => `
          <tr>
            <td>${formatDateIN(r.date)}</td>
            <td><span class="badge badge-neutral">${escapeHtml(r.status)}</span></td>
            <td>${escapeHtml(r.checkIn || "-")}</td>
            <td>${escapeHtml(r.checkOut || "-")}</td>
            <td class="text-right">${r.totalHours ?? 0}</td>
            <td class="text-right">${r.regularHours ?? 0}</td>
            <td class="text-right text-warning">${r.overtimeHours ?? 0}</td>
            <td>${escapeHtml(r.notes || "-")}</td>
          </tr>
        `
        )
        .join("")
    : `<tr><td colspan="8" class="text-center text-muted">No attendance history in selected date range.</td></tr>`;
}

// Export Helpers
function exportTableToPDF({ title, headers, rows, filename }) {
  const { jsPDF } = window.jspdf || {};
  if (!jsPDF) return showToast("jsPDF not loaded.", "error");
  const docPdf = new jsPDF({ orientation: headers.length > 6 ? "landscape" : "portrait", unit: "pt", format: "a4" });
  docPdf.setFont("helvetica", "bold");
  docPdf.setFontSize(14);
  docPdf.text(state.settings?.companyName || "Workers Management System", 40, 36);
  docPdf.setFontSize(11);
  docPdf.setFont("helvetica", "normal");
  docPdf.text(title, 40, 56);
  docPdf.setFontSize(9);
  docPdf.text(`Generated: ${formatDateIN(new Date())}`, 40, 72);

  docPdf.autoTable({
    startY: 86,
    head: [headers],
    body: rows.length ? rows : [["No data"]],
    styles: { fontSize: 8.5, cellPadding: 5 },
    headStyles: { fillColor: [15, 23, 42] }
  });

  docPdf.save(`${filename}.pdf`);
  showToast("PDF exported successfully.", "success");
}

function exportTableToExcel({ headers, rows, filename }) {
  if (typeof XLSX === "undefined") return showToast("SheetJS XLSX not loaded.", "error");
  const ws = XLSX.utils.aoa_to_sheet([headers, ...rows]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Report");
  XLSX.writeFile(wb, `${filename}.xlsx`);
  showToast("Excel file exported successfully.", "success");
}

function exportTableToCSV({ headers, rows, filename }) {
  const esc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const csv = [headers.map(esc).join(","), ...rows.map((r) => r.map(esc).join(","))].join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${filename}.csv`;
  a.click();
  URL.revokeObjectURL(url);
  showToast("CSV file exported successfully.", "success");
}

function exportIndividualWorkerPDF() {
  const data = state.currentWorkerReport;
  if (!data) return;
  const { worker, summary, attHistory } = data;
  const { jsPDF } = window.jspdf || {};
  if (!jsPDF) return showToast("jsPDF not loaded.", "error");

  const docPdf = new jsPDF({ unit: "pt", format: "a4" });
  docPdf.setFillColor(15, 23, 42);
  docPdf.rect(0, 0, 595, 70, "F");
  docPdf.setTextColor(255, 255, 255);
  docPdf.setFont("helvetica", "bold");
  docPdf.setFontSize(15);
  docPdf.text(state.settings?.companyName || "Workers Management System", 36, 30);
  docPdf.setFontSize(10);
  docPdf.setFont("helvetica", "normal");
  docPdf.text(`Individual Worker Report: ${worker.fullName} (${worker.workerId})`, 36, 50);

  docPdf.autoTable({
    startY: 88,
    head: [["Metric", "Value", "Metric", "Value"]],
    body: [
      ["Job Role", worker.jobRole, "Mobile", worker.mobile],
      ["Present / Half-Day", `${summary.presentDays} / ${summary.halfDays}`, "Absent / Leave", `${summary.absentDays} / ${summary.leaveDays}`],
      ["Working Hours", `${summary.totalHours} hrs`, "Overtime Hours", `${summary.overtimeHours} hrs`],
      ["Earned Wages", pdfNum(summary.totalEarnedWages), "Payments Received", pdfNum(summary.paymentsAllocatedToWages)],
      ["Advances Received", pdfNum(summary.advancesGiven), "Pending Balance", pdfNum(summary.pendingBalance)]
    ],
    headStyles: { fillColor: [37, 99, 235] },
    styles: { fontSize: 9 }
  });

  docPdf.autoTable({
    startY: docPdf.lastAutoTable.finalY + 18,
    head: [["Date", "Status", "Check-In", "Check-Out", "Total Hrs", "OT Hrs", "Notes"]],
    body: attHistory.map((r) => [
      formatDateIN(r.date),
      r.status,
      r.checkIn || "-",
      r.checkOut || "-",
      r.totalHours ?? 0,
      r.overtimeHours ?? 0,
      r.notes || "-"
    ]),
    headStyles: { fillColor: [15, 23, 42] },
    styles: { fontSize: 8.5 }
  });

  docPdf.save(`worker-report_${worker.workerId}.pdf`);
  showToast("Worker PDF report downloaded.", "success");
}

function exportIndividualWorkerExcel() {
  const data = state.currentWorkerReport;
  if (!data || typeof XLSX === "undefined") return;
  const { worker, summary, attHistory } = data;
  const wb = XLSX.utils.book_new();
  const summarySheet = XLSX.utils.aoa_to_sheet([
    ["Worker ID", worker.workerId],
    ["Full Name", worker.fullName],
    ["Job Role", worker.jobRole],
    ["Present Days", summary.presentDays],
    ["Absent Days", summary.absentDays],
    ["Half-Days", summary.halfDays],
    ["Working Hours", summary.totalHours],
    ["Overtime Hours", summary.overtimeHours],
    ["Total Earned Wages", summary.totalEarnedWages],
    ["Payments Received", summary.paymentsAllocatedToWages],
    ["Advances Received", summary.advancesGiven],
    ["Pending Balance", summary.pendingBalance]
  ]);
  const attSheet = XLSX.utils.aoa_to_sheet([
    ["Date", "Status", "Check-In", "Check-Out", "Total Hrs", "Regular Hrs", "Overtime Hrs", "Notes"],
    ...attHistory.map((r) => [formatDateIN(r.date), r.status, r.checkIn || "-", r.checkOut || "-", r.totalHours ?? 0, r.regularHours ?? 0, r.overtimeHours ?? 0, r.notes || "-"])
  ]);
  XLSX.utils.book_append_sheet(wb, summarySheet, "Summary");
  XLSX.utils.book_append_sheet(wb, attSheet, "Attendance History");
  XLSX.writeFile(wb, `worker-report_${worker.workerId}.xlsx`);
  showToast("Worker Excel report downloaded.", "success");
}

function switchTab(tab) {
  document.querySelectorAll("[data-rep-tab]").forEach((b) => {
    b.classList.toggle("active", b.getAttribute("data-rep-tab") === tab);
  });
  document.getElementById("rep-view-all").classList.toggle("d-none", tab !== "all");
  document.getElementById("rep-view-worker").classList.toggle("d-none", tab !== "worker");
}

async function init() {
  const params = new URLSearchParams(window.location.search);
  const initialTab = params.get("tab") === "worker" ? "worker" : "all";

  const ctx = await initProtectedPage({
    activeNav: initialTab === "worker" ? "worker-reports" : "reports",
    title: initialTab === "worker" ? "Worker Reports" : "All Reports",
    subtitle: "Attendance, Wage, Payment, Expense & Individual Worker Exports"
  });

  if (ctx.unconfigured) return;
  state.settings = ctx.settings;
  state.standardWorkHours = Number(ctx.settings?.standardWorkHours) || 8;

  document.getElementById("rep-date-input").value = toISODate(new Date());
  document.getElementById("rep-month-input").value = getCurrentMonthISO();
  switchTab(initialTab);

  document.querySelectorAll("[data-rep-tab]").forEach((btn) => {
    btn.addEventListener("click", () => switchTab(btn.getAttribute("data-rep-tab")));
  });

  document.getElementById("rep-type-select")?.addEventListener("change", () => {
    updateReportFilterVisibility();
    buildAllSystemReport();
  });
  ["rep-date-input", "rep-month-input", "rep-year-select"].forEach((id) => {
    document.getElementById(id)?.addEventListener("change", buildAllSystemReport);
  });

  document.getElementById("exp-pdf-btn")?.addEventListener("click", () => exportTableToPDF(state.currentReport));
  document.getElementById("exp-excel-btn")?.addEventListener("click", () => exportTableToExcel(state.currentReport));
  document.getElementById("exp-csv-btn")?.addEventListener("click", () => exportTableToCSV(state.currentReport));
  document.getElementById("exp-print-btn")?.addEventListener("click", () => window.print());

  document.getElementById("ind-worker-select")?.addEventListener("change", buildIndividualWorkerReport);
  document.getElementById("ind-from-date")?.addEventListener("change", buildIndividualWorkerReport);
  document.getElementById("ind-to-date")?.addEventListener("change", buildIndividualWorkerReport);
  document.getElementById("ind-clear-dates")?.addEventListener("click", () => {
    document.getElementById("ind-from-date").value = "";
    document.getElementById("ind-to-date").value = "";
    buildIndividualWorkerReport();
  });

  document.getElementById("ind-pdf-btn")?.addEventListener("click", exportIndividualWorkerPDF);
  document.getElementById("ind-excel-btn")?.addEventListener("click", exportIndividualWorkerExcel);
  document.getElementById("ind-print-btn")?.addEventListener("click", () => window.print());

  updateReportFilterVisibility();

  const bind = (name, key, cb) => {
    onSnapshot(collection(db, name), (snap) => {
      state[key] = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      if (cb) cb();
      buildAllSystemReport();
      buildIndividualWorkerReport();
    });
  };

  bind("workers", "workers", populateWorkerAndYearDropdowns);
  bind("attendance", "attendance");
  bind("allowances", "allowances");
  bind("deductions", "deductions");
  bind("wageRecords", "wageRecords");
  bind("payments", "payments");
  bind("advances", "advances");
  bind("expenses", "expenses");
}

init();
