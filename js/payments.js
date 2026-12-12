// ============================================================================
// Workers Management System - Worker Payments, Bulk Payouts & PDF Receipts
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
  generateCode,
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
  settings: null,
  standardWorkHours: 8,
  fin: null,
  isSubmitting: false
};

function recomputeAndRender() {
  state.fin = computeWorkerFinancials({
    workers: state.workers,
    attendance: state.attendance,
    allowances: state.allowances,
    deductions: state.deductions,
    wageRecords: state.wageRecords,
    payments: state.payments,
    advances: state.advances,
    standardWorkHours: state.standardWorkHours
  });

  document.getElementById("pay-kpi-earned").textContent = formatINR(state.fin.totals.totalEarnedWages);
  document.getElementById("pay-kpi-paid").textContent = formatINR(state.fin.totals.totalPaymentsAllocated);
  document.getElementById("pay-kpi-pending").textContent = formatINR(state.fin.totals.totalPendingBalance);
  document.getElementById("pay-kpi-advances").textContent = formatINR(state.fin.totals.totalAdvancesGiven);

  populateWorkerSelects();
  renderBalancesTable();
  renderHistoryTable();
}

function populateWorkerSelects() {
  const options = state.workers
    .map((w) => `<option value="${w.id}">${escapeHtml(w.workerId)} - ${escapeHtml(w.fullName)}</option>`)
    .join("");
  ["sp-worker", "qa-worker"].forEach((id) => {
    const el = document.getElementById(id);
    if (!el) return;
    const prev = el.value;
    el.innerHTML = options;
    if (prev && state.workers.some((w) => w.id === prev)) el.value = prev;
  });
}

function renderBalancesTable() {
  const tbody = document.getElementById("pay-balances-tbody");
  if (!tbody || !state.fin) return;
  const search = (document.getElementById("pay-search")?.value || "").trim().toLowerCase();

  const rows = state.fin.workerSummaries.filter((w) => {
    if (!search) return true;
    return `${w.workerId} ${w.fullName} ${w.jobRole}`.toLowerCase().includes(search);
  });

  if (!rows.length) {
    tbody.innerHTML = `<tr><td colspan="6" class="text-center text-muted">No workers found.</td></tr>`;
    return;
  }

  tbody.innerHTML = rows
    .map(
      (w) => `
      <tr>
        <td>
          <div class="fw-600">${escapeHtml(w.fullName)}</div>
          <div class="form-hint">${escapeHtml(w.workerId)} &bull; ${escapeHtml(w.jobRole)}</div>
        </td>
        <td class="text-right">${formatINR(w.totalEarnedWages)}</td>
        <td class="text-right text-success">${formatINR(w.paymentsAllocatedToWages)}</td>
        <td class="text-right fw-700 ${w.pendingBalance > 0 ? "text-danger" : "text-success"}">${formatINR(w.pendingBalance)}</td>
        <td class="text-right text-warning">${formatINR(w.pendingAdvances)}</td>
        <td class="text-right">
          <button type="button" class="btn btn-primary btn-sm" data-quick-pay="${w.workerDocId}">
            <i class="fa-solid fa-money-bill-wave"></i> Pay
          </button>
        </td>
      </tr>
    `
    )
    .join("");
}

function renderHistoryTable() {
  const tbody = document.getElementById("pay-history-tbody");
  if (!tbody) return;

  const search = (document.getElementById("pay-search")?.value || "").trim().toLowerCase();
  const method = document.getElementById("pay-method-filter")?.value || "ALL";
  const fromDate = document.getElementById("pay-from-date")?.value || "";
  const toDate = document.getElementById("pay-to-date")?.value || "";

  const list = [...state.payments]
    .filter((p) => {
      if (method !== "ALL" && p.paymentMethod !== method) return false;
      if (fromDate && p.paymentDate < fromDate) return false;
      if (toDate && p.paymentDate > toDate) return false;
      if (search) {
        const hay = `${p.receiptNo} ${p.workerId} ${p.workerName} ${p.transactionRef} ${p.notes}`.toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    })
    .sort((a, b) => String(b.paymentDate || "").localeCompare(String(a.paymentDate || "")));

  if (!list.length) {
    tbody.innerHTML = `<tr><td colspan="8" class="text-center text-muted">No payment transactions match your filters.</td></tr>`;
    return;
  }

  tbody.innerHTML = list
    .map(
      (p) => `
      <tr>
        <td><strong>${escapeHtml(p.receiptNo || p.id.slice(0, 8))}</strong></td>
        <td style="white-space:nowrap;">${formatDateIN(p.paymentDate)}</td>
        <td>
          <div class="fw-600">${escapeHtml(p.workerName)}</div>
          <div class="form-hint">${escapeHtml(p.workerId)}</div>
        </td>
        <td><span class="badge ${p.paymentType === "Full" ? "badge-success" : "badge-info"}">${escapeHtml(p.paymentType || "Partial")}</span></td>
        <td><span class="badge badge-neutral">${escapeHtml(p.paymentMethod)}</span></td>
        <td class="text-right fw-700 text-success">${formatINR(p.amount)}</td>
        <td>
          <div>${escapeHtml(p.notes || "-")}</div>
          ${p.transactionRef ? `<div class="form-hint">Ref: ${escapeHtml(p.transactionRef)}</div>` : ""}
        </td>
        <td class="text-right">
          <div class="table-actions">
            <button type="button" class="btn btn-outline btn-sm" title="Download PDF Receipt" data-pdf-receipt="${p.id}">
              <i class="fa-solid fa-file-pdf text-danger"></i> Receipt
            </button>
            <button type="button" class="btn btn-outline btn-icon btn-sm" title="Delete Payment" data-del-payment="${p.id}">
              <i class="fa-solid fa-trash text-danger"></i>
            </button>
          </div>
        </td>
      </tr>
    `
    )
    .join("");
}

function updateSinglePayBalanceBox() {
  const workerDocId = document.getElementById("sp-worker").value;
  const summary = state.fin?.byWorker.get(workerDocId);
  const box = document.getElementById("sp-balance-box");
  if (!summary || !box) return;

  box.innerHTML = `
    Earned: <strong>${formatINR(summary.totalEarnedWages)}</strong> &bull;
    Paid: <strong>${formatINR(summary.paymentsAllocatedToWages)}</strong> &bull;
    Pending Balance: <strong class="text-danger">${formatINR(summary.pendingBalance)}</strong> &bull;
    Pending Advance: <strong class="text-warning">${formatINR(summary.pendingAdvances)}</strong>
  `;

  if (document.getElementById("sp-type").value === "Full" && summary.pendingBalance > 0) {
    document.getElementById("sp-amount").value = summary.pendingBalance;
  }
}

function openSinglePayModal(workerDocId = "") {
  if (!state.workers.length) return showToast("Add workers first.", "warning");
  document.getElementById("single-pay-form").reset();
  if (workerDocId) document.getElementById("sp-worker").value = workerDocId;
  document.getElementById("sp-date").value = toISODate(new Date());
  document.getElementById("sp-type").value = "Full";
  updateSinglePayBalanceBox();
  openModal("single-pay-modal");
}

function isDuplicateRef(transactionRef) {
  if (!transactionRef) return false;
  const norm = transactionRef.trim().toLowerCase();
  return state.payments.some((p) => (p.transactionRef || "").trim().toLowerCase() === norm);
}

async function handleSinglePaySubmit(e) {
  e.preventDefault();
  if (state.isSubmitting) return;

  const workerDocId = document.getElementById("sp-worker").value;
  const paymentType = document.getElementById("sp-type").value;
  const amount = round2(document.getElementById("sp-amount").value);
  const paymentDate = document.getElementById("sp-date").value;
  const paymentMethod = document.getElementById("sp-method").value;
  const transactionRef = document.getElementById("sp-ref").value.trim();
  const notes = document.getElementById("sp-notes").value.trim();

  const worker = state.workers.find((w) => w.id === workerDocId);
  if (!worker || !paymentDate || amount <= 0) {
    showToast("Select a worker and enter a valid positive amount.", "warning");
    return;
  }
  if (isDuplicateRef(transactionRef)) {
    showToast(`Duplicate transaction reference "${transactionRef}" detected. Payment aborted.`, "error");
    return;
  }

  const receiptNo = generateCode("REC");
  state.isSubmitting = true;
  document.getElementById("sp-submit-btn").disabled = true;

  try {
    showLoader("Recording payment...");
    const created = await addDoc(collection(db, "payments"), {
      receiptNo,
      workerDocId,
      workerId: worker.workerId,
      workerName: worker.fullName,
      paymentDate,
      amount,
      paymentType,
      paymentMethod,
      allocatedToWages: true,
      transactionRef,
      notes,
      createdBy: auth.currentUser?.email || "admin",
      createdAt: serverTimestamp()
    });
    await logActivity({
      action: "WORKER_PAYMENT",
      module: "Payments",
      entityId: created.id,
      amount,
      description: `Paid ${formatINR(amount)} (${paymentMethod}, ${paymentType}) to ${worker.fullName} [${receiptNo}].`
    });
    hideLoader();
    closeModal("single-pay-modal");
    showToast(`Payment ${receiptNo} of ${formatINR(amount)} recorded.`, "success");
  } catch (err) {
    hideLoader();
    showToast(getErrorMessage(err), "error");
  } finally {
    state.isSubmitting = false;
    document.getElementById("sp-submit-btn").disabled = false;
  }
}

function openBulkPayModal() {
  if (!state.fin) return;
  const pendingWorkers = state.fin.workerSummaries.filter((w) => w.pendingBalance > 0);
  const tbody = document.getElementById("bp-tbody");
  document.getElementById("bp-date").value = toISODate(new Date());

  if (!pendingWorkers.length) {
    tbody.innerHTML = `<tr><td colspan="5" class="text-center text-muted">No workers currently have pending wage balances.</td></tr>`;
  } else {
    tbody.innerHTML = pendingWorkers
      .map(
        (w) => `
        <tr data-bp-worker="${w.workerDocId}" data-worker-id="${escapeHtml(w.workerId)}" data-worker-name="${escapeHtml(w.fullName)}" data-pending="${w.pendingBalance}">
          <td><input type="checkbox" class="bp-check" checked /></td>
          <td><strong>${escapeHtml(w.fullName)}</strong><div class="form-hint">${escapeHtml(w.workerId)}</div></td>
          <td class="text-right text-danger fw-600">${formatINR(w.pendingBalance)}</td>
          <td class="text-right">
            <input type="number" class="form-control bp-amount text-right" min="0" step="0.01" value="${w.pendingBalance}" style="width:130px; display:inline-block;" />
          </td>
          <td><input type="text" class="form-control bp-note" placeholder="Wage payout" /></td>
        </tr>
      `
      )
      .join("");
  }
  updateBulkPayTotal();
  openModal("bulk-pay-modal");
}

function updateBulkPayTotal() {
  let total = 0;
  document.querySelectorAll("#bp-tbody tr[data-bp-worker]").forEach((row) => {
    const checked = row.querySelector(".bp-check")?.checked;
    const amt = Number(row.querySelector(".bp-amount")?.value) || 0;
    if (checked && amt > 0) total += amt;
  });
  document.getElementById("bp-total-label").textContent = `Total Selected Payout: ${formatINR(total)}`;
}

async function processBulkPay() {
  const paymentDate = document.getElementById("bp-date").value;
  const paymentMethod = document.getElementById("bp-method").value;
  if (!paymentDate) return showToast("Select payment date.", "warning");

  const items = [];
  document.querySelectorAll("#bp-tbody tr[data-bp-worker]").forEach((row) => {
    if (!row.querySelector(".bp-check")?.checked) return;
    const amt = round2(row.querySelector(".bp-amount")?.value);
    if (amt <= 0) return;
    const pending = Number(row.getAttribute("data-pending")) || 0;
    items.push({
      workerDocId: row.getAttribute("data-bp-worker"),
      workerId: row.getAttribute("data-worker-id"),
      workerName: row.getAttribute("data-worker-name"),
      amount: amt,
      paymentType: amt >= pending ? "Full" : "Partial",
      notes: row.querySelector(".bp-note")?.value.trim() || "Bulk wage payout"
    });
  });

  if (!items.length) return showToast("Select at least one worker with a positive amount.", "warning");

  const ok = await showConfirm({
    title: "Confirm Bulk Payout",
    message: `Process ${items.length} worker payments totaling ${formatINR(items.reduce((s, i) => s + i.amount, 0))} via ${paymentMethod}?`,
    confirmText: "Process Payments"
  });
  if (!ok) return;

  try {
    showLoader("Processing bulk payments...");
    const batch = writeBatch(db);
    let grandTotal = 0;

    items.forEach((item, idx) => {
      const refDoc = doc(collection(db, "payments"));
      grandTotal += item.amount;
      batch.set(refDoc, {
        receiptNo: `${generateCode("REC")}-${idx + 1}`,
        workerDocId: item.workerDocId,
        workerId: item.workerId,
        workerName: item.workerName,
        paymentDate,
        amount: item.amount,
        paymentType: item.paymentType,
        paymentMethod,
        allocatedToWages: true,
        transactionRef: "",
        notes: item.notes,
        createdBy: auth.currentUser?.email || "admin",
        createdAt: serverTimestamp()
      });
    });

    await batch.commit();
    await logActivity({
      action: "BULK_PAYMENT",
      module: "Payments",
      entityId: paymentDate,
      amount: round2(grandTotal),
      description: `Processed bulk payment for ${items.length} workers totaling ${formatINR(grandTotal)}.`
    });
    hideLoader();
    closeModal("bulk-pay-modal");
    showToast(`Processed ${items.length} payments successfully.`, "success");
  } catch (err) {
    hideLoader();
    showToast(getErrorMessage(err), "error");
  }
}

async function handleQuickAdvanceSubmit(e) {
  e.preventDefault();
  const workerDocId = document.getElementById("qa-worker").value;
  const advanceDate = document.getElementById("qa-date").value;
  const paymentMethod = document.getElementById("qa-method").value;
  const amount = round2(document.getElementById("qa-amount").value);
  const notes = document.getElementById("qa-notes").value.trim();

  const worker = state.workers.find((w) => w.id === workerDocId);
  if (!worker || !advanceDate || amount <= 0) return showToast("Enter valid advance details.", "warning");

  const advanceNo = generateCode("ADV");
  try {
    showLoader("Issuing advance...");
    const created = await addDoc(collection(db, "advances"), {
      advanceNo,
      workerDocId,
      workerId: worker.workerId,
      workerName: worker.fullName,
      advanceDate,
      amount,
      recoveredAmount: 0,
      remainingBalance: amount,
      paymentMethod,
      status: "Pending",
      notes,
      createdBy: auth.currentUser?.email || "admin",
      createdAt: serverTimestamp()
    });
    await logActivity({
      action: "ISSUE_ADVANCE",
      module: "Advances",
      entityId: created.id,
      amount,
      description: `Issued advance ${advanceNo} of ${formatINR(amount)} to ${worker.fullName}.`
    });
    hideLoader();
    closeModal("quick-adv-modal");
    showToast(`Advance ${advanceNo} issued to ${worker.fullName}.`, "success");
  } catch (err) {
    hideLoader();
    showToast(getErrorMessage(err), "error");
  }
}

function generatePDFReceipt(paymentId) {
  const p = state.payments.find((item) => item.id === paymentId);
  if (!p) return;
  const { jsPDF } = window.jspdf || {};
  if (!jsPDF) {
    showToast("PDF generator library failed to load.", "error");
    return;
  }

  const companyName = state.settings?.companyName || "Workers Management System";
  const companyPhone = state.settings?.phone || "";
  const companyAddr = state.settings?.address || "";
  const summary = state.fin?.byWorker.get(p.workerDocId);

  const docPdf = new jsPDF({ unit: "pt", format: "a5", orientation: "landscape" });

  // Navy Header Banner
  docPdf.setFillColor(15, 23, 42);
  docPdf.rect(0, 0, 595, 78, "F");
  docPdf.setTextColor(255, 255, 255);
  docPdf.setFont("helvetica", "bold");
  docPdf.setFontSize(17);
  docPdf.text(companyName, 28, 34);
  docPdf.setFont("helvetica", "normal");
  docPdf.setFontSize(9.5);
  docPdf.text([companyAddr, companyPhone].filter(Boolean).join("  |  ") || "Official Worker Payment Receipt", 28, 54);

  docPdf.setFont("helvetica", "bold");
  docPdf.setFontSize(13);
  docPdf.text("PAYMENT RECEIPT", 567, 34, { align: "right" });
  docPdf.setFont("helvetica", "normal");
  docPdf.setFontSize(9.5);
  docPdf.text(`Receipt #: ${p.receiptNo || p.id}`, 567, 52, { align: "right" });

  // Receipt Body
  docPdf.setTextColor(15, 23, 42);
  let y = 110;

  const drawRow = (label, value) => {
    docPdf.setFont("helvetica", "bold");
    docPdf.setFontSize(10);
    docPdf.text(label, 32, y);
    docPdf.setFont("helvetica", "normal");
    docPdf.text(String(value), 195, y);
    y += 22;
  };

  drawRow("Worker Name:", `${p.workerName} (${p.workerId})`);
  drawRow("Payment Date:", formatDateIN(p.paymentDate));
  drawRow("Payment Type:", `${p.paymentType || "Partial"} Wage Payment`);
  drawRow("Payment Method:", p.paymentMethod || "Cash");
  if (p.transactionRef) drawRow("Transaction Ref:", p.transactionRef);
  drawRow("Notes:", p.notes || "Wage disbursement");

  // Highlighted Amount Box
  docPdf.setFillColor(239, 246, 255);
  docPdf.setDrawColor(37, 99, 235);
  docPdf.roundedRect(360, 102, 205, 86, 6, 6, "FD");
  docPdf.setTextColor(30, 64, 175);
  docPdf.setFont("helvetica", "bold");
  docPdf.setFontSize(10);
  docPdf.text("AMOUNT PAID", 462, 126, { align: "center" });
  docPdf.setFontSize(20);
  docPdf.text(`Rs. ${Number(p.amount).toLocaleString("en-IN")}`, 462, 155, { align: "center" });
  docPdf.setFont("helvetica", "normal");
  docPdf.setFontSize(8.5);
  docPdf.text(
    `Remaining Wage Balance: Rs. ${Number(summary?.pendingBalance ?? 0).toLocaleString("en-IN")}`,
    462,
    176,
    { align: "center" }
  );

  // Signature Footer
  docPdf.setTextColor(100, 116, 139);
  docPdf.setFontSize(9);
  docPdf.line(32, 345, 195, 345);
  docPdf.text("Worker Signature", 32, 360);
  docPdf.line(390, 345, 560, 345);
  docPdf.text("Authorized Signatory", 390, 360);
  docPdf.text(`Generated on ${formatDateIN(new Date())} by ${p.createdBy || "Admin"}`, 297, 395, { align: "center" });

  docPdf.save(`${p.receiptNo || "payment-receipt"}_${p.workerId}.pdf`);
  showToast("PDF Payment Receipt downloaded.", "success");
}

async function handleDeletePayment(paymentId) {
  const p = state.payments.find((item) => item.id === paymentId);
  if (!p) return;
  const ok = await showConfirm({
    title: "Delete Payment",
    message: `Delete payment ${p.receiptNo} (${formatINR(p.amount)}) for ${p.workerName}? Pending balance will automatically increase.`,
    confirmText: "Delete Payment",
    danger: true
  });
  if (!ok) return;

  try {
    showLoader("Deleting payment...");
    await deleteDoc(doc(db, "payments", paymentId));
    await logActivity({
      action: "DELETE_PAYMENT",
      module: "Payments",
      entityId: paymentId,
      amount: -Number(p.amount),
      description: `Deleted payment ${p.receiptNo} (${formatINR(p.amount)}) for ${p.workerName}.`
    });
    hideLoader();
    showToast("Payment deleted.", "success");
  } catch (err) {
    hideLoader();
    showToast(getErrorMessage(err), "error");
  }
}

async function init() {
  const ctx = await initProtectedPage({
    activeNav: "payments",
    title: "Worker Payments",
    subtitle: "Wage Payouts, Bulk Settlements & PDF Payment Receipts"
  });

  if (ctx.unconfigured) return;
  state.settings = ctx.settings;
  state.standardWorkHours = Number(ctx.settings?.standardWorkHours) || 8;

  document.querySelectorAll("[data-pay-tab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("[data-pay-tab]").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      const tab = btn.getAttribute("data-pay-tab");
      document.getElementById("pay-tab-balances").classList.toggle("d-none", tab !== "balances");
      document.getElementById("pay-tab-history").classList.toggle("d-none", tab !== "history");
    });
  });

  document.getElementById("pay-search")?.addEventListener("input", () => {
    renderBalancesTable();
    renderHistoryTable();
  });
  ["pay-method-filter", "pay-from-date", "pay-to-date"].forEach((id) => {
    document.getElementById(id)?.addEventListener("change", renderHistoryTable);
  });

  document.getElementById("open-single-pay-btn")?.addEventListener("click", () => openSinglePayModal());
  document.getElementById("open-bulk-pay-btn")?.addEventListener("click", openBulkPayModal);
  document.getElementById("open-quick-advance-btn")?.addEventListener("click", () => {
    if (!state.workers.length) return showToast("Add workers first.", "warning");
    document.getElementById("quick-adv-form").reset();
    document.getElementById("qa-date").value = toISODate(new Date());
    openModal("quick-adv-modal");
  });

  document.getElementById("sp-worker")?.addEventListener("change", updateSinglePayBalanceBox);
  document.getElementById("sp-type")?.addEventListener("change", updateSinglePayBalanceBox);
  document.getElementById("single-pay-form")?.addEventListener("submit", handleSinglePaySubmit);
  document.getElementById("quick-adv-form")?.addEventListener("submit", handleQuickAdvanceSubmit);

  document.getElementById("bp-select-all")?.addEventListener("change", (e) => {
    document.querySelectorAll("#bp-tbody .bp-check").forEach((chk) => {
      chk.checked = e.target.checked;
    });
    updateBulkPayTotal();
  });
  document.getElementById("bp-tbody")?.addEventListener("input", updateBulkPayTotal);
  document.getElementById("bp-tbody")?.addEventListener("change", updateBulkPayTotal);
  document.getElementById("bp-submit-btn")?.addEventListener("click", processBulkPay);

  document.getElementById("pay-balances-tbody")?.addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-quick-pay]");
    if (btn) openSinglePayModal(btn.getAttribute("data-quick-pay"));
  });

  document.getElementById("pay-history-tbody")?.addEventListener("click", (e) => {
    const pdfBtn = e.target.closest("button[data-pdf-receipt]");
    if (pdfBtn) return generatePDFReceipt(pdfBtn.getAttribute("data-pdf-receipt"));
    const delBtn = e.target.closest("button[data-del-payment]");
    if (delBtn) return handleDeletePayment(delBtn.getAttribute("data-del-payment"));
  });

  document.querySelectorAll("[data-close-modal]").forEach((btn) => {
    btn.addEventListener("click", () => closeModal(btn.getAttribute("data-close-modal")));
  });

  const bind = (name, key) => {
    onSnapshot(collection(db, name), (snap) => {
      state[key] = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      recomputeAndRender();
    });
  };

  bind("workers", "workers");
  bind("attendance", "attendance");
  bind("allowances", "allowances");
  bind("deductions", "deductions");
  bind("wageRecords", "wageRecords");
  bind("payments", "payments");
  bind("advances", "advances");
}

init();
