// ============================================================================
// Workers Management System - Attendance Management (Individual, Bulk & History)
// ============================================================================

import {
  db,
  collection,
  doc,
  setDoc,
  deleteDoc,
  onSnapshot,
  writeBatch,
  serverTimestamp,
  toISODate,
  formatDateIN,
  calculateAttendanceHours,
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
let attendance = [];
let standardWorkHours = 8;

function getSelectedDate() {
  return document.getElementById("att-selected-date")?.value || toISODate(new Date());
}

function getAttendanceMapForDate(dateStr) {
  const map = new Map();
  attendance.forEach((rec) => {
    if (rec.date === dateStr) map.set(rec.workerDocId, rec);
  });
  return map;
}

function updateDailyKPIs() {
  const dateStr = getSelectedDate();
  document.getElementById("att-date-display").textContent = formatDateIN(dateStr);
  const recs = attendance.filter((a) => a.date === dateStr);

  const present = recs.filter((r) => r.status === "Present").length;
  const half = recs.filter((r) => r.status === "Half-Day").length;
  const absent = recs.filter((r) => r.status === "Absent").length;
  const leave = recs.filter((r) => r.status === "Leave").length;
  const totalHrs = round2(recs.reduce((s, r) => s + (Number(r.totalHours) || 0), 0));
  const otHrs = round2(recs.reduce((s, r) => s + (Number(r.overtimeHours) || 0), 0));

  document.getElementById("att-present-count").textContent = present;
  document.getElementById("att-halfday-count").textContent = `${half} Half-Day`;
  document.getElementById("att-absent-count").textContent = absent;
  document.getElementById("att-leave-count").textContent = `${leave} Leave`;
  document.getElementById("att-hours-total").textContent = `${totalHrs} hrs`;
  document.getElementById("att-ot-total").textContent = `OT: ${otHrs} hrs`;
}

function renderBulkSheet() {
  const tbody = document.getElementById("bulk-sheet-tbody");
  if (!tbody) return;

  const dateStr = getSelectedDate();
  const search = (document.getElementById("sheet-search")?.value || "").trim().toLowerCase();
  const existingMap = getAttendanceMapForDate(dateStr);

  const activeWorkers = workers.filter((w) => {
    if (w.status === "Inactive" && !existingMap.has(w.id)) return false;
    if (search) {
      const hay = `${w.workerId} ${w.fullName} ${w.jobRole}`.toLowerCase();
      if (!hay.includes(search)) return false;
    }
    return true;
  });

  if (!activeWorkers.length) {
    tbody.innerHTML = `<tr><td colspan="9" class="text-center text-muted">No active workers found. Add workers first in Manage Workers.</td></tr>`;
    return;
  }

  const defaultOutHour = String(Math.min(23, 9 + standardWorkHours)).padStart(2, "0");
  const defaultOut = `${defaultOutHour}:00`;

  tbody.innerHTML = activeWorkers
    .map((w) => {
      const rec = existingMap.get(w.id);
      const status = rec?.status || "Present";
      const checkIn = rec?.checkIn ?? (status === "Absent" || status === "Leave" ? "" : "09:00");
      const checkOut = rec?.checkOut ?? (status === "Absent" || status === "Leave" ? "" : status === "Half-Day" ? "13:00" : defaultOut);
      const calc = rec
        ? { totalHours: rec.totalHours, regularHours: rec.regularHours, overtimeHours: rec.overtimeHours }
        : calculateAttendanceHours(status, checkIn, checkOut, standardWorkHours);
      const notes = rec?.notes || "";

      return `
        <tr data-worker-doc-id="${w.id}" data-worker-id="${escapeHtml(w.workerId)}" data-worker-name="${escapeHtml(w.fullName)}">
          <td>
            <div class="fw-600">${escapeHtml(w.fullName)}</div>
            <div class="form-hint">${escapeHtml(w.workerId)} &bull; ${escapeHtml(w.jobRole)}</div>
          </td>
          <td>
            <select class="form-select sheet-status" style="min-width:120px;">
              <option value="Present" ${status === "Present" ? "selected" : ""}>Present</option>
              <option value="Half-Day" ${status === "Half-Day" ? "selected" : ""}>Half-Day</option>
              <option value="Absent" ${status === "Absent" ? "selected" : ""}>Absent</option>
              <option value="Leave" ${status === "Leave" ? "selected" : ""}>Leave</option>
            </select>
          </td>
          <td><input type="time" class="form-control sheet-checkin" value="${escapeHtml(checkIn)}" ${status === "Absent" || status === "Leave" ? "disabled" : ""} /></td>
          <td><input type="time" class="form-control sheet-checkout" value="${escapeHtml(checkOut)}" ${status === "Absent" || status === "Leave" ? "disabled" : ""} /></td>
          <td class="text-right fw-600 sheet-total-hrs">${calc.totalHours}</td>
          <td class="text-right sheet-reg-hrs">${calc.regularHours}</td>
          <td class="text-right">
            <input type="number" class="form-control sheet-ot-hrs text-right" min="0" step="0.25" value="${calc.overtimeHours}" style="width:76px; display:inline-block;" ${status === "Absent" || status === "Leave" ? "disabled" : ""} />
          </td>
          <td><input type="text" class="form-control sheet-notes" value="${escapeHtml(notes)}" placeholder="Optional note" style="min-width:130px;" /></td>
          <td>
            ${rec ? `<span class="badge badge-success"><i class="fa-solid fa-check"></i> Saved</span>` : `<span class="badge badge-neutral">Pending</span>`}
          </td>
        </tr>
      `;
    })
    .join("");
}

function handleSheetRowInput(e) {
  const row = e.target.closest("tr[data-worker-doc-id]");
  if (!row) return;
  const statusEl = row.querySelector(".sheet-status");
  const inEl = row.querySelector(".sheet-checkin");
  const outEl = row.querySelector(".sheet-checkout");
  const totalEl = row.querySelector(".sheet-total-hrs");
  const regEl = row.querySelector(".sheet-reg-hrs");
  const otEl = row.querySelector(".sheet-ot-hrs");

  const status = statusEl.value;
  const isOff = status === "Absent" || status === "Leave";

  inEl.disabled = isOff;
  outEl.disabled = isOff;
  otEl.disabled = isOff;

  if (e.target === statusEl && !isOff) {
    if (!inEl.value) inEl.value = "09:00";
    if (!outEl.value) {
      outEl.value = status === "Half-Day"
        ? "13:00"
        : `${String(Math.min(23, 9 + standardWorkHours)).padStart(2, "0")}:00`;
    }
  }

  if (isOff) {
    inEl.value = "";
    outEl.value = "";
    totalEl.textContent = "0";
    regEl.textContent = "0";
    otEl.value = "0";
    return;
  }

  if (e.target === otEl) {
    const manualOt = Math.max(0, round2(otEl.value));
    const reg = round2(Number(regEl.textContent) || 0);
    totalEl.textContent = round2(reg + manualOt);
    return;
  }

  const calc = calculateAttendanceHours(status, inEl.value, outEl.value, standardWorkHours);
  totalEl.textContent = calc.totalHours;
  regEl.textContent = calc.regularHours;
  otEl.value = calc.overtimeHours;
}

async function saveBulkAttendance() {
  const dateStr = getSelectedDate();
  if (!dateStr) {
    showToast("Select a date first.", "warning");
    return;
  }
  const rows = document.querySelectorAll("#bulk-sheet-tbody tr[data-worker-doc-id]");
  if (!rows.length) {
    showToast("No workers in sheet to save.", "warning");
    return;
  }

  try {
    showLoader("Saving bulk attendance...");
    const batch = writeBatch(db);
    let count = 0;

    rows.forEach((row) => {
      const workerDocId = row.getAttribute("data-worker-doc-id");
      const workerId = row.getAttribute("data-worker-id");
      const workerName = row.getAttribute("data-worker-name");
      const status = row.querySelector(".sheet-status").value;
      const checkIn = row.querySelector(".sheet-checkin").value;
      const checkOut = row.querySelector(".sheet-checkout").value;
      const regularHours = round2(row.querySelector(".sheet-reg-hrs").textContent);
      const overtimeHours = status === "Absent" || status === "Leave"
        ? 0
        : Math.max(0, round2(row.querySelector(".sheet-ot-hrs").value));
      const totalHours = status === "Absent" || status === "Leave"
        ? 0
        : round2(regularHours + overtimeHours);
      const notes = row.querySelector(".sheet-notes").value.trim();

      const docId = `${workerDocId}_${dateStr}`;
      batch.set(
        doc(db, "attendance", docId),
        {
          workerDocId,
          workerId,
          workerName,
          date: dateStr,
          status,
          checkIn: status === "Absent" || status === "Leave" ? "" : checkIn,
          checkOut: status === "Absent" || status === "Leave" ? "" : checkOut,
          totalHours,
          regularHours,
          overtimeHours,
          notes,
          updatedAt: serverTimestamp(),
          createdAt: serverTimestamp()
        },
        { merge: true }
      );
      count += 1;
    });

    await batch.commit();
    await logActivity({
      action: "BULK_ATTENDANCE",
      module: "Attendance",
      entityId: dateStr,
      description: `Saved bulk attendance for ${count} workers on ${formatDateIN(dateStr)}.`
    });
    hideLoader();
    showToast(`Saved attendance for ${count} workers on ${formatDateIN(dateStr)}.`, "success");
  } catch (err) {
    hideLoader();
    showToast(getErrorMessage(err), "error");
  }
}

function populateWorkerDropdowns() {
  const modalSel = document.getElementById("att-worker-select");
  const histSel = document.getElementById("hist-worker-filter");

  if (modalSel) {
    const prev = modalSel.value;
    modalSel.innerHTML = workers
      .map((w) => `<option value="${w.id}">${escapeHtml(w.workerId)} - ${escapeHtml(w.fullName)} (${escapeHtml(w.status || "Active")})</option>`)
      .join("");
    if (prev) modalSel.value = prev;
  }

  if (histSel) {
    const prev = histSel.value;
    histSel.innerHTML = `<option value="ALL">All Workers</option>` +
      workers.map((w) => `<option value="${w.id}">${escapeHtml(w.workerId)} - ${escapeHtml(w.fullName)}</option>`).join("");
    if (prev) histSel.value = prev;
  }
}

function renderHistoryTable() {
  const tbody = document.getElementById("history-tbody");
  if (!tbody) return;

  const wFilter = document.getElementById("hist-worker-filter")?.value || "ALL";
  const sFilter = document.getElementById("hist-status-filter")?.value || "ALL";
  const fromDate = document.getElementById("hist-from-date")?.value || "";
  const toDate = document.getElementById("hist-to-date")?.value || "";

  const filtered = attendance
    .filter((rec) => {
      if (wFilter !== "ALL" && rec.workerDocId !== wFilter) return false;
      if (sFilter !== "ALL" && rec.status !== sFilter) return false;
      if (fromDate && rec.date < fromDate) return false;
      if (toDate && rec.date > toDate) return false;
      return true;
    })
    .sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));

  if (!filtered.length) {
    tbody.innerHTML = `<tr><td colspan="11" class="text-center text-muted">No attendance records match your filters.</td></tr>`;
    return;
  }

  const badgeMap = {
    Present: "badge-success",
    "Half-Day": "badge-warning",
    Absent: "badge-danger",
    Leave: "badge-info"
  };

  tbody.innerHTML = filtered
    .map(
      (rec) => `
      <tr>
        <td style="white-space:nowrap;">${formatDateIN(rec.date)}</td>
        <td><strong>${escapeHtml(rec.workerId)}</strong></td>
        <td>${escapeHtml(rec.workerName)}</td>
        <td><span class="badge ${badgeMap[rec.status] || "badge-neutral"}">${escapeHtml(rec.status)}</span></td>
        <td>${escapeHtml(rec.checkIn || "-")}</td>
        <td>${escapeHtml(rec.checkOut || "-")}</td>
        <td class="text-right fw-600">${rec.totalHours ?? 0}</td>
        <td class="text-right">${rec.regularHours ?? 0}</td>
        <td class="text-right text-warning fw-600">${rec.overtimeHours ?? 0}</td>
        <td>${escapeHtml(rec.notes || "-")}</td>
        <td class="text-right">
          <div class="table-actions">
            <button type="button" class="btn btn-outline btn-icon btn-sm" title="Edit Attendance" data-att-action="edit" data-id="${rec.id}">
              <i class="fa-solid fa-pen-to-square"></i>
            </button>
            <button type="button" class="btn btn-outline btn-icon btn-sm" title="Delete Attendance" data-att-action="delete" data-id="${rec.id}">
              <i class="fa-solid fa-trash text-danger"></i>
            </button>
          </div>
        </td>
      </tr>
    `
    )
    .join("");
}

function updateModalHoursPreview(fromOtOverride = false) {
  const status = document.getElementById("att-status-select").value;
  const checkIn = document.getElementById("att-checkin").value;
  const checkOut = document.getElementById("att-checkout").value;
  const otInput = document.getElementById("att-ot-override");
  const isOff = status === "Absent" || status === "Leave";

  document.getElementById("att-checkin").disabled = isOff;
  document.getElementById("att-checkout").disabled = isOff;
  otInput.disabled = isOff;

  if (isOff) {
    otInput.value = 0;
    document.getElementById("att-calc-preview").textContent = "Total: 0 hrs | Regular: 0 hrs | OT: 0 hrs";
    return;
  }

  const calc = calculateAttendanceHours(status, checkIn, checkOut, standardWorkHours);
  const ot = fromOtOverride ? Math.max(0, round2(otInput.value)) : calc.overtimeHours;
  if (!fromOtOverride) otInput.value = ot;
  const total = round2(calc.regularHours + ot);
  document.getElementById("att-calc-preview").textContent =
    `Total: ${total} hrs | Regular: ${calc.regularHours} hrs | OT: ${ot} hrs`;
}

function checkDuplicateInModal() {
  const editMode = document.getElementById("att-edit-mode").value;
  const workerDocId = document.getElementById("att-worker-select").value;
  const dateStr = document.getElementById("att-date-input").value;
  const warningEl = document.getElementById("att-duplicate-warning");
  const submitBtn = document.getElementById("att-save-submit-btn");

  if (editMode === "edit") {
    warningEl.classList.add("d-none");
    submitBtn.disabled = false;
    return;
  }

  const docId = `${workerDocId}_${dateStr}`;
  const exists = attendance.some((a) => a.id === docId);
  warningEl.classList.toggle("d-none", !exists);
  submitBtn.disabled = exists;
}

function openCreateAttendanceModal() {
  if (!workers.length) {
    showToast("Add workers first before marking attendance.", "warning");
    return;
  }
  document.getElementById("attendance-form").reset();
  document.getElementById("att-edit-mode").value = "create";
  document.getElementById("att-worker-select").disabled = false;
  document.getElementById("att-date-input").disabled = false;
  document.getElementById("att-date-input").value = getSelectedDate();
  document.getElementById("att-status-select").value = "Present";
  document.getElementById("att-checkin").value = "09:00";
  document.getElementById("att-checkout").value = `${String(Math.min(23, 9 + standardWorkHours)).padStart(2, "0")}:00`;
  document.getElementById("att-modal-title").innerHTML =
    `<i class="fa-solid fa-calendar-plus text-blue"></i> Mark Individual Attendance`;
  updateModalHoursPreview(false);
  checkDuplicateInModal();
  openModal("attendance-modal");
}

function openEditAttendanceModal(docId) {
  const rec = attendance.find((a) => a.id === docId);
  if (!rec) return;
  document.getElementById("att-edit-mode").value = "edit";
  document.getElementById("att-worker-select").value = rec.workerDocId;
  document.getElementById("att-worker-select").disabled = true;
  document.getElementById("att-date-input").value = rec.date;
  document.getElementById("att-date-input").disabled = true;
  document.getElementById("att-status-select").value = rec.status || "Present";
  document.getElementById("att-checkin").value = rec.checkIn || "";
  document.getElementById("att-checkout").value = rec.checkOut || "";
  document.getElementById("att-ot-override").value = rec.overtimeHours ?? 0;
  document.getElementById("att-notes").value = rec.notes || "";
  document.getElementById("att-modal-title").innerHTML =
    `<i class="fa-solid fa-pen-to-square text-blue"></i> Edit Attendance (${escapeHtml(rec.workerName)} - ${formatDateIN(rec.date)})`;
  updateModalHoursPreview(true);
  checkDuplicateInModal();
  openModal("attendance-modal");
}

async function handleSaveAttendanceForm(e) {
  e.preventDefault();
  const editMode = document.getElementById("att-edit-mode").value;
  const workerDocId = document.getElementById("att-worker-select").value;
  const dateStr = document.getElementById("att-date-input").value;
  const status = document.getElementById("att-status-select").value;
  const checkIn = document.getElementById("att-checkin").value;
  const checkOut = document.getElementById("att-checkout").value;
  const notes = document.getElementById("att-notes").value.trim();

  const worker = workers.find((w) => w.id === workerDocId);
  if (!worker || !dateStr) {
    showToast("Please select worker and date.", "warning");
    return;
  }

  const docId = `${workerDocId}_${dateStr}`;
  if (editMode === "create" && attendance.some((a) => a.id === docId)) {
    showToast("Duplicate attendance prevented. Edit the existing record instead.", "warning");
    return;
  }

  const isOff = status === "Absent" || status === "Leave";
  const calc = calculateAttendanceHours(status, checkIn, checkOut, standardWorkHours);
  const overtimeHours = isOff ? 0 : Math.max(0, round2(document.getElementById("att-ot-override").value));
  const regularHours = isOff ? 0 : calc.regularHours;
  const totalHours = isOff ? 0 : round2(regularHours + overtimeHours);

  try {
    showLoader("Saving attendance...");
    const payload = {
      workerDocId,
      workerId: worker.workerId,
      workerName: worker.fullName,
      date: dateStr,
      status,
      checkIn: isOff ? "" : checkIn,
      checkOut: isOff ? "" : checkOut,
      totalHours,
      regularHours,
      overtimeHours,
      notes,
      updatedAt: serverTimestamp()
    };
    if (editMode === "create") payload.createdAt = serverTimestamp();

    await setDoc(doc(db, "attendance", docId), payload, { merge: true });
    await logActivity({
      action: editMode === "edit" ? "EDIT_ATTENDANCE" : "MARK_ATTENDANCE",
      module: "Attendance",
      entityId: docId,
      description: `${editMode === "edit" ? "Updated" : "Marked"} attendance (${status}) for ${worker.fullName} on ${formatDateIN(dateStr)}.`
    });
    hideLoader();
    closeModal("attendance-modal");
    showToast("Attendance saved successfully.", "success");
  } catch (err) {
    hideLoader();
    showToast(getErrorMessage(err), "error");
  }
}

async function handleDeleteAttendance(docId) {
  const rec = attendance.find((a) => a.id === docId);
  if (!rec) return;
  const ok = await showConfirm({
    title: "Delete Attendance Record",
    message: `Delete attendance for ${rec.workerName} on ${formatDateIN(rec.date)}? This will automatically recalculate wages.`,
    confirmText: "Delete Record",
    danger: true
  });
  if (!ok) return;

  try {
    showLoader("Deleting attendance...");
    await deleteDoc(doc(db, "attendance", docId));
    await logActivity({
      action: "DELETE_ATTENDANCE",
      module: "Attendance",
      entityId: docId,
      description: `Deleted attendance for ${rec.workerName} on ${formatDateIN(rec.date)}.`
    });
    hideLoader();
    showToast("Attendance record deleted.", "success");
  } catch (err) {
    hideLoader();
    showToast(getErrorMessage(err), "error");
  }
}

async function init() {
  const ctx = await initProtectedPage({
    activeNav: "attendance",
    title: "Attendance Management",
    subtitle: "Daily Bulk Marking, Overtime Tracking & Attendance Corrections"
  });

  if (ctx.unconfigured) return;
  standardWorkHours = Number(ctx.settings?.standardWorkHours) || 8;
  document.getElementById("std-hours-label").textContent = standardWorkHours;

  const dateEl = document.getElementById("att-selected-date");
  dateEl.value = toISODate(new Date());

  // Tab switching
  document.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".tab-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      const tab = btn.getAttribute("data-tab");
      document.getElementById("tab-daily-sheet").classList.toggle("d-none", tab !== "daily-sheet");
      document.getElementById("tab-history-view").classList.toggle("d-none", tab !== "history-view");
    });
  });

  dateEl.addEventListener("change", () => {
    updateDailyKPIs();
    renderBulkSheet();
  });
  document.getElementById("sheet-search")?.addEventListener("input", renderBulkSheet);

  document.getElementById("bulk-sheet-tbody")?.addEventListener("input", handleSheetRowInput);
  document.getElementById("bulk-sheet-tbody")?.addEventListener("change", handleSheetRowInput);

  document.getElementById("bulk-present-btn")?.addEventListener("click", () => {
    document.querySelectorAll("#bulk-sheet-tbody tr[data-worker-doc-id]").forEach((row) => {
      const sel = row.querySelector(".sheet-status");
      sel.value = "Present";
      sel.dispatchEvent(new Event("change", { bubbles: true }));
    });
    showToast("All rows set to Present. Click 'Save Bulk Attendance' to commit.", "info");
  });

  document.getElementById("save-bulk-attendance-btn")?.addEventListener("click", saveBulkAttendance);
  document.getElementById("mark-individual-btn")?.addEventListener("click", openCreateAttendanceModal);
  document.getElementById("history-add-btn")?.addEventListener("click", openCreateAttendanceModal);

  // Modal events
  document.getElementById("att-worker-select")?.addEventListener("change", checkDuplicateInModal);
  document.getElementById("att-date-input")?.addEventListener("change", checkDuplicateInModal);
  document.getElementById("att-status-select")?.addEventListener("change", () => updateModalHoursPreview(false));
  document.getElementById("att-checkin")?.addEventListener("input", () => updateModalHoursPreview(false));
  document.getElementById("att-checkout")?.addEventListener("input", () => updateModalHoursPreview(false));
  document.getElementById("att-ot-override")?.addEventListener("input", () => updateModalHoursPreview(true));
  document.getElementById("attendance-form")?.addEventListener("submit", handleSaveAttendanceForm);

  document.getElementById("load-existing-att-btn")?.addEventListener("click", () => {
    const workerDocId = document.getElementById("att-worker-select").value;
    const dateStr = document.getElementById("att-date-input").value;
    openEditAttendanceModal(`${workerDocId}_${dateStr}`);
  });

  // History filters & actions
  ["hist-worker-filter", "hist-status-filter", "hist-from-date", "hist-to-date"].forEach((id) => {
    document.getElementById(id)?.addEventListener("change", renderHistoryTable);
  });
  document.getElementById("hist-reset-btn")?.addEventListener("click", () => {
    document.getElementById("hist-worker-filter").value = "ALL";
    document.getElementById("hist-status-filter").value = "ALL";
    document.getElementById("hist-from-date").value = "";
    document.getElementById("hist-to-date").value = "";
    renderHistoryTable();
  });

  document.getElementById("history-tbody")?.addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-att-action]");
    if (!btn) return;
    const action = btn.getAttribute("data-att-action");
    const id = btn.getAttribute("data-id");
    if (action === "edit") openEditAttendanceModal(id);
    else if (action === "delete") handleDeleteAttendance(id);
  });

  document.querySelectorAll("[data-close-modal]").forEach((btn) => {
    btn.addEventListener("click", () => closeModal(btn.getAttribute("data-close-modal")));
  });

  onSnapshot(collection(db, "workers"), (snap) => {
    workers = snap.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .sort((a, b) => String(a.workerId || "").localeCompare(String(b.workerId || "")));
    populateWorkerDropdowns();
    renderBulkSheet();
  });

  onSnapshot(collection(db, "attendance"), (snap) => {
    attendance = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    updateDailyKPIs();
    renderBulkSheet();
    renderHistoryTable();
  });
}

init();
