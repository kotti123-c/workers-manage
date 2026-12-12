// ============================================================================
// Workers Management System - Automatic Wage Calculation & Adjustment History
// ============================================================================

import {
  auth,
  db,
  collection,
  doc,
  addDoc,
  deleteDoc,
  onSnapshot,
  writeBatch,
  serverTimestamp,
  formatINR,
  formatDateIN,
  toISODate,
  getCurrentMonthISO,
  getMonthDateRange,
  computeWorkerFinancials,
  round2,
  logActivity,
  showToast,
  showConfirm,
  showLoader,
  hideLoader,
  openModal,
  closeModal,
  getErrorMessage,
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
  standardWorkHours: 8
};

function getPeriodDates() {
  const scope = document.getElementById("wage-scope-filter")?.value || "month";
  const month = document.getElementById("wage-month-filter")?.value || getCurrentMonthISO();
  if (scope === "all") return { startDate: "", endDate: "", month };
  const range = getMonthDateRange(month);
  return { startDate: range.start, endDate: range.end, month };
}

function populateWorkerSelects() {
  const options = state.workers
    .map((w) => `<option value="${w.id}">${escapeHtml(w.workerId)} - ${escapeHtml(w.fullName)}</option>`)
    .join("");
  ["al-ded-worker", "adj-worker"].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.innerHTML = options;
  });
}

function renderWages() {
  const { startDate, endDate } = getPeriodDates();
  const search = (document.getElementById("wage-search")?.value || "").trim().toLowerCase();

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

  // KPI cards
  document.getElementById("wage-kpi-basic").textContent = formatINR(fin.totals.totalBasicWages);
  document.getElementById("wage-kpi-ot").textContent = formatINR(fin.totals.totalOvertimeWages);
  document.getElementById("wage-kpi-ot-hrs").textContent = `${fin.totals.totalOvertimeHours} OT hrs`;
  const netAlDed = round2(fin.totals.totalAllowances - fin.totals.totalDeductions);
  document.getElementById("wage-kpi-al-ded").textContent =
    `${formatINR(fin.totals.totalAllowances)} / -${formatINR(fin.totals.totalDeductions)}`;
  document.getElementById("wage-kpi-adj").textContent =
    `Adjustments: ${formatINR(fin.totals.totalAdjustments)} (Net Al/Ded: ${formatINR(netAlDed)})`;
  document.getElementById("wage-kpi-earned").textContent = formatINR(fin.totals.totalEarnedWages);
  document.getElementById("wage-kpi-pending").textContent = `Pending: ${formatINR(fin.totals.totalPendingBalance)}`;

  // Wage sheet table
  const tbody = document.getElementById("wage-sheet-tbody");
  const filtered = fin.workerSummaries.filter((w) => {
    if (!search) return true;
    return `${w.workerId} ${w.fullName} ${w.jobRole}`.toLowerCase().includes(search);
  });

  if (!filtered.length) {
    tbody.innerHTML = `<tr><td colspan="13" class="text-center text-muted">No worker wage records found for this filter.</td></tr>`;
  } else {
    tbody.innerHTML = filtered
      .map(
        (w) => `
        <tr>
          <td>
            <div class="fw-600">${escapeHtml(w.fullName)}</div>
            <div class="form-hint">${escapeHtml(w.workerId)} &bull; ${escapeHtml(w.jobRole)}</div>
          </td>
          <td>
            <span class="badge badge-primary">${escapeHtml(w.paymentType)}</span>
            <div class="form-hint">${w.paymentType === "Hourly" ? `${formatINR(w.hourlyWage)}/hr` : `${formatINR(w.dailyWage)}/day`} &bull; OT ${formatINR(w.overtimeRate)}/hr</div>
          </td>
          <td class="text-right">${w.presentDays}P / ${w.halfDays}H</td>
          <td class="text-right text-warning fw-600">${w.overtimeHours}</td>
          <td class="text-right">${formatINR(w.basicWages)}</td>
          <td class="text-right">${formatINR(w.overtimeWages)}</td>
          <td class="text-right text-success">${formatINR(w.allowancesTotal)}</td>
          <td class="text-right text-danger">${formatINR(w.deductionsTotal)}</td>
          <td class="text-right">${formatINR(w.adjustmentsTotal)}</td>
          <td class="text-right fw-700 text-blue">${formatINR(w.totalEarnedWages)}</td>
          <td class="text-right text-warning">${formatINR(w.advancesGiven)}</td>
          <td class="text-right text-success">${formatINR(w.paymentsAllocatedToWages)}</td>
          <td class="text-right fw-700 ${w.pendingBalance > 0 ? "text-danger" : "text-success"}">${formatINR(w.pendingBalance)}</td>
        </tr>
      `
      )
      .join("");
  }

  renderAllowancesAndDeductions(startDate, endDate);
  renderAdjustmentsHistory(startDate, endDate);
}

function renderAllowancesAndDeductions(startDate, endDate) {
  const filterByRange = (arr) =>
    arr
      .filter((item) => {
        const d = item.date || (item.month ? `${item.month}-01` : "");
        if (startDate && d < startDate) return false;
        if (endDate && d > endDate) return false;
        return true;
      })
      .sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));

  const alList = filterByRange(state.allowances);
  const dedList = filterByRange(state.deductions);

  const alBody = document.getElementById("allowances-tbody");
  alBody.innerHTML = alList.length
    ? alList
        .map(
          (a) => `
          <tr>
            <td>${formatDateIN(a.date)}</td>
            <td>${escapeHtml(a.workerName)}</td>
            <td>${escapeHtml(a.title)}</td>
            <td class="text-right text-success fw-600">+${formatINR(a.amount)}</td>
            <td class="text-right">
              <button type="button" class="btn btn-outline btn-icon btn-sm" data-del-col="allowances" data-id="${a.id}">
                <i class="fa-solid fa-trash text-danger"></i>
              </button>
            </td>
          </tr>
        `
        )
        .join("")
    : `<tr><td colspan="5" class="text-center text-muted">No allowances in selected period.</td></tr>`;

  const dedBody = document.getElementById("deductions-tbody");
  dedBody.innerHTML = dedList.length
    ? dedList
        .map(
          (d) => `
          <tr>
            <td>${formatDateIN(d.date)}</td>
            <td>${escapeHtml(d.workerName)}</td>
            <td>${escapeHtml(d.title)}</td>
            <td class="text-right text-danger fw-600">-${formatINR(d.amount)}</td>
            <td class="text-right">
              <button type="button" class="btn btn-outline btn-icon btn-sm" data-del-col="deductions" data-id="${d.id}">
                <i class="fa-solid fa-trash text-danger"></i>
              </button>
            </td>
          </tr>
        `
        )
        .join("")
    : `<tr><td colspan="5" class="text-center text-muted">No deductions in selected period.</td></tr>`;
}

function renderAdjustmentsHistory(startDate, endDate) {
  const tbody = document.getElementById("adjustments-tbody");
  const list = state.wageRecords
    .filter((r) => r.entryType === "adjustment")
    .filter((r) => {
      const d = r.date || (r.month ? `${r.month}-01` : "");
      if (startDate && d < startDate) return false;
      if (endDate && d > endDate) return false;
      return true;
    })
    .sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));

  if (!list.length) {
    tbody.innerHTML = `<tr><td colspan="7" class="text-center text-muted">No wage adjustments recorded for this period.</td></tr>`;
    return;
  }

  tbody.innerHTML = list
    .map(
      (adj) => `
      <tr>
        <td>${formatDateIN(adj.date)}</td>
        <td><strong>${escapeHtml(adj.workerName)}</strong><div class="form-hint">${escapeHtml(adj.workerId)}</div></td>
        <td><span class="badge ${adj.adjustmentType === "Debit" ? "badge-danger" : "badge-success"}">${escapeHtml(adj.adjustmentType)}</span></td>
        <td class="text-right fw-700 ${adj.adjustmentType === "Debit" ? "text-danger" : "text-success"}">
          ${adj.adjustmentType === "Debit" ? "-" : "+"}${formatINR(adj.amount)}
        </td>
        <td>${escapeHtml(adj.reason)}</td>
        <td>${escapeHtml(adj.adjustedBy || "Admin")}</td>
        <td class="text-right">
          <button type="button" class="btn btn-outline btn-icon btn-sm" data-del-col="wageRecords" data-id="${adj.id}">
            <i class="fa-solid fa-trash text-danger"></i>
          </button>
        </td>
      </tr>
    `
    )
    .join("");
}

function openAlDedModal(kind) {
  if (!state.workers.length) {
    showToast("Add workers first.", "warning");
    return;
  }
  document.getElementById("al-ded-form").reset();
  document.getElementById("al-ded-kind").value = kind;
  document.getElementById("al-ded-date").value = toISODate(new Date());
  document.getElementById("al-ded-title").innerHTML =
    kind === "allowance"
      ? `<i class="fa-solid fa-circle-plus text-success"></i> Add Worker Allowance`
      : `<i class="fa-solid fa-circle-minus text-danger"></i> Add Worker Deduction`;
  openModal("al-ded-modal");
}

async function handleSaveAlDed(e) {
  e.preventDefault();
  const kind = document.getElementById("al-ded-kind").value;
  const workerDocId = document.getElementById("al-ded-worker").value;
  const date = document.getElementById("al-ded-date").value;
  const title = document.getElementById("al-ded-label").value.trim();
  const amount = round2(document.getElementById("al-ded-amount").value);

  const worker = state.workers.find((w) => w.id === workerDocId);
  if (!worker || !date || !title || amount <= 0) {
    showToast("Enter valid details and positive amount.", "warning");
    return;
  }

  const colName = kind === "allowance" ? "allowances" : "deductions";
  try {
    showLoader(`Saving ${kind}...`);
    const created = await addDoc(collection(db, colName), {
      workerDocId,
      workerId: worker.workerId,
      workerName: worker.fullName,
      date,
      month: date.slice(0, 7),
      title,
      amount,
      createdBy: auth.currentUser?.email || "admin",
      createdAt: serverTimestamp()
    });
    await logActivity({
      action: kind === "allowance" ? "ADD_ALLOWANCE" : "ADD_DEDUCTION",
      module: "Wages",
      entityId: created.id,
      amount,
      description: `Added ${kind} (${title}) of ${formatINR(amount)} for ${worker.fullName}.`
    });
    hideLoader();
    closeModal("al-ded-modal");
    showToast(`${kind === "allowance" ? "Allowance" : "Deduction"} saved.`, "success");
  } catch (err) {
    hideLoader();
    showToast(getErrorMessage(err), "error");
  }
}

async function handleSaveAdjustment(e) {
  e.preventDefault();
  const workerDocId = document.getElementById("adj-worker").value;
  const date = document.getElementById("adj-date").value;
  const adjustmentType = document.getElementById("adj-type").value;
  const amount = round2(document.getElementById("adj-amount").value);
  const reason = document.getElementById("adj-reason").value.trim();

  const worker = state.workers.find((w) => w.id === workerDocId);
  if (!worker || !date || amount <= 0 || !reason) {
    showToast("All fields including reason are required.", "warning");
    return;
  }

  try {
    showLoader("Recording adjustment...");
    const adjustedBy = auth.currentUser?.email || "admin";
    const created = await addDoc(collection(db, "wageRecords"), {
      entryType: "adjustment",
      workerDocId,
      workerId: worker.workerId,
      workerName: worker.fullName,
      date,
      month: date.slice(0, 7),
      adjustmentType,
      amount,
      reason,
      adjustedBy,
      createdAt: serverTimestamp()
    });
    await logActivity({
      action: "WAGE_ADJUSTMENT",
      module: "Wages",
      entityId: created.id,
      amount: adjustmentType === "Debit" ? -amount : amount,
      description: `${adjustmentType} wage adjustment of ${formatINR(amount)} for ${worker.fullName}: ${reason}`
    });
    hideLoader();
    closeModal("adjustment-modal");
    showToast("Wage adjustment recorded with audit history.", "success");
  } catch (err) {
    hideLoader();
    showToast(getErrorMessage(err), "error");
  }
}

async function saveMonthlyWageSnapshot() {
  const month = document.getElementById("wage-month-filter")?.value || getCurrentMonthISO();
  const { start, end } = getMonthDateRange(month);

  const fin = computeWorkerFinancials({
    workers: state.workers,
    attendance: state.attendance,
    allowances: state.allowances,
    deductions: state.deductions,
    wageRecords: state.wageRecords,
    payments: state.payments,
    advances: state.advances,
    startDate: start,
    endDate: end,
    standardWorkHours: state.standardWorkHours
  });

  if (!fin.workerSummaries.length) {
    showToast("No workers to save wage records for.", "warning");
    return;
  }

  const ok = await showConfirm({
    title: "Save Monthly Wage Records",
    message: `Save calculated wage records for ${month} (${fin.workerSummaries.length} workers) to Firestore wageRecords collection?`,
    confirmText: "Save Records"
  });
  if (!ok) return;

  try {
    showLoader("Saving monthly wage records...");
    const batch = writeBatch(db);
    fin.workerSummaries.forEach((w) => {
      const id = `summary_${w.workerDocId}_${month}`;
      batch.set(doc(db, "wageRecords", id), {
        entryType: "summary",
        month,
        workerDocId: w.workerDocId,
        workerId: w.workerId,
        workerName: w.fullName,
        presentDays: w.presentDays,
        halfDays: w.halfDays,
        overtimeHours: w.overtimeHours,
        basicWages: w.basicWages,
        overtimeWages: w.overtimeWages,
        allowancesTotal: w.allowancesTotal,
        deductionsTotal: w.deductionsTotal,
        adjustmentsTotal: w.adjustmentsTotal,
        totalEarnedWages: w.totalEarnedWages,
        paymentsAllocatedToWages: w.paymentsAllocatedToWages,
        pendingBalance: w.pendingBalance,
        updatedAt: serverTimestamp()
      });
    });
    await batch.commit();
    await logActivity({
      action: "SAVE_WAGE_RECORDS",
      module: "Wages",
      entityId: month,
      amount: fin.totals.totalEarnedWages,
      description: `Saved monthly wage records for ${month} (${formatINR(fin.totals.totalEarnedWages)}).`
    });
    hideLoader();
    showToast(`Monthly wage records for ${month} saved to Firestore.`, "success");
  } catch (err) {
    hideLoader();
    showToast(getErrorMessage(err), "error");
  }
}

async function handleDeleteSubEntry(colName, id) {
  const ok = await showConfirm({
    title: "Delete Entry",
    message: "Delete this entry? Worker wage calculations will update automatically.",
    confirmText: "Delete",
    danger: true
  });
  if (!ok) return;
  try {
    showLoader("Deleting...");
    await deleteDoc(doc(db, colName, id));
    await logActivity({
      action: "DELETE_WAGE_ENTRY",
      module: "Wages",
      entityId: id,
      description: `Deleted entry from ${colName}.`
    });
    hideLoader();
    showToast("Entry deleted.", "success");
  } catch (err) {
    hideLoader();
    showToast(getErrorMessage(err), "error");
  }
}

async function init() {
  const ctx = await initProtectedPage({
    activeNav: "wages",
    title: "Wage Management",
    subtitle: "Automatic Daily, Hourly, Overtime, Allowance & Deduction Payroll"
  });

  if (ctx.unconfigured) return;
  state.standardWorkHours = Number(ctx.settings?.standardWorkHours) || 8;

  document.getElementById("wage-month-filter").value = getCurrentMonthISO();

  document.querySelectorAll("[data-wage-tab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("[data-wage-tab]").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      const tab = btn.getAttribute("data-wage-tab");
      document.getElementById("wage-tab-sheet").classList.toggle("d-none", tab !== "sheet");
      document.getElementById("wage-tab-allowances").classList.toggle("d-none", tab !== "allowances");
      document.getElementById("wage-tab-adjustments").classList.toggle("d-none", tab !== "adjustments");
    });
  });

  document.getElementById("wage-month-filter")?.addEventListener("change", renderWages);
  document.getElementById("wage-scope-filter")?.addEventListener("change", renderWages);
  document.getElementById("wage-search")?.addEventListener("input", renderWages);

  document.getElementById("add-allowance-btn")?.addEventListener("click", () => openAlDedModal("allowance"));
  document.getElementById("add-deduction-btn")?.addEventListener("click", () => openAlDedModal("deduction"));
  document.getElementById("add-adjustment-btn")?.addEventListener("click", () => {
    if (!state.workers.length) return showToast("Add workers first.", "warning");
    document.getElementById("adjustment-form").reset();
    document.getElementById("adj-date").value = toISODate(new Date());
    openModal("adjustment-modal");
  });

  document.getElementById("al-ded-form")?.addEventListener("submit", handleSaveAlDed);
  document.getElementById("adjustment-form")?.addEventListener("submit", handleSaveAdjustment);
  document.getElementById("save-wage-records-btn")?.addEventListener("click", saveMonthlyWageSnapshot);

  document.querySelector(".page-content")?.addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-del-col]");
    if (!btn) return;
    handleDeleteSubEntry(btn.getAttribute("data-del-col"), btn.getAttribute("data-id"));
  });

  document.querySelectorAll("[data-close-modal]").forEach((btn) => {
    btn.addEventListener("click", () => closeModal(btn.getAttribute("data-close-modal")));
  });

  const bind = (name, key, cb) => {
    onSnapshot(collection(db, name), (snap) => {
      state[key] = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      if (cb) cb();
      renderWages();
    });
  };

  bind("workers", "workers", populateWorkerSelects);
  bind("attendance", "attendance");
  bind("allowances", "allowances");
  bind("deductions", "deductions");
  bind("wageRecords", "wageRecords");
  bind("payments", "payments");
  bind("advances", "advances");
}

init();
