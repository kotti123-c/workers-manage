// ============================================================================
// Workers Management System - Worker Management CRUD & Profile Module
// ============================================================================

import {
  db,
  collection,
  doc,
  addDoc,
  updateDoc,
  deleteDoc,
  onSnapshot,
  query,
  where,
  getDocs,
  serverTimestamp,
  formatINR,
  formatDateIN,
  toISODate,
  round2,
  computeWorkerFinancials,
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
let settings = null;
let standardWorkHours = 8;
let isSavingWorker = false;

function generateNextWorkerId() {
  let maxNum = 0;
  workers.forEach((w) => {
    const match = String(w.workerId || "").match(/WRK-(\d+)/i);
    if (match) {
      const n = parseInt(match[1], 10);
      if (n > maxNum) maxNum = n;
    }
  });
  return `WRK-${String(maxNum + 1).padStart(4, "0")}`;
}

function populateRoleFilter() {
  const roleSelect = document.getElementById("filter-role");
  if (!roleSelect) return;
  const current = roleSelect.value;
  const roles = [...new Set(workers.map((w) => (w.jobRole || "").trim()).filter(Boolean))].sort();
  roleSelect.innerHTML = `<option value="ALL">All Job Roles</option>` +
    roles.map((r) => `<option value="${escapeHtml(r)}">${escapeHtml(r)}</option>`).join("");
  if (roles.includes(current)) roleSelect.value = current;
}

function renderStats() {
  const total = workers.length;
  const active = workers.filter((w) => w.status !== "Inactive").length;
  const inactive = total - active;
  const avgDaily = total > 0
    ? round2(workers.reduce((sum, w) => sum + (Number(w.dailyWage) || 0), 0) / total)
    : 0;

  document.getElementById("stat-total-workers").textContent = total;
  document.getElementById("stat-active-workers").textContent = active;
  document.getElementById("stat-inactive-workers").textContent = inactive;
  document.getElementById("stat-avg-wage").textContent = formatINR(avgDaily);
}

function getFilteredWorkers() {
  const search = (document.getElementById("worker-search")?.value || "").trim().toLowerCase();
  const statusFilter = document.getElementById("filter-status")?.value || "ALL";
  const typeFilter = document.getElementById("filter-payment-type")?.value || "ALL";
  const roleFilter = document.getElementById("filter-role")?.value || "ALL";

  return workers.filter((w) => {
    if (statusFilter !== "ALL" && (w.status || "Active") !== statusFilter) return false;
    if (typeFilter !== "ALL" && (w.paymentType || "Daily") !== typeFilter) return false;
    if (roleFilter !== "ALL" && (w.jobRole || "").trim() !== roleFilter) return false;
    if (search) {
      const hay = `${w.workerId} ${w.fullName} ${w.mobile} ${w.jobRole} ${w.address}`.toLowerCase();
      if (!hay.includes(search)) return false;
    }
    return true;
  });
}

function renderTable() {
  const tbody = document.getElementById("workers-tbody");
  if (!tbody) return;
  const filtered = getFilteredWorkers();

  if (!filtered.length) {
    tbody.innerHTML = `
      <tr>
        <td colspan="10">
          <div class="empty-state">
            <i class="fa-solid fa-users-slash"></i>
            <p>No workers match your search or filter criteria.</p>
          </div>
        </td>
      </tr>
    `;
    return;
  }

  tbody.innerHTML = filtered
    .map((w) => {
      const isActive = (w.status || "Active") === "Active";
      const statusBadge = isActive
        ? `<span class="badge badge-success">Active</span>`
        : `<span class="badge badge-danger">Inactive</span>`;
      return `
        <tr>
          <td><strong>${escapeHtml(w.workerId)}</strong></td>
          <td>
            <div class="fw-600">${escapeHtml(w.fullName)}</div>
            <div class="form-hint">${escapeHtml(w.address || "")}</div>
          </td>
          <td>${escapeHtml(w.mobile)}</td>
          <td><span class="badge badge-neutral">${escapeHtml(w.jobRole)}</span></td>
          <td>${formatDateIN(w.joiningDate)}</td>
          <td><span class="badge badge-primary">${escapeHtml(w.paymentType || "Daily")}</span></td>
          <td class="text-right fw-600">${formatINR(w.dailyWage)}</td>
          <td class="text-right">
            <div>${formatINR(w.hourlyWage)}/hr</div>
            <div class="form-hint">OT: ${formatINR(w.overtimeRate || w.hourlyWage)}/hr</div>
          </td>
          <td>${statusBadge}</td>
          <td class="text-right">
            <div class="table-actions">
              <button type="button" class="btn btn-outline btn-icon btn-sm" title="View Profile" data-action="profile" data-id="${w.id}">
                <i class="fa-solid fa-eye text-blue"></i>
              </button>
              <button type="button" class="btn btn-outline btn-icon btn-sm" title="Edit Worker" data-action="edit" data-id="${w.id}">
                <i class="fa-solid fa-pen-to-square"></i>
              </button>
              <button type="button" class="btn btn-outline btn-icon btn-sm" title="${isActive ? "Deactivate" : "Activate"}" data-action="toggle-status" data-id="${w.id}">
                <i class="fa-solid ${isActive ? "fa-user-lock text-warning" : "fa-user-check text-success"}"></i>
              </button>
              <button type="button" class="btn btn-outline btn-icon btn-sm" title="Delete Worker" data-action="delete" data-id="${w.id}">
                <i class="fa-solid fa-trash text-danger"></i>
              </button>
            </div>
          </td>
        </tr>
      `;
    })
    .join("");
}

function setSaveWorkerButtonState(isEdit, disabled = false, labelOverride = "") {
  const btn = document.getElementById("save-worker-btn");
  if (!btn) return;
  btn.disabled = disabled;
  if (labelOverride) {
    btn.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> ${escapeHtml(labelOverride)}`;
    return;
  }
  btn.innerHTML = isEdit
    ? `<i class="fa-solid fa-floppy-disk"></i> Save Worker`
    : `<i class="fa-solid fa-user-plus"></i> Add Worker`;
}

function openAddModal() {
  document.getElementById("worker-form").reset();
  document.getElementById("worker-doc-id").value = "";
  document.getElementById("w-worker-id").value = generateNextWorkerId();
  document.getElementById("w-status").value = "Active";
  document.getElementById("w-payment-type").value = "Daily";
  document.getElementById("w-joining-date").value = toISODate(new Date());
  document.getElementById("worker-modal-title").innerHTML =
    `<i class="fa-solid fa-user-plus text-blue"></i> Add New Worker`;
  setSaveWorkerButtonState(false, false);
  const body = document.querySelector("#worker-modal .modal-body");
  if (body) body.scrollTop = 0;
  openModal("worker-modal");
}

function openEditModal(docId) {
  const w = workers.find((item) => item.id === docId);
  if (!w) return;
  document.getElementById("worker-doc-id").value = w.id;
  document.getElementById("w-worker-id").value = w.workerId || "";
  document.getElementById("w-status").value = w.status || "Active";
  document.getElementById("w-full-name").value = w.fullName || "";
  document.getElementById("w-mobile").value = w.mobile || "";
  document.getElementById("w-job-role").value = w.jobRole || "";
  document.getElementById("w-joining-date").value = w.joiningDate || "";
  document.getElementById("w-payment-type").value = w.paymentType || "Daily";
  document.getElementById("w-daily-wage").value = w.dailyWage ?? 0;
  document.getElementById("w-hourly-wage").value = w.hourlyWage ?? 0;
  document.getElementById("w-overtime-rate").value = w.overtimeRate ?? w.hourlyWage ?? 0;
  document.getElementById("w-address").value = w.address || "";
  document.getElementById("worker-modal-title").innerHTML =
    `<i class="fa-solid fa-user-pen text-blue"></i> Edit Worker (${escapeHtml(w.workerId)})`;
  setSaveWorkerButtonState(true, false);
  const body = document.querySelector("#worker-modal .modal-body");
  if (body) body.scrollTop = 0;
  openModal("worker-modal");
}

async function openProfileModal(docId) {
  const w = workers.find((item) => item.id === docId);
  if (!w) return;

  const body = document.getElementById("worker-profile-body");
  const fullReportLink = document.getElementById("profile-full-report-link");
  if (fullReportLink) fullReportLink.href = `reports.html?tab=worker&workerId=${encodeURIComponent(docId)}`;

  body.innerHTML = `<div class="text-center text-muted" style="padding:2rem;">Loading worker records from Firebase...</div>`;
  openModal("worker-profile-modal");

  try {
    const [attSnap, alSnap, dedSnap, wrSnap, paySnap, advSnap] = await Promise.all([
      getDocs(query(collection(db, "attendance"), where("workerDocId", "==", docId))),
      getDocs(query(collection(db, "allowances"), where("workerDocId", "==", docId))),
      getDocs(query(collection(db, "deductions"), where("workerDocId", "==", docId))),
      getDocs(query(collection(db, "wageRecords"), where("workerDocId", "==", docId))),
      getDocs(query(collection(db, "payments"), where("workerDocId", "==", docId))),
      getDocs(query(collection(db, "advances"), where("workerDocId", "==", docId)))
    ]);

    const fin = computeWorkerFinancials({
      workers: [w],
      attendance: attSnap.docs.map((d) => ({ id: d.id, ...d.data() })),
      allowances: alSnap.docs.map((d) => ({ id: d.id, ...d.data() })),
      deductions: dedSnap.docs.map((d) => ({ id: d.id, ...d.data() })),
      wageRecords: wrSnap.docs.map((d) => ({ id: d.id, ...d.data() })),
      payments: paySnap.docs.map((d) => ({ id: d.id, ...d.data() })),
      advances: advSnap.docs.map((d) => ({ id: d.id, ...d.data() })),
      standardWorkHours
    });

    const s = fin.workerSummaries[0];
    const initial = (w.fullName || "W").charAt(0).toUpperCase();

    body.innerHTML = `
      <div class="profile-header-card">
        <div class="profile-identity">
          <div class="profile-avatar-lg">${escapeHtml(initial)}</div>
          <div>
            <h3 style="margin-bottom:0.15rem;">${escapeHtml(w.fullName)}</h3>
            <div style="color:#cbd5e1; font-size:0.85rem;">
              ${escapeHtml(w.workerId)} &bull; ${escapeHtml(w.jobRole)} &bull; ${escapeHtml(w.mobile)}
            </div>
            <div style="color:#94a3b8; font-size:0.78rem; margin-top:0.2rem;">
              Joined: ${formatDateIN(w.joiningDate)} &bull; Address: ${escapeHtml(w.address || "N/A")}
            </div>
          </div>
        </div>
        <div>
          <span class="badge ${w.status === "Active" ? "badge-success" : "badge-danger"}" style="font-size:0.82rem; padding:0.35rem 0.8rem;">
            ${escapeHtml(w.status || "Active")}
          </span>
        </div>
      </div>

      <div class="summary-strip">
        <div class="summary-mini"><span>Present Days</span><strong>${s.presentDays}</strong></div>
        <div class="summary-mini"><span>Half-Days</span><strong>${s.halfDays}</strong></div>
        <div class="summary-mini"><span>Absent / Leave</span><strong>${s.absentDays} / ${s.leaveDays}</strong></div>
        <div class="summary-mini"><span>Working Hours</span><strong>${s.totalHours} hrs</strong></div>
        <div class="summary-mini"><span>Overtime Hours</span><strong>${s.overtimeHours} hrs</strong></div>
      </div>

      <div class="summary-strip">
        <div class="summary-mini"><span>Earned Wages</span><strong class="text-blue">${formatINR(s.totalEarnedWages)}</strong></div>
        <div class="summary-mini"><span>Payments Received</span><strong class="text-success">${formatINR(s.paymentsAllocatedToWages)}</strong></div>
        <div class="summary-mini"><span>Pending Balance</span><strong class="text-danger">${formatINR(s.pendingBalance)}</strong></div>
        <div class="summary-mini"><span>Advances Given</span><strong>${formatINR(s.advancesGiven)}</strong></div>
        <div class="summary-mini"><span>Pending Advance</span><strong class="text-warning">${formatINR(s.pendingAdvances)}</strong></div>
      </div>
    `;
  } catch (err) {
    body.innerHTML = `<div class="alert-banner alert-danger">${escapeHtml(getErrorMessage(err))}</div>`;
  }
}

async function handleSaveWorker(e) {
  e.preventDefault();
  if (isSavingWorker) return;

  const docId = document.getElementById("worker-doc-id").value;
  const workerId = document.getElementById("w-worker-id").value.trim();
  const fullName = document.getElementById("w-full-name").value.trim();
  const mobile = document.getElementById("w-mobile").value.trim();
  const jobRole = document.getElementById("w-job-role").value.trim();
  const joiningDate = document.getElementById("w-joining-date").value;
  const paymentType = document.getElementById("w-payment-type").value;
  const dailyWage = round2(document.getElementById("w-daily-wage").value);
  const hourlyWage = round2(document.getElementById("w-hourly-wage").value);
  const overtimeRate = round2(document.getElementById("w-overtime-rate").value);
  const status = document.getElementById("w-status").value;
  const address = document.getElementById("w-address").value.trim();

  if (!fullName || !mobile || !jobRole || !joiningDate) {
    showToast("Please fill in all required fields.", "warning");
    return;
  }
  if (dailyWage < 0 || hourlyWage < 0 || overtimeRate < 0) {
    showToast("Wage values cannot be negative.", "warning");
    return;
  }

  const payload = {
    workerId,
    fullName,
    mobile,
    jobRole,
    joiningDate,
    paymentType,
    dailyWage,
    hourlyWage,
    overtimeRate,
    status,
    address,
    updatedAt: serverTimestamp()
  };

  isSavingWorker = true;
  setSaveWorkerButtonState(Boolean(docId), true, docId ? "Saving..." : "Adding...");

  try {
    showLoader(docId ? "Updating worker..." : "Adding worker...");
    if (docId) {
      await updateDoc(doc(db, "workers", docId), payload);
      await logActivity({
        action: "UPDATE_WORKER",
        module: "Workers",
        entityId: docId,
        description: `Updated worker ${fullName} (${workerId}).`
      });
      showToast(`Worker ${fullName} updated successfully.`, "success");
    } else {
      payload.createdAt = serverTimestamp();
      const created = await addDoc(collection(db, "workers"), payload);
      await logActivity({
        action: "ADD_WORKER",
        module: "Workers",
        entityId: created.id,
        description: `Added new worker ${fullName} (${workerId}).`
      });
      showToast(`Worker ${fullName} (${workerId}) added successfully.`, "success");
    }
    populateRoleFilter();
    renderStats();
    renderTable();
    closeModal("worker-modal");
  } catch (err) {
    showToast(getErrorMessage(err), "error");
  } finally {
    hideLoader();
    isSavingWorker = false;
    setSaveWorkerButtonState(Boolean(docId), false);
  }
}

async function handleToggleStatus(docId) {
  const w = workers.find((item) => item.id === docId);
  if (!w) return;
  const nextStatus = (w.status || "Active") === "Active" ? "Inactive" : "Active";
  const ok = await showConfirm({
    title: `${nextStatus === "Active" ? "Activate" : "Deactivate"} Worker`,
    message: `Set ${w.fullName} (${w.workerId}) status to ${nextStatus}?`,
    confirmText: `Set ${nextStatus}`,
    danger: nextStatus === "Inactive"
  });
  if (!ok) return;

  try {
    showLoader("Updating status...");
    await updateDoc(doc(db, "workers", docId), { status: nextStatus, updatedAt: serverTimestamp() });
    await logActivity({
      action: "TOGGLE_WORKER_STATUS",
      module: "Workers",
      entityId: docId,
      description: `Changed ${w.fullName} status to ${nextStatus}.`
    });
    hideLoader();
    showToast(`${w.fullName} is now ${nextStatus}.`, "success");
  } catch (err) {
    hideLoader();
    showToast(getErrorMessage(err), "error");
  }
}

async function handleDeleteWorker(docId) {
  const w = workers.find((item) => item.id === docId);
  if (!w) return;
  const ok = await showConfirm({
    title: "Delete Worker",
    message: `Delete ${w.fullName} (${w.workerId})? Historical attendance/payments referencing this ID will remain in Firestore unless removed separately.`,
    confirmText: "Delete Worker",
    danger: true
  });
  if (!ok) return;

  try {
    showLoader("Deleting worker...");
    await deleteDoc(doc(db, "workers", docId));
    await logActivity({
      action: "DELETE_WORKER",
      module: "Workers",
      entityId: docId,
      description: `Deleted worker ${w.fullName} (${w.workerId}).`
    });
    hideLoader();
    showToast(`Worker ${w.fullName} deleted.`, "success");
  } catch (err) {
    hideLoader();
    showToast(getErrorMessage(err), "error");
  }
}

async function init() {
  const ctx = await initProtectedPage({
    activeNav: "workers",
    title: "Manage Workers",
    subtitle: "Worker Profiles, Wage Rates & Employment Status"
  });

  if (ctx.unconfigured) return;
  settings = ctx.settings;
  standardWorkHours = Number(settings?.standardWorkHours) || 8;

  // Auto-suggest hourly & OT rates when entering daily wage on new worker
  document.getElementById("w-daily-wage")?.addEventListener("input", (e) => {
    const docId = document.getElementById("worker-doc-id").value;
    if (docId) return; // Don't overwrite manual rates when editing
    const daily = Number(e.target.value) || 0;
    const hourly = round2(daily / standardWorkHours);
    document.getElementById("w-hourly-wage").value = hourly;
    document.getElementById("w-overtime-rate").value = hourly;
  });

  document.getElementById("add-worker-btn")?.addEventListener("click", openAddModal);
  document.getElementById("worker-form")?.addEventListener("submit", handleSaveWorker);

  document.getElementById("worker-search")?.addEventListener("input", renderTable);
  document.getElementById("filter-status")?.addEventListener("change", renderTable);
  document.getElementById("filter-payment-type")?.addEventListener("change", renderTable);
  document.getElementById("filter-role")?.addEventListener("change", renderTable);

  document.getElementById("reset-worker-filters-btn")?.addEventListener("click", () => {
    document.getElementById("worker-search").value = "";
    document.getElementById("filter-status").value = "ALL";
    document.getElementById("filter-payment-type").value = "ALL";
    document.getElementById("filter-role").value = "ALL";
    renderTable();
  });

  document.querySelectorAll("[data-close-modal]").forEach((btn) => {
    btn.addEventListener("click", () => closeModal(btn.getAttribute("data-close-modal")));
  });

  document.getElementById("workers-tbody")?.addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-action]");
    if (!btn) return;
    const action = btn.getAttribute("data-action");
    const id = btn.getAttribute("data-id");
    if (action === "profile") openProfileModal(id);
    else if (action === "edit") openEditModal(id);
    else if (action === "toggle-status") handleToggleStatus(id);
    else if (action === "delete") handleDeleteWorker(id);
  });

  onSnapshot(
    collection(db, "workers"),
    (snap) => {
      workers = snap.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .sort((a, b) => String(a.workerId || "").localeCompare(String(b.workerId || "")));
      populateRoleFilter();
      renderStats();
      renderTable();
    },
    (err) => showToast(getErrorMessage(err), "error")
  );
}

init();
