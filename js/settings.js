// ============================================================================
// Workers Management System - Company Settings, Security & Audit Logs
// ============================================================================

import {
  auth,
  db,
  storage,
  collection,
  doc,
  setDoc,
  addDoc,
  query,
  orderBy,
  limit,
  onSnapshot,
  ref,
  uploadBytes,
  getDownloadURL,
  updatePassword,
  EmailAuthProvider,
  reauthenticateWithCredential,
  serverTimestamp,
  ensureDefaultCategories,
  formatINR,
  formatDateTimeIN,
  logActivity,
  showToast,
  showLoader,
  hideLoader,
  getErrorMessage,
  escapeHtml
} from "./firebase-config.js";
import { initProtectedPage } from "./auth.js";

let currentSettings = {};

function populateSettingsForm(s) {
  document.getElementById("set-company-name").value = s.companyName || "";
  document.getElementById("set-tagline").value = s.tagline || "";
  document.getElementById("set-phone").value = s.phone || "";
  document.getElementById("set-email").value = s.email || "";
  document.getElementById("set-gst").value = s.gstNumber || "";
  document.getElementById("set-std-hours").value = s.standardWorkHours ?? 8;
  document.getElementById("set-budget").value = s.monthlyBudget ?? 0;
  document.getElementById("set-address").value = s.address || "";
  const preview = document.getElementById("set-logo-preview");
  preview.innerHTML = s.logoUrl
    ? `Current logo: <a href="${escapeHtml(s.logoUrl)}" target="_blank" rel="noopener">View Logo</a>`
    : "Using default system logo.";
}

async function handleSaveSettings(e) {
  e.preventDefault();
  const companyName = document.getElementById("set-company-name").value.trim();
  const tagline = document.getElementById("set-tagline").value.trim();
  const phone = document.getElementById("set-phone").value.trim();
  const email = document.getElementById("set-email").value.trim();
  const gstNumber = document.getElementById("set-gst").value.trim();
  const standardWorkHours = Number(document.getElementById("set-std-hours").value) || 8;
  const monthlyBudget = Number(document.getElementById("set-budget").value) || 0;
  const address = document.getElementById("set-address").value.trim();
  const file = document.getElementById("set-logo-file")?.files?.[0] || null;

  if (!companyName) return showToast("Company name is required.", "warning");
  if (file && file.size > 5 * 1024 * 1024) return showToast("Logo must be under 5 MB.", "warning");

  try {
    showLoader("Saving company settings...");
    let logoUrl = currentSettings.logoUrl || "";
    let logoPath = currentSettings.logoPath || "";

    if (file) {
      const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
      const storagePath = `company/${Date.now()}_${safeName}`;
      const storageRef = ref(storage, storagePath);
      await uploadBytes(storageRef, file);
      logoUrl = await getDownloadURL(storageRef);
      logoPath = storagePath;
    }

    const payload = {
      companyName,
      tagline,
      phone,
      email,
      gstNumber,
      standardWorkHours,
      monthlyBudget,
      address,
      currencySymbol: "₹",
      logoUrl,
      logoPath,
      updatedAt: serverTimestamp()
    };

    await setDoc(doc(db, "companySettings", "main"), payload, { merge: true });
    currentSettings = { ...currentSettings, ...payload };
    populateSettingsForm(currentSettings);

    await logActivity({
      action: "UPDATE_SETTINGS",
      module: "Settings",
      entityId: "main",
      description: `Updated company settings (${companyName}).`
    });
    hideLoader();
    showToast("Company settings saved. Refreshing view...", "success");
    setTimeout(() => window.location.reload(), 900);
  } catch (err) {
    hideLoader();
    showToast(getErrorMessage(err), "error");
  }
}

async function handleChangePassword(e) {
  e.preventDefault();
  const currentPwd = document.getElementById("pwd-current").value;
  const newPwd = document.getElementById("pwd-new").value;
  const confirmPwd = document.getElementById("pwd-confirm").value;

  if (newPwd.length < 6) return showToast("New password must be at least 6 characters.", "warning");
  if (newPwd !== confirmPwd) return showToast("New passwords do not match.", "warning");

  const user = auth.currentUser;
  if (!user || !user.email) return;

  try {
    showLoader("Updating password...");
    const credential = EmailAuthProvider.credential(user.email, currentPwd);
    await reauthenticateWithCredential(user, credential);
    await updatePassword(user, newPwd);
    await logActivity({
      action: "CHANGE_PASSWORD",
      module: "Settings",
      description: `Admin ${user.email} updated account password.`
    });
    document.getElementById("password-form").reset();
    hideLoader();
    showToast("Password updated successfully.", "success");
  } catch (err) {
    hideLoader();
    showToast(getErrorMessage(err), "error");
  }
}

async function handleAddCategory(e) {
  e.preventDefault();
  const name = document.getElementById("new-cat-name").value.trim();
  if (!name) return;
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  if (!slug) return showToast("Invalid category name.", "warning");

  try {
    showLoader("Adding category...");
    await setDoc(doc(db, "expenseCategories", slug), {
      name,
      icon: "fa-tag",
      color: "#3b82f6",
      isDefault: false,
      createdAt: serverTimestamp()
    });
    await logActivity({
      action: "ADD_CATEGORY",
      module: "Settings",
      entityId: slug,
      description: `Added expense category "${name}".`
    });
    document.getElementById("new-cat-name").value = "";
    hideLoader();
    showToast(`Category "${name}" added.`, "success");
  } catch (err) {
    hideLoader();
    showToast(getErrorMessage(err), "error");
  }
}

async function init() {
  const ctx = await initProtectedPage({
    activeNav: "settings",
    title: "System Settings",
    subtitle: "Company Details, Payroll Rules, Security & Audit Logs"
  });

  if (ctx.unconfigured) return;
  currentSettings = ctx.settings || {};
  populateSettingsForm(currentSettings);
  await ensureDefaultCategories();

  document.getElementById("settings-form")?.addEventListener("submit", handleSaveSettings);
  document.getElementById("password-form")?.addEventListener("submit", handleChangePassword);
  document.getElementById("category-form")?.addEventListener("submit", handleAddCategory);

  onSnapshot(collection(db, "expenseCategories"), (snap) => {
    const el = document.getElementById("categories-list");
    if (!el) return;
    el.innerHTML = snap.docs
      .map((d) => `<span class="badge badge-primary">${escapeHtml(d.data().name)}</span>`)
      .join("");
  });

  onSnapshot(
    query(collection(db, "activityLogs"), orderBy("timestamp", "desc"), limit(50)),
    (snap) => {
      const tbody = document.getElementById("settings-logs-tbody");
      if (!tbody) return;
      if (snap.empty) {
        tbody.innerHTML = `<tr><td colspan="6" class="text-center text-muted">No activity logs yet.</td></tr>`;
        return;
      }
      tbody.innerHTML = snap.docs
        .map((d) => {
          const log = d.data();
          return `
            <tr>
              <td style="white-space:nowrap;">${formatDateTimeIN(log.timestamp)}</td>
              <td><span class="badge badge-primary">${escapeHtml(log.module || "System")}</span></td>
              <td><strong>${escapeHtml(log.action || "-")}</strong></td>
              <td>${escapeHtml(log.description || "-")}</td>
              <td class="text-right">${log.amount !== null && log.amount !== undefined ? formatINR(log.amount) : "-"}</td>
              <td>${escapeHtml(log.performedBy || "Admin")}</td>
            </tr>
          `;
        })
        .join("");
    }
  );
}

init();
