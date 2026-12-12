// ============================================================================
// Workers Management System - Worker Advances & Recovery Management
// ============================================================================

import {
  auth,
  db,
  collection,
  doc,
  addDoc,
  deleteDoc,
  onSnapshot,
  runTransaction,
  serverTimestamp,
  formatINR,
  formatDateIN,
  toISODate,
  generateCode,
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

let workers = [];
let advances = [];

function populateWorkers() {
  const modalSel = document.getElementById("adv-worker");
  const filterSel = document.getElementById("adv-worker-filter");
  if (modalSel) {
    modalSel.innerHTML = workers
      .map((w) => `<option value="${w.id}">${escapeHtml(w.workerId)} - ${escapeHtml(w.fullName)}</option>`)
      .join("");
  }
  if (filterSel) {
    const prev = filterSel.value;
    filterSel.innerHTML = `<option value="ALL">All Workers</option>` +
      workers.map((w) => `<option value="${w.id}">${escapeHtml(w.workerId)} - ${escapeHtml(w.fullName)}</option>`).join("");
    if (prev) filterSel.value = prev;
  }
}

function renderAdvances() {
  const totalGiven = round2(advances.reduce((s, a) => s + (Number(a.amount) || 0), 0));
  const totalRecovered = round2(advances.reduce((s, a) => s + (Number(a.recoveredAmount) || 0), 0));
  const totalPending = round2(Math.max(0, totalGiven - totalRecovered));
  const openCount = advances.filter((a) => a.status !== "Recovered").length;

  document.getElementById("adv-kpi-total").textContent = formatINR(totalGiven);
  document.getElementById("adv-kpi-recovered").textContent = formatINR(totalRecovered);
  document.getElementById("adv-kpi-pending").textContent = formatINR(totalPending);
  document.getElementById("adv-kpi-count").textContent = openCount;

  const search = (document.getElementById("adv-search")?.value || "").trim().toLowerCase();
  const statusF = document.getElementById("adv-status-filter")?.value || "ALL";
  const workerF = document.getElementById("adv-worker-filter")?.value || "ALL";

  const filtered = advances
    .filter((a) => {
      if (statusF !== "ALL" && a.status !== statusF) return false;
      if (workerF !== "ALL" && a.workerDocId !== workerF) return false;
      if (search) {
        const hay = `${a.advanceNo} ${a.workerId} ${a.workerName} ${a.notes}`.toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    })
    .sort((a, b) => String(b.advanceDate || "").localeCompare(String(a.advanceDate || "")));

  const tbody = document.getElementById("advances-tbody");
  if (!filtered.length) {
    tbody.innerHTML = `<tr><td colspan="10" class="text-center text-muted">No advance records found.</td></tr>`;
    return;
  }

  const badgeMap = {
    Pending: "badge-warning",
    "Partially Recovered": "badge-info",
    Recovered: "badge-success"
  };

  tbody.innerHTML = filtered
    .map((a) => {
      const rem = round2(Math.max(0, (Number(a.amount) || 0) - (Number(a.recoveredAmount) || 0)));
      return `
        <tr>
          <td><strong>${escapeHtml(a.advanceNo || a.id.slice(0, 8))}</strong></td>
          <td style="white-space:nowrap;">${formatDateIN(a.advanceDate)}</td>
          <td><div class="fw-600">${escapeHtml(a.workerName)}</div><div class="form-hint">${escapeHtml(a.workerId)}</div></td>
          <td><span class="badge badge-neutral">${escapeHtml(a.paymentMethod || "Cash")}</span></td>
          <td class="text-right fw-600">${formatINR(a.amount)}</td>
          <td class="text-right text-success">${formatINR(a.recoveredAmount || 0)}</td>
          <td class="text-right fw-700 ${rem > 0 ? "text-warning" : "text-success"}">${formatINR(rem)}</td>
          <td><span class="badge ${badgeMap[a.status] || "badge-neutral"}">${escapeHtml(a.status || "Pending")}</span></td>
          <td>${escapeHtml(a.notes || "-")}</td>
          <td class="text-right">
            <div class="table-actions">
              ${
                rem > 0
                  ? `<button type="button" class="btn btn-outline btn-sm" data-adv-action="recover" data-id="${a.id}">
                      <i class="fa-solid fa-rotate-left text-success"></i> Recover
                    </button>`
                  : ""
              }
              <button type="button" class="btn btn-outline btn-icon btn-sm" data-adv-action="delete" data-id="${a.id}" title="Delete Advance">
                <i class="fa-solid fa-trash text-danger"></i>
              </button>
            </div>
          </td>
        </tr>
      `;
    })
    .join("");
}

async function handleSaveAdvance(e) {
  e.preventDefault();
  const workerDocId = document.getElementById("adv-worker").value;
  const advanceDate = document.getElementById("adv-date").value;
  const paymentMethod = document.getElementById("adv-method").value;
  const amount = round2(document.getElementById("adv-amount").value);
  const notes = document.getElementById("adv-notes").value.trim();

  const worker = workers.find((w) => w.id === workerDocId);
  if (!worker || !advanceDate || amount <= 0) {
    showToast("Please provide valid worker, date, and amount.", "warning");
    return;
  }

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
    closeModal("advance-modal");
    showToast(`Advance ${advanceNo} recorded.`, "success");
  } catch (err) {
    hideLoader();
    showToast(getErrorMessage(err), "error");
  }
}

function openRecoverModal(id) {
  const adv = advances.find((a) => a.id === id);
  if (!adv) return;
  const rem = round2(Math.max(0, (Number(adv.amount) || 0) - (Number(adv.recoveredAmount) || 0)));
  document.getElementById("rec-adv-id").value = adv.id;
  document.getElementById("rec-adv-info").innerHTML = `
    <strong>${escapeHtml(adv.workerName)}</strong> (${escapeHtml(adv.advanceNo)})<br />
    Remaining to recover: <strong class="text-warning">${formatINR(rem)}</strong>
  `;
  const input = document.getElementById("rec-amount");
  input.value = rem;
  input.max = rem;
  openModal("recover-modal");
}

async function handleRecoverSubmit(e) {
  e.preventDefault();
  const advId = document.getElementById("rec-adv-id").value;
  const recAmt = round2(document.getElementById("rec-amount").value);
  if (recAmt <= 0) return showToast("Recovery amount must be positive.", "warning");

  try {
    showLoader("Updating advance via Firestore transaction...");
    const advRef = doc(db, "advances", advId);
    let summaryDesc = "";

    await runTransaction(db, async (tx) => {
      const snap = await tx.get(advRef);
      if (!snap.exists()) throw new Error("Advance record not found.");
      const data = snap.data();
      const total = Number(data.amount) || 0;
      const alreadyRec = Number(data.recoveredAmount) || 0;
      const remaining = round2(total - alreadyRec);
      if (recAmt > remaining + 0.01) {
        throw new Error(`Cannot recover more than remaining balance (${formatINR(remaining)}).`);
      }
      const nextRec = round2(alreadyRec + recAmt);
      const nextRem = round2(Math.max(0, total - nextRec));
      const nextStatus = nextRem <= 0 ? "Recovered" : "Partially Recovered";

      tx.update(advRef, {
        recoveredAmount: nextRec,
        remainingBalance: nextRem,
        status: nextStatus,
        updatedAt: serverTimestamp()
      });
      summaryDesc = `Recovered ${formatINR(recAmt)} on ${data.advanceNo} (${data.workerName}).`;
    });

    await logActivity({
      action: "RECOVER_ADVANCE",
      module: "Advances",
      entityId: advId,
      amount: recAmt,
      description: summaryDesc
    });
    hideLoader();
    closeModal("recover-modal");
    showToast("Advance recovery recorded.", "success");
  } catch (err) {
    hideLoader();
    showToast(getErrorMessage(err), "error");
  }
}

async function handleDeleteAdvance(id) {
  const adv = advances.find((a) => a.id === id);
  if (!adv) return;
  const ok = await showConfirm({
    title: "Delete Advance Record",
    message: `Delete advance ${adv.advanceNo} (${formatINR(adv.amount)}) for ${adv.workerName}?`,
    confirmText: "Delete",
    danger: true
  });
  if (!ok) return;

  try {
    showLoader("Deleting...");
    await deleteDoc(doc(db, "advances", id));
    await logActivity({
      action: "DELETE_ADVANCE",
      module: "Advances",
      entityId: id,
      amount: -Number(adv.amount),
      description: `Deleted advance ${adv.advanceNo} for ${adv.workerName}.`
    });
    hideLoader();
    showToast("Advance record deleted.", "success");
  } catch (err) {
    hideLoader();
    showToast(getErrorMessage(err), "error");
  }
}

async function init() {
  const ctx = await initProtectedPage({
    activeNav: "advances",
    title: "Worker Advances",
    subtitle: "Advance Disbursements & Recovery Tracking"
  });

  if (ctx.unconfigured) return;

  document.getElementById("add-advance-btn")?.addEventListener("click", () => {
    if (!workers.length) return showToast("Add workers first.", "warning");
    document.getElementById("advance-form").reset();
    document.getElementById("adv-date").value = toISODate(new Date());
    openModal("advance-modal");
  });

  document.getElementById("advance-form")?.addEventListener("submit", handleSaveAdvance);
  document.getElementById("recover-form")?.addEventListener("submit", handleRecoverSubmit);

  document.getElementById("adv-search")?.addEventListener("input", renderAdvances);
  document.getElementById("adv-status-filter")?.addEventListener("change", renderAdvances);
  document.getElementById("adv-worker-filter")?.addEventListener("change", renderAdvances);

  document.getElementById("advances-tbody")?.addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-adv-action]");
    if (!btn) return;
    const action = btn.getAttribute("data-adv-action");
    const id = btn.getAttribute("data-id");
    if (action === "recover") openRecoverModal(id);
    else if (action === "delete") handleDeleteAdvance(id);
  });

  document.querySelectorAll("[data-close-modal]").forEach((btn) => {
    btn.addEventListener("click", () => closeModal(btn.getAttribute("data-close-modal")));
  });

  onSnapshot(collection(db, "workers"), (snap) => {
    workers = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    populateWorkers();
  });

  onSnapshot(collection(db, "advances"), (snap) => {
    advances = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    renderAdvances();
  });
}

init();
