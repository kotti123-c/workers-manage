// ============================================================================
// Workers Management System - Firebase Configuration & Shared Utilities
// ============================================================================
// Replace the placeholder values below with your Firebase project's web config
// from Firebase Console -> Project Settings -> General -> Your apps -> SDK setup.
// ============================================================================

import { initializeApp, getApps } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import { getAnalytics, isSupported as isAnalyticsSupported } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-analytics.js";
import {
  getAuth,
  signInWithEmailAndPassword,
  sendPasswordResetEmail,
  verifyPasswordResetCode,
  confirmPasswordReset,
  signOut,
  onAuthStateChanged,
  updatePassword,
  EmailAuthProvider,
  reauthenticateWithCredential
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import {
  getFirestore,
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  addDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  orderBy,
  limit,
  onSnapshot,
  writeBatch,
  runTransaction,
  serverTimestamp,
  Timestamp
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import {
  getStorage,
  ref,
  uploadBytes,
  getDownloadURL,
  deleteObject
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-storage.js";

export const firebaseConfig = {
  apiKey: "AIzaSyB6AZj33MXttlt4CRl5316hoTAdAk2qP3U",
  authDomain: "wokers-b9485.firebaseapp.com",
  databaseURL: "https://wokers-b9485-default-rtdb.firebaseio.com",
  projectId: "wokers-b9485",
  storageBucket: "wokers-b9485.firebasestorage.app",
  messagingSenderId: "937237451818",
  appId: "1:937237451818:web:fdc46990960d9f61ee5f53",
  measurementId: "G-LXF180CPX0"
};

export function isFirebaseConfigured() {
  return (
    firebaseConfig.apiKey &&
    !firebaseConfig.apiKey.startsWith("YOUR_") &&
    firebaseConfig.projectId &&
    !firebaseConfig.projectId.startsWith("YOUR_")
  );
}

const app = getApps().length ? getApps()[0] : initializeApp(firebaseConfig);
export let analytics = null;
isAnalyticsSupported()
  .then((supported) => {
    if (supported) analytics = getAnalytics(app);
  })
  .catch(() => {});
export const auth = getAuth(app);
export const db = getFirestore(app);
export const storage = getStorage(app);

// Re-export modular SDK functions so every module uses the same version
export {
  app,
  signInWithEmailAndPassword,
  sendPasswordResetEmail,
  verifyPasswordResetCode,
  confirmPasswordReset,
  signOut,
  onAuthStateChanged,
  updatePassword,
  EmailAuthProvider,
  reauthenticateWithCredential,
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  addDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  orderBy,
  limit,
  onSnapshot,
  writeBatch,
  runTransaction,
  serverTimestamp,
  Timestamp,
  ref,
  uploadBytes,
  getDownloadURL,
  deleteObject
};

// ============================================================================
// Constants & Default Seed Data
// ============================================================================
export const DEFAULT_EXPENSE_CATEGORIES = [
  { id: "food", name: "Food", icon: "fa-utensils", color: "#f59e0b" },
  { id: "transportation", name: "Transportation", icon: "fa-truck", color: "#3b82f6" },
  { id: "materials", name: "Materials", icon: "fa-cubes", color: "#8b5cf6" },
  { id: "equipment", name: "Equipment", icon: "fa-screwdriver-wrench", color: "#06b6d4" },
  { id: "maintenance", name: "Maintenance", icon: "fa-gears", color: "#64748b" },
  { id: "electricity", name: "Electricity", icon: "fa-bolt", color: "#eab308" },
  { id: "rent", name: "Rent", icon: "fa-building", color: "#ec4899" },
  { id: "medical", name: "Medical", icon: "fa-kit-medical", color: "#ef4444" },
  { id: "worker-advances", name: "Worker Advances", icon: "fa-hand-holding-dollar", color: "#10b981" },
  { id: "other-expenses", name: "Other Expenses", icon: "fa-receipt", color: "#6366f1" }
];

export const DEFAULT_SETTINGS = {
  companyName: "Workers Management System",
  tagline: "Workforce, Payroll & Financial Control",
  phone: "",
  email: "",
  address: "",
  gstNumber: "",
  currencySymbol: "₹",
  standardWorkHours: 8,
  defaultOvertimeMultiplier: 1.25,
  logoUrl: ""
};

// ============================================================================
// Formatting, Date & Security Helpers
// ============================================================================
export function escapeHtml(str) {
  if (str === null || str === undefined) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function round2(val) {
  const num = Number(val) || 0;
  return Math.round((num + Number.EPSILON) * 100) / 100;
}

export function formatINR(amount, includeDecimals = true) {
  const num = Number(amount) || 0;
  const isWhole = Math.abs(num - Math.round(num)) < 0.005;
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: includeDecimals && !isWhole ? 2 : 0,
    maximumFractionDigits: includeDecimals ? 2 : 0
  }).format(num);
}

export function toISODate(dateInput = new Date()) {
  if (!dateInput) return "";
  if (typeof dateInput === "string" && /^\d{4}-\d{2}-\d{2}$/.test(dateInput)) {
    return dateInput;
  }
  let d;
  if (dateInput?.toDate) {
    d = dateInput.toDate();
  } else {
    d = new Date(dateInput);
  }
  if (Number.isNaN(d.getTime())) return "";
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

export function formatDateIN(dateInput) {
  if (!dateInput) return "-";
  if (typeof dateInput === "string" && /^\d{4}-\d{2}-\d{2}$/.test(dateInput)) {
    const [y, m, d] = dateInput.split("-");
    return `${d}-${m}-${y}`;
  }
  let d;
  if (dateInput?.toDate) {
    d = dateInput.toDate();
  } else {
    d = new Date(dateInput);
  }
  if (Number.isNaN(d.getTime())) return String(dateInput);
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const yyyy = d.getFullYear();
  return `${dd}-${mm}-${yyyy}`;
}

export function formatDateTimeIN(dateInput) {
  if (!dateInput) return "-";
  const d = dateInput?.toDate ? dateInput.toDate() : new Date(dateInput);
  if (Number.isNaN(d.getTime())) return "-";
  const datePart = formatDateIN(d);
  const timePart = d.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" });
  return `${datePart} ${timePart}`;
}

export function getCurrentMonthISO() {
  const now = new Date();
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  return `${yyyy}-${mm}`;
}

export function getMonthLabel(monthISO) {
  if (!monthISO || !/^\d{4}-\d{2}$/.test(monthISO)) return monthISO || "";
  const [y, m] = monthISO.split("-").map(Number);
  const d = new Date(y, m - 1, 1);
  return d.toLocaleDateString("en-IN", { month: "short", year: "numeric" });
}

export function getMonthDateRange(monthISO) {
  const [y, m] = monthISO.split("-").map(Number);
  const lastDay = new Date(y, m, 0).getDate();
  const mm = String(m).padStart(2, "0");
  return {
    start: `${y}-${mm}-01`,
    end: `${y}-${mm}-${String(lastDay).padStart(2, "0")}`
  };
}

export function getLastNMonths(n = 6) {
  const months = [];
  const now = new Date();
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    months.push(`${yyyy}-${mm}`);
  }
  return months;
}

export function generateCode(prefix = "REF") {
  const now = new Date();
  const datePart = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}${String(now.getDate()).padStart(2, "0")}`;
  const rand = Math.floor(1000 + Math.random() * 9000);
  return `${prefix}-${datePart}-${rand}`;
}

export function getErrorMessage(err) {
  const code = err?.code || "";
  const map = {
    "auth/invalid-credential": "Invalid email or password. Please try again.",
    "auth/user-not-found": "No admin account found with that email.",
    "auth/wrong-password": "Incorrect password. Please try again.",
    "auth/too-many-requests": "Too many failed attempts. Please wait a few minutes.",
    "auth/network-request-failed": "Network error. Check your internet connection.",
    "auth/weak-password": "Password must be at least 6 characters long.",
    "auth/expired-action-code": "Password reset link has expired. Request a new one.",
    "auth/invalid-action-code": "Password reset link is invalid or already used.",
    "permission-denied": "Firebase permission denied. Check Firestore Security Rules and admin account.",
    "unavailable": "Firestore service is temporarily unavailable."
  };
  return map[code] || err?.message || "An unexpected error occurred.";
}

// ============================================================================
// UI Feedback Utilities (Toasts, Confirm Dialog, Loaders, Modals)
// ============================================================================
function ensureToastContainer() {
  let container = document.getElementById("toast-container");
  if (!container) {
    container = document.createElement("div");
    container.id = "toast-container";
    container.className = "toast-container";
    document.body.appendChild(container);
  }
  return container;
}

export function showToast(message, type = "info", title = "") {
  const container = ensureToastContainer();
  const icons = {
    success: "fa-circle-check",
    error: "fa-circle-exclamation",
    warning: "fa-triangle-exclamation",
    info: "fa-circle-info"
  };
  const titles = {
    success: "Success",
    error: "Error",
    warning: "Warning",
    info: "Notice"
  };
  const toast = document.createElement("div");
  toast.className = `toast toast-${type}`;
  toast.innerHTML = `
    <i class="fa-solid ${icons[type] || icons.info} toast-icon"></i>
    <div class="toast-content">
      <div class="toast-title">${escapeHtml(title || titles[type] || "Notice")}</div>
      <div class="toast-message">${escapeHtml(message)}</div>
    </div>
  `;
  container.appendChild(toast);
  setTimeout(() => {
    toast.style.opacity = "0";
    toast.style.transform = "translateX(20px)";
    toast.style.transition = "all 0.2s ease";
    setTimeout(() => toast.remove(), 220);
  }, 4200);
}

export function showLoader(text = "Loading...") {
  let loader = document.getElementById("global-loader");
  if (!loader) {
    loader = document.createElement("div");
    loader.id = "global-loader";
    loader.className = "global-loader";
    loader.innerHTML = `
      <div class="spinner"></div>
      <p id="global-loader-text" class="fw-600"></p>
    `;
    document.body.appendChild(loader);
  }
  const textEl = document.getElementById("global-loader-text");
  if (textEl) textEl.textContent = text;
  loader.classList.add("active");
}

export function hideLoader() {
  const loader = document.getElementById("global-loader");
  if (loader) loader.classList.remove("active");
}

export function openModal(modalId) {
  const el = document.getElementById(modalId);
  if (el) el.classList.add("open");
}

export function closeModal(modalId) {
  const el = document.getElementById(modalId);
  if (el) el.classList.remove("open");
}

export function showConfirm({
  title = "Confirm Action",
  message = "Are you sure you want to proceed?",
  confirmText = "Confirm",
  cancelText = "Cancel",
  danger = false
} = {}) {
  return new Promise((resolve) => {
    let modal = document.getElementById("wms-confirm-modal");
    if (!modal) {
      modal = document.createElement("div");
      modal.id = "wms-confirm-modal";
      modal.className = "modal-backdrop";
      modal.innerHTML = `
        <div class="modal-dialog modal-sm">
          <div class="modal-header">
            <h3 class="modal-title" id="wms-confirm-title"></h3>
            <button type="button" class="modal-close" id="wms-confirm-x"><i class="fa-solid fa-xmark"></i></button>
          </div>
          <div class="modal-body">
            <p id="wms-confirm-msg" class="text-secondary"></p>
          </div>
          <div class="modal-footer">
            <button type="button" class="btn btn-outline" id="wms-confirm-cancel"></button>
            <button type="button" class="btn" id="wms-confirm-ok"></button>
          </div>
        </div>
      `;
      document.body.appendChild(modal);
    }

    document.getElementById("wms-confirm-title").innerHTML =
      `<i class="fa-solid ${danger ? "fa-triangle-exclamation text-danger" : "fa-circle-question text-blue"}"></i> ${escapeHtml(title)}`;
    document.getElementById("wms-confirm-msg").textContent = message;
    const cancelBtn = document.getElementById("wms-confirm-cancel");
    const okBtn = document.getElementById("wms-confirm-ok");
    const xBtn = document.getElementById("wms-confirm-x");
    cancelBtn.textContent = cancelText;
    okBtn.textContent = confirmText;
    okBtn.className = `btn ${danger ? "btn-danger" : "btn-primary"}`;

    const cleanup = (result) => {
      modal.classList.remove("open");
      cancelBtn.onclick = null;
      okBtn.onclick = null;
      xBtn.onclick = null;
      resolve(result);
    };

    cancelBtn.onclick = () => cleanup(false);
    xBtn.onclick = () => cleanup(false);
    okBtn.onclick = () => cleanup(true);
    modal.classList.add("open");
  });
}

// ============================================================================
// Firestore Shared Operations (Settings, Categories, Audit Logs)
// ============================================================================
export async function getCompanySettings() {
  if (!isFirebaseConfigured()) return { ...DEFAULT_SETTINGS };
  try {
    const snap = await getDoc(doc(db, "companySettings", "main"));
    if (snap.exists()) {
      return { ...DEFAULT_SETTINGS, ...snap.data() };
    }
    return { ...DEFAULT_SETTINGS };
  } catch (err) {
    console.warn("Could not load companySettings:", err);
    return { ...DEFAULT_SETTINGS };
  }
}

export async function ensureDefaultCategories() {
  if (!isFirebaseConfigured()) return DEFAULT_EXPENSE_CATEGORIES;
  try {
    const snap = await getDocs(collection(db, "expenseCategories"));
    if (!snap.empty) {
      return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    }
    const batch = writeBatch(db);
    DEFAULT_EXPENSE_CATEGORIES.forEach((cat) => {
      batch.set(doc(db, "expenseCategories", cat.id), {
        name: cat.name,
        icon: cat.icon,
        color: cat.color,
        isDefault: true,
        createdAt: serverTimestamp()
      });
    });
    await batch.commit();
    return DEFAULT_EXPENSE_CATEGORIES;
  } catch (err) {
    console.warn("Could not ensure categories:", err);
    return DEFAULT_EXPENSE_CATEGORIES;
  }
}

export async function logActivity({ action, module, entityId = "", description = "", amount = null, performedBy = "" }) {
  if (!isFirebaseConfigured()) return;
  try {
    const email = performedBy || auth.currentUser?.email || "admin";
    await addDoc(collection(db, "activityLogs"), {
      action,
      module,
      entityId,
      description,
      amount: amount !== null && amount !== undefined ? Number(amount) : null,
      performedBy: email,
      timestamp: serverTimestamp()
    });
  } catch (err) {
    console.warn("Activity log write failed:", err);
  }
}

export async function fetchCollection(name) {
  const snap = await getDocs(collection(db, name));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

// ============================================================================
// Attendance & Automatic Wage Calculation Engine
// ============================================================================
export function calculateAttendanceHours(status, checkIn, checkOut, standardWorkHours = 8) {
  if (status === "Absent" || status === "Leave") {
    return { totalHours: 0, regularHours: 0, overtimeHours: 0 };
  }
  if (!checkIn || !checkOut) {
    if (status === "Half-Day") {
      const half = round2(standardWorkHours / 2);
      return { totalHours: half, regularHours: half, overtimeHours: 0 };
    }
    return { totalHours: standardWorkHours, regularHours: standardWorkHours, overtimeHours: 0 };
  }
  const [inH, inM] = checkIn.split(":").map(Number);
  const [outH, outM] = checkOut.split(":").map(Number);
  if (Number.isNaN(inH) || Number.isNaN(outH)) {
    return { totalHours: standardWorkHours, regularHours: standardWorkHours, overtimeHours: 0 };
  }
  let diffMins = (outH * 60 + outM) - (inH * 60 + inM);
  if (diffMins < 0) diffMins += 24 * 60;
  const totalHours = round2(Math.max(0, diffMins / 60));
  const regularCap = status === "Half-Day" ? round2(standardWorkHours / 2) : standardWorkHours;
  const regularHours = round2(Math.min(totalHours, regularCap));
  const overtimeHours = round2(Math.max(0, totalHours - regularCap));
  return { totalHours, regularHours, overtimeHours };
}

function inDateRange(dateStr, startDate, endDate) {
  if (!dateStr) return false;
  if (startDate && dateStr < startDate) return false;
  if (endDate && dateStr > endDate) return false;
  return true;
}

/**
 * Computes consistent worker-level and aggregate wage, payment, advance, and cost summaries.
 * Formulas:
 * - Daily Worker: Basic = presentDays * dailyWage + halfDays * (dailyWage / 2)
 * - Hourly Worker: Basic = regularHours * hourlyWage
 * - Overtime = overtimeHours * overtimeRate
 * - Total Earned Wages = Basic + Overtime + Allowances + Adjustments - Deductions
 * - Pending Balance = Total Earned Wages - Payments Allocated to Wages
 * - Total Worker Cost = Basic + Overtime + Allowances
 */
export function computeWorkerFinancials({
  workers = [],
  attendance = [],
  allowances = [],
  deductions = [],
  wageRecords = [],
  payments = [],
  advances = [],
  startDate = "",
  endDate = "",
  standardWorkHours = 8
}) {
  const summaries = new Map();

  workers.forEach((w) => {
    const dailyWage = Number(w.dailyWage) || 0;
    const hourlyWage = Number(w.hourlyWage) || round2(dailyWage / standardWorkHours);
    const overtimeRate = Number(w.overtimeRate) || hourlyWage || round2(dailyWage / standardWorkHours);

    summaries.set(w.id, {
      workerDocId: w.id,
      workerId: w.workerId || w.id,
      fullName: w.fullName || "Unknown",
      jobRole: w.jobRole || "-",
      mobile: w.mobile || "-",
      paymentType: w.paymentType || "Daily",
      status: w.status || "Active",
      dailyWage,
      hourlyWage,
      overtimeRate,
      presentDays: 0,
      absentDays: 0,
      halfDays: 0,
      leaveDays: 0,
      totalHours: 0,
      regularHours: 0,
      overtimeHours: 0,
      basicWages: 0,
      overtimeWages: 0,
      allowancesTotal: 0,
      deductionsTotal: 0,
      adjustmentsTotal: 0,
      totalEarnedWages: 0,
      totalPayments: 0,
      paymentsAllocatedToWages: 0,
      pendingBalance: 0,
      advancesGiven: 0,
      advancesRecovered: 0,
      pendingAdvances: 0,
      totalWorkerCost: 0
    });
  });

  // 1. Attendance aggregation
  attendance.forEach((rec) => {
    if (!inDateRange(rec.date, startDate, endDate)) return;
    const item = summaries.get(rec.workerDocId);
    if (!item) return;

    if (rec.status === "Present") item.presentDays += 1;
    else if (rec.status === "Absent") item.absentDays += 1;
    else if (rec.status === "Half-Day") item.halfDays += 1;
    else if (rec.status === "Leave") item.leaveDays += 1;

    item.totalHours = round2(item.totalHours + (Number(rec.totalHours) || 0));
    item.regularHours = round2(item.regularHours + (Number(rec.regularHours) || 0));
    item.overtimeHours = round2(item.overtimeHours + (Number(rec.overtimeHours) || 0));
  });

  // 2. Allowances
  allowances.forEach((al) => {
    const refDate = al.date || (al.month ? `${al.month}-01` : "");
    if ((startDate || endDate) && !inDateRange(refDate, startDate, endDate)) return;
    const item = summaries.get(al.workerDocId);
    if (item) item.allowancesTotal = round2(item.allowancesTotal + (Number(al.amount) || 0));
  });

  // 3. Deductions
  deductions.forEach((ded) => {
    const refDate = ded.date || (ded.month ? `${ded.month}-01` : "");
    if ((startDate || endDate) && !inDateRange(refDate, startDate, endDate)) return;
    const item = summaries.get(ded.workerDocId);
    if (item) item.deductionsTotal = round2(item.deductionsTotal + (Number(ded.amount) || 0));
  });

  // 4. Wage adjustments in wageRecords
  wageRecords.forEach((wr) => {
    if (wr.entryType !== "adjustment") return;
    const refDate = wr.date || (wr.month ? `${wr.month}-01` : "");
    if ((startDate || endDate) && !inDateRange(refDate, startDate, endDate)) return;
    const item = summaries.get(wr.workerDocId);
    if (!item) return;
    const amt = Number(wr.amount) || 0;
    const signed = wr.adjustmentType === "Debit" ? -Math.abs(amt) : Math.abs(amt);
    item.adjustmentsTotal = round2(item.adjustmentsTotal + signed);
  });

  // 5. Payments
  payments.forEach((pay) => {
    if ((startDate || endDate) && !inDateRange(pay.paymentDate, startDate, endDate)) return;
    const item = summaries.get(pay.workerDocId);
    if (!item) return;
    const amt = Number(pay.amount) || 0;
    item.totalPayments = round2(item.totalPayments + amt);
    if (pay.allocatedToWages !== false) {
      item.paymentsAllocatedToWages = round2(item.paymentsAllocatedToWages + amt);
    }
  });

  // 6. Advances (kept separately identifiable to prevent double counting)
  advances.forEach((adv) => {
    if ((startDate || endDate) && !inDateRange(adv.advanceDate, startDate, endDate)) return;
    const item = summaries.get(adv.workerDocId);
    if (!item) return;
    const amt = Number(adv.amount) || 0;
    const rec = Number(adv.recoveredAmount) || 0;
    item.advancesGiven = round2(item.advancesGiven + amt);
    item.advancesRecovered = round2(item.advancesRecovered + rec);
    item.pendingAdvances = round2(Math.max(0, item.advancesGiven - item.advancesRecovered));
  });

  // 7. Final Wage & Balance Calculation per worker
  const totals = {
    totalBasicWages: 0,
    totalOvertimeWages: 0,
    totalAllowances: 0,
    totalDeductions: 0,
    totalAdjustments: 0,
    totalEarnedWages: 0,
    totalPayments: 0,
    totalPaymentsAllocated: 0,
    totalPendingBalance: 0,
    totalAdvancesGiven: 0,
    totalAdvancesRecovered: 0,
    totalPendingAdvances: 0,
    totalWorkerCost: 0,
    totalWorkingHours: 0,
    totalOvertimeHours: 0
  };

  const list = Array.from(summaries.values()).map((item) => {
    if (item.paymentType === "Hourly") {
      item.basicWages = round2(item.regularHours * item.hourlyWage);
    } else {
      item.basicWages = round2((item.presentDays * item.dailyWage) + (item.halfDays * (item.dailyWage / 2)));
    }
    item.overtimeWages = round2(item.overtimeHours * item.overtimeRate);
    item.totalWorkerCost = round2(item.basicWages + item.overtimeWages + item.allowancesTotal);
    item.totalEarnedWages = round2(
      item.basicWages + item.overtimeWages + item.allowancesTotal + item.adjustmentsTotal - item.deductionsTotal
    );
    item.pendingBalance = round2(item.totalEarnedWages - item.paymentsAllocatedToWages);

    totals.totalBasicWages = round2(totals.totalBasicWages + item.basicWages);
    totals.totalOvertimeWages = round2(totals.totalOvertimeWages + item.overtimeWages);
    totals.totalAllowances = round2(totals.totalAllowances + item.allowancesTotal);
    totals.totalDeductions = round2(totals.totalDeductions + item.deductionsTotal);
    totals.totalAdjustments = round2(totals.totalAdjustments + item.adjustmentsTotal);
    totals.totalEarnedWages = round2(totals.totalEarnedWages + item.totalEarnedWages);
    totals.totalPayments = round2(totals.totalPayments + item.totalPayments);
    totals.totalPaymentsAllocated = round2(totals.totalPaymentsAllocated + item.paymentsAllocatedToWages);
    totals.totalPendingBalance = round2(totals.totalPendingBalance + item.pendingBalance);
    totals.totalAdvancesGiven = round2(totals.totalAdvancesGiven + item.advancesGiven);
    totals.totalAdvancesRecovered = round2(totals.totalAdvancesRecovered + item.advancesRecovered);
    totals.totalPendingAdvances = round2(totals.totalPendingAdvances + item.pendingAdvances);
    totals.totalWorkerCost = round2(totals.totalWorkerCost + item.totalWorkerCost);
    totals.totalWorkingHours = round2(totals.totalWorkingHours + item.totalHours);
    totals.totalOvertimeHours = round2(totals.totalOvertimeHours + item.overtimeHours);

    return item;
  });

  return { workerSummaries: list, byWorker: summaries, totals };
}
