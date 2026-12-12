// ============================================================================
// Workers Management System - Expense Management & Firebase Storage Receipts
// ============================================================================

import {
  auth,
  db,
  storage,
  collection,
  doc,
  addDoc,
  updateDoc,
  deleteDoc,
  onSnapshot,
  ref,
  uploadBytes,
  getDownloadURL,
  deleteObject,
  serverTimestamp,
  ensureDefaultCategories,
  DEFAULT_EXPENSE_CATEGORIES,
  formatINR,
  formatDateIN,
  toISODate,
  getCurrentMonthISO,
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

let expenses = [];
let categories = [...DEFAULT_EXPENSE_CATEGORIES];

function populateCategorySelects() {
  const modalSel = document.getElementById("exp-category");
  const filterSel = document.getElementById("exp-cat-filter");

  if (modalSel) {
    modalSel.innerHTML = categories
      .map((c) => `<option value="${escapeHtml(c.id)}" data-name="${escapeHtml(c.name)}">${escapeHtml(c.name)}</option>`)
      .join("");
  }
  if (filterSel) {
    const prev = filterSel.value;
    filterSel.innerHTML = `<option value="ALL">All Categories</option>` +
      categories.map((c) => `<option value="${escapeHtml(c.name)}">${escapeHtml(c.name)}</option>`).join("");
    if (prev) filterSel.value = prev;
  }
}

function getFilteredExpenses() {
  const search = (document.getElementById("exp-search")?.value || "").trim().toLowerCase();
  const catFilter = document.getElementById("exp-cat-filter")?.value || "ALL";
  const methodFilter = document.getElementById("exp-method-filter")?.value || "ALL";
  const fromDate = document.getElementById("exp-from-date")?.value || "";
  const toDate = document.getElementById("exp-to-date")?.value || "";

  return expenses
    .filter((e) => {
      if (catFilter !== "ALL" && e.categoryName !== catFilter) return false;
      if (methodFilter !== "ALL" && e.paymentMethod !== methodFilter) return false;
      if (fromDate && e.expenseDate < fromDate) return false;
      if (toDate && e.expenseDate > toDate) return false;
      if (search) {
        const hay = `${e.expenseNo} ${e.categoryName} ${e.description} ${e.paymentMethod}`.toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    })
    .sort((a, b) => String(b.expenseDate || "").localeCompare(String(a.expenseDate || "")));
}

function renderExpenses() {
  const filtered = getFilteredExpenses();
  const todayISO = toISODate(new Date());
  const monthPrefix = getCurrentMonthISO();

  const filteredTotal = round2(filtered.reduce((s, e) => s + (Number(e.amount) || 0), 0));
  const todayTotal = round2(
    expenses.filter((e) => e.expenseDate === todayISO).reduce((s, e) => s + (Number(e.amount) || 0), 0)
  );
  const monthTotal = round2(
    expenses.filter((e) => (e.expenseDate || "").startsWith(monthPrefix)).reduce((s, e) => s + (Number(e.amount) || 0), 0)
  );
  const receiptsCount = expenses.filter((e) => Boolean(e.receiptUrl)).length;

  document.getElementById("exp-kpi-filtered").textContent = formatINR(filteredTotal);
  document.getElementById("exp-kpi-count").textContent = `${filtered.length} entries`;
  document.getElementById("exp-kpi-today").textContent = formatINR(todayTotal);
  document.getElementById("exp-kpi-month").textContent = formatINR(monthTotal);
  document.getElementById("exp-kpi-receipts").textContent = receiptsCount;

  const tbody = document.getElementById("expenses-tbody");
  if (!filtered.length) {
    tbody.innerHTML = `<tr><td colspan="8" class="text-center text-muted">No expenses match your filters.</td></tr>`;
    return;
  }

  tbody.innerHTML = filtered
    .map(
      (e) => `
      <tr>
        <td><strong>${escapeHtml(e.expenseNo || e.id.slice(0, 8))}</strong></td>
        <td style="white-space:nowrap;">${formatDateIN(e.expenseDate)}</td>
        <td><span class="badge badge-primary">${escapeHtml(e.categoryName)}</span></td>
        <td>${escapeHtml(e.description)}</td>
        <td><span class="badge badge-neutral">${escapeHtml(e.paymentMethod)}</span></td>
        <td class="text-right fw-700 text-danger">${formatINR(e.amount)}</td>
        <td>
          ${
            e.receiptUrl
              ? `<a href="${escapeHtml(e.receiptUrl)}" target="_blank" rel="noopener" class="btn btn-outline btn-sm">
                  <i class="fa-solid fa-paperclip text-blue"></i> View Bill
                </a>`
              : `<span class="text-muted">No file</span>`
          }
        </td>
        <td class="text-right">
          <div class="table-actions">
            <button type="button" class="btn btn-outline btn-icon btn-sm" title="Edit Expense" data-exp-action="edit" data-id="${e.id}">
              <i class="fa-solid fa-pen-to-square"></i>
            </button>
            <button type="button" class="btn btn-outline btn-icon btn-sm" title="Delete Expense" data-exp-action="delete" data-id="${e.id}">
              <i class="fa-solid fa-trash text-danger"></i>
            </button>
          </div>
        </td>
      </tr>
    `
    )
    .join("");
}

function openAddExpenseModal() {
  document.getElementById("expense-form").reset();
  document.getElementById("exp-doc-id").value = "";
  document.getElementById("exp-date").value = toISODate(new Date());
  document.getElementById("exp-existing-receipt").innerHTML = "";
  document.getElementById("exp-modal-title").innerHTML =
    `<i class="fa-solid fa-receipt text-blue"></i> Add Expense`;
  openModal("expense-modal");
}

function openEditExpenseModal(id) {
  const exp = expenses.find((e) => e.id === id);
  if (!exp) return;
  document.getElementById("expense-form").reset();
  document.getElementById("exp-doc-id").value = exp.id;
  document.getElementById("exp-category").value = exp.categoryId || categories[0]?.id || "other-expenses";
  document.getElementById("exp-date").value = exp.expenseDate || "";
  document.getElementById("exp-amount").value = exp.amount ?? 0;
  document.getElementById("exp-method").value = exp.paymentMethod || "Cash";
  document.getElementById("exp-desc").value = exp.description || "";
  document.getElementById("exp-existing-receipt").innerHTML = exp.receiptUrl
    ? `Current file: <a href="${escapeHtml(exp.receiptUrl)}" target="_blank" rel="noopener">${escapeHtml(exp.receiptName || "View Receipt")}</a> (upload a new file to replace)`
    : "No bill/receipt uploaded yet.";
  document.getElementById("exp-modal-title").innerHTML =
    `<i class="fa-solid fa-pen-to-square text-blue"></i> Edit Expense (${escapeHtml(exp.expenseNo || "")})`;
  openModal("expense-modal");
}

async function handleSaveExpense(e) {
  e.preventDefault();
  const docId = document.getElementById("exp-doc-id").value;
  const catSel = document.getElementById("exp-category");
  const categoryId = catSel.value;
  const categoryName = catSel.options[catSel.selectedIndex]?.getAttribute("data-name") || catSel.options[catSel.selectedIndex]?.text || "Other Expenses";
  const expenseDate = document.getElementById("exp-date").value;
  const amount = round2(document.getElementById("exp-amount").value);
  const paymentMethod = document.getElementById("exp-method").value;
  const description = document.getElementById("exp-desc").value.trim();
  const fileInput = document.getElementById("exp-receipt-file");
  const file = fileInput?.files?.[0] || null;

  if (!expenseDate || amount <= 0 || !description) {
    showToast("Please fill in date, positive amount, and description.", "warning");
    return;
  }
  if (file && file.size > 10 * 1024 * 1024) {
    showToast("Receipt file must be smaller than 10 MB.", "warning");
    return;
  }

  try {
    showLoader(file ? "Uploading receipt & saving expense..." : "Saving expense...");
    const existing = docId ? expenses.find((item) => item.id === docId) : null;
    let receiptUrl = existing?.receiptUrl || "";
    let receiptPath = existing?.receiptPath || "";
    let receiptName = existing?.receiptName || "";

    if (file) {
      const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
      const storagePath = `receipts/${Date.now()}_${safeName}`;
      const storageRef = ref(storage, storagePath);
      await uploadBytes(storageRef, file);
      receiptUrl = await getDownloadURL(storageRef);
      receiptPath = storagePath;
      receiptName = file.name;
    }

    const payload = {
      categoryId,
      categoryName,
      expenseDate,
      amount,
      paymentMethod,
      description,
      receiptUrl,
      receiptPath,
      receiptName,
      updatedAt: serverTimestamp()
    };

    if (docId) {
      await updateDoc(doc(db, "expenses", docId), payload);
      await logActivity({
        action: "UPDATE_EXPENSE",
        module: "Expenses",
        entityId: docId,
        amount,
        description: `Updated expense (${categoryName}): ${formatINR(amount)} - ${description}`
      });
      showToast("Expense updated successfully.", "success");
    } else {
      const expenseNo = generateCode("EXP");
      payload.expenseNo = expenseNo;
      payload.createdBy = auth.currentUser?.email || "admin";
      payload.createdAt = serverTimestamp();
      const created = await addDoc(collection(db, "expenses"), payload);
      await logActivity({
        action: "ADD_EXPENSE",
        module: "Expenses",
        entityId: created.id,
        amount,
        description: `Recorded expense ${expenseNo} (${categoryName}) of ${formatINR(amount)}.`
      });
      showToast(`Expense ${expenseNo} saved.`, "success");
    }

    hideLoader();
    closeModal("expense-modal");
  } catch (err) {
    hideLoader();
    showToast(getErrorMessage(err), "error");
  }
}

async function handleDeleteExpense(id) {
  const exp = expenses.find((e) => e.id === id);
  if (!exp) return;
  const ok = await showConfirm({
    title: "Delete Expense",
    message: `Delete expense ${exp.expenseNo || ""} (${exp.categoryName} - ${formatINR(exp.amount)})?`,
    confirmText: "Delete Expense",
    danger: true
  });
  if (!ok) return;

  try {
    showLoader("Deleting expense...");
    if (exp.receiptPath) {
      try {
        await deleteObject(ref(storage, exp.receiptPath));
      } catch (storageErr) {
        console.warn("Could not delete old receipt from storage:", storageErr);
      }
    }
    await deleteDoc(doc(db, "expenses", id));
    await logActivity({
      action: "DELETE_EXPENSE",
      module: "Expenses",
      entityId: id,
      amount: -Number(exp.amount),
      description: `Deleted expense ${exp.expenseNo || ""} (${formatINR(exp.amount)}).`
    });
    hideLoader();
    showToast("Expense deleted.", "success");
  } catch (err) {
    hideLoader();
    showToast(getErrorMessage(err), "error");
  }
}

async function init() {
  const ctx = await initProtectedPage({
    activeNav: "expenses",
    title: "Expense Management",
    subtitle: "Categorized Business Expenses & Firebase Storage Receipts"
  });

  if (ctx.unconfigured) return;

  categories = await ensureDefaultCategories();
  populateCategorySelects();

  document.getElementById("add-expense-btn")?.addEventListener("click", openAddExpenseModal);
  document.getElementById("expense-form")?.addEventListener("submit", handleSaveExpense);

  document.getElementById("exp-search")?.addEventListener("input", renderExpenses);
  ["exp-cat-filter", "exp-method-filter", "exp-from-date", "exp-to-date"].forEach((id) => {
    document.getElementById(id)?.addEventListener("change", renderExpenses);
  });

  document.getElementById("exp-reset-btn")?.addEventListener("click", () => {
    document.getElementById("exp-search").value = "";
    document.getElementById("exp-cat-filter").value = "ALL";
    document.getElementById("exp-method-filter").value = "ALL";
    document.getElementById("exp-from-date").value = "";
    document.getElementById("exp-to-date").value = "";
    renderExpenses();
  });

  document.getElementById("expenses-tbody")?.addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-exp-action]");
    if (!btn) return;
    const action = btn.getAttribute("data-exp-action");
    const id = btn.getAttribute("data-id");
    if (action === "edit") openEditExpenseModal(id);
    else if (action === "delete") handleDeleteExpense(id);
  });

  document.querySelectorAll("[data-close-modal]").forEach((btn) => {
    btn.addEventListener("click", () => closeModal(btn.getAttribute("data-close-modal")));
  });

  onSnapshot(collection(db, "expenseCategories"), (snap) => {
    if (!snap.empty) {
      categories = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      populateCategorySelects();
    }
  });

  onSnapshot(collection(db, "expenses"), (snap) => {
    expenses = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    renderExpenses();
  });
}

init();
