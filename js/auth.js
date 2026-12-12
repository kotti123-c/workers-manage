// ============================================================================
// Workers Management System - Authentication, Route Guard & Layout Shell
// ============================================================================

import {
  auth,
  db,
  isFirebaseConfigured,
  signInWithEmailAndPassword,
  sendPasswordResetEmail,
  verifyPasswordResetCode,
  confirmPasswordReset,
  signOut,
  onAuthStateChanged,
  doc,
  getDoc,
  setDoc,
  serverTimestamp,
  getCompanySettings,
  logActivity,
  showToast,
  showConfirm,
  showLoader,
  hideLoader,
  getErrorMessage,
  escapeHtml
} from "./firebase-config.js";

// ============================================================================
// Theme Management (Light / Dark Mode)
// ============================================================================
export function initTheme() {
  const saved = localStorage.getItem("wms_theme") || "light";
  document.documentElement.setAttribute("data-theme", saved);
  updateThemeIcon(saved);
}

export function toggleTheme() {
  const current = document.documentElement.getAttribute("data-theme") || "light";
  const next = current === "dark" ? "light" : "dark";
  document.documentElement.setAttribute("data-theme", next);
  localStorage.setItem("wms_theme", next);
  updateThemeIcon(next);
  window.dispatchEvent(new CustomEvent("wms-theme-changed", { detail: next }));
}

function updateThemeIcon(theme) {
  const icon = document.getElementById("theme-toggle-icon");
  if (icon) {
    icon.className = theme === "dark" ? "fa-solid fa-sun" : "fa-solid fa-moon";
  }
}

// ============================================================================
// Sidebar & Topbar Shell (12 Required Menu Items)
// ============================================================================
const NAV_ITEMS = [
  { id: "dashboard", label: "Dashboard", icon: "fa-gauge-high", href: "dashboard.html", section: "Overview" },
  { id: "workers", label: "Manage Workers", icon: "fa-users", href: "workers.html", section: "Workforce" },
  { id: "attendance", label: "Attendance", icon: "fa-calendar-check", href: "attendance.html" },
  { id: "wages", label: "Wage Management", icon: "fa-calculator", href: "wages.html", section: "Payroll & Finance" },
  { id: "payments", label: "Worker Payments", icon: "fa-money-bill-wave", href: "payments.html" },
  { id: "advances", label: "Advances", icon: "fa-hand-holding-dollar", href: "advances.html" },
  { id: "expenses", label: "Expenses", icon: "fa-receipt", href: "expenses.html" },
  { id: "analysis", label: "Financial Analysis", icon: "fa-chart-line", href: "analysis.html", section: "Insights" },
  { id: "worker-reports", label: "Worker Reports", icon: "fa-id-card", href: "reports.html?tab=worker" },
  { id: "reports", label: "All Reports", icon: "fa-file-export", href: "reports.html" },
  { id: "settings", label: "Settings", icon: "fa-gear", href: "settings.html", section: "System" }
];

function renderShell({ activeNav, title, subtitle, user, settings }) {
  const sidebarEl = document.getElementById("app-sidebar");
  const topbarEl = document.getElementById("app-topbar");
  const overlayEl = document.getElementById("sidebar-overlay");

  const brandLogo = settings?.logoUrl || "assets/icons/logo.svg";
  const companyName = settings?.companyName || "Workers Management";

  if (sidebarEl) {
    let navHtml = "";
    NAV_ITEMS.forEach((item) => {
      if (item.section) {
        navHtml += `<div class="sidebar-section-label">${escapeHtml(item.section)}</div>`;
      }
      const isActive = activeNav === item.id ? "active" : "";
      navHtml += `
        <a href="${item.href}" class="nav-link ${isActive}">
          <i class="fa-solid ${item.icon}"></i>
          <span>${escapeHtml(item.label)}</span>
        </a>
      `;
    });

    sidebarEl.innerHTML = `
      <div class="sidebar-header">
        <a href="dashboard.html" class="sidebar-brand">
          <img src="${escapeHtml(brandLogo)}" alt="Logo" onerror="this.src='assets/icons/logo.svg'">
          <div class="sidebar-brand-text">
            <span>${escapeHtml(companyName)}</span>
            <small>Admin Portal</small>
          </div>
        </a>
        <button type="button" class="sidebar-close-btn" id="sidebar-close-btn" aria-label="Close menu">
          <i class="fa-solid fa-xmark"></i>
        </button>
      </div>
      <nav class="sidebar-nav">${navHtml}</nav>
      <div class="sidebar-footer">
        <button type="button" class="nav-link nav-link-logout" id="sidebar-logout-btn">
          <i class="fa-solid fa-right-from-bracket"></i>
          <span>Logout</span>
        </button>
      </div>
    `;
  }

  const adminEmail = user?.email || "admin@company.com";
  const initial = adminEmail.charAt(0).toUpperCase();

  if (topbarEl) {
    topbarEl.innerHTML = `
      <div class="topbar-left">
        <button type="button" class="menu-toggle-btn" id="menu-toggle-btn" aria-label="Toggle Menu">
          <i class="fa-solid fa-bars"></i>
        </button>
        <div class="page-title-wrap">
          <h1>${escapeHtml(title)}</h1>
          <p>${escapeHtml(subtitle || companyName)}</p>
        </div>
      </div>
      <div class="topbar-right">
        <button type="button" class="theme-toggle-btn" id="theme-toggle-btn" title="Toggle Light / Dark Mode">
          <i id="theme-toggle-icon" class="fa-solid fa-moon"></i>
        </button>
        <div class="admin-pill">
          <div class="admin-avatar">${escapeHtml(initial)}</div>
          <div class="admin-info">
            <strong>Admin</strong>
            <span>${escapeHtml(adminEmail)}</span>
          </div>
        </div>
      </div>
    `;
  }

  initTheme();

  // Wire shell interactive events
  const toggleBtn = document.getElementById("menu-toggle-btn");
  const closeBtn = document.getElementById("sidebar-close-btn");
  const themeBtn = document.getElementById("theme-toggle-btn");
  const logoutBtn = document.getElementById("sidebar-logout-btn");

  const closeSidebar = () => {
    sidebarEl?.classList.remove("open");
    overlayEl?.classList.remove("open");
  };

  toggleBtn?.addEventListener("click", () => {
    sidebarEl?.classList.toggle("open");
    overlayEl?.classList.toggle("open");
  });
  closeBtn?.addEventListener("click", closeSidebar);
  overlayEl?.addEventListener("click", closeSidebar);
  themeBtn?.addEventListener("click", toggleTheme);

  logoutBtn?.addEventListener("click", async () => {
    const confirmed = await showConfirm({
      title: "Sign Out",
      message: "Are you sure you want to log out of the Admin Portal?",
      confirmText: "Logout",
      danger: true
    });
    if (!confirmed) return;
    try {
      showLoader("Signing out...");
      await logActivity({
        action: "LOGOUT",
        module: "Authentication",
        description: `Admin ${adminEmail} signed out.`
      });
      await signOut(auth);
      window.location.href = "login.html";
    } catch (err) {
      hideLoader();
      showToast(getErrorMessage(err), "error");
    }
  });
}

// ============================================================================
// Admin Verification & Protected Page Guard
// ============================================================================
async function ensureAdminRecord(user) {
  const adminRef = doc(db, "admins", user.uid);
  const snap = await getDoc(adminRef);
  if (snap.exists()) {
    const data = snap.data();
    await setDoc(adminRef, { lastLoginAt: serverTimestamp() }, { merge: true });
    return data;
  }
  // Register authenticated Firebase user in admins collection on first login
  const profile = {
    uid: user.uid,
    email: user.email,
    name: user.displayName || "System Administrator",
    role: "admin",
    createdAt: serverTimestamp(),
    lastLoginAt: serverTimestamp()
  };
  await setDoc(adminRef, profile);
  return profile;
}

export function initProtectedPage({ activeNav, title, subtitle = "" }) {
  initTheme();
  return new Promise((resolve) => {
    if (!isFirebaseConfigured()) {
      renderShell({ activeNav, title, subtitle: "Firebase Not Configured", user: null, settings: null });
      const content = document.querySelector(".page-content");
      if (content) {
        const banner = document.createElement("div");
        banner.className = "alert-banner alert-warning";
        banner.innerHTML = `
          <i class="fa-solid fa-triangle-exclamation"></i>
          <div>
            <strong>Firebase Configuration Required:</strong> Update <code>js/firebase-config.js</code> with your Firebase project credentials, then sign in via <a href="login.html">login.html</a>.
          </div>
        `;
        content.prepend(banner);
      }
      resolve({ user: null, admin: null, settings: null, unconfigured: true });
      return;
    }

    showLoader("Verifying session...");
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      unsubscribe();
      if (!user) {
        hideLoader();
        window.location.replace("login.html");
        return;
      }
      try {
        const admin = await ensureAdminRecord(user);
        if (admin.role !== "admin") {
          await signOut(auth);
          hideLoader();
          window.location.replace("login.html?error=unauthorized");
          return;
        }
        const settings = await getCompanySettings();
        renderShell({ activeNav, title, subtitle, user, settings });
        hideLoader();
        resolve({ user, admin, settings, unconfigured: false });
      } catch (err) {
        hideLoader();
        showToast(getErrorMessage(err), "error");
        renderShell({ activeNav, title, subtitle, user, settings: null });
        resolve({ user, admin: null, settings: null, error: err });
      }
    });
  });
}

// ============================================================================
// Login, Forgot Password & Password Reset Page Logic (login.html)
// ============================================================================
export function initLoginPage() {
  initTheme();
  const loginForm = document.getElementById("login-form");
  const forgotForm = document.getElementById("forgot-form");
  const resetForm = document.getElementById("reset-form");
  const showForgotBtn = document.getElementById("show-forgot-btn");
  const backToLoginBtns = document.querySelectorAll(".back-to-login-btn");
  const configAlert = document.getElementById("firebase-config-alert");
  const authAlert = document.getElementById("auth-alert");
  const togglePwdBtn = document.getElementById("toggle-password-btn");

  const showAuthAlert = (msg, type = "danger") => {
    if (!authAlert) return;
    authAlert.className = `alert-banner alert-${type}`;
    authAlert.innerHTML = `<i class="fa-solid ${type === "success" ? "fa-circle-check" : "fa-circle-exclamation"}"></i><div>${escapeHtml(msg)}</div>`;
    authAlert.classList.remove("d-none");
  };

  const clearAuthAlert = () => authAlert?.classList.add("d-none");

  const switchView = (view) => {
    clearAuthAlert();
    loginForm?.classList.toggle("d-none", view !== "login");
    forgotForm?.classList.toggle("d-none", view !== "forgot");
    resetForm?.classList.toggle("d-none", view !== "reset");
  };

  if (!isFirebaseConfigured()) {
    configAlert?.classList.remove("d-none");
  } else {
    onAuthStateChanged(auth, (user) => {
      const params = new URLSearchParams(window.location.search);
      if (user && params.get("mode") !== "resetPassword") {
        window.location.replace("dashboard.html");
      }
    });
  }

  // Handle Firebase email reset link (?mode=resetPassword&oobCode=...)
  const params = new URLSearchParams(window.location.search);
  const mode = params.get("mode");
  const oobCode = params.get("oobCode");

  if (params.get("error") === "unauthorized") {
    showAuthAlert("Access denied. This account does not have admin privileges.", "danger");
  }

  if (mode === "resetPassword" && oobCode && isFirebaseConfigured()) {
    switchView("reset");
    verifyPasswordResetCode(auth, oobCode).catch((err) => {
      showAuthAlert(getErrorMessage(err), "danger");
    });
  }

  togglePwdBtn?.addEventListener("click", () => {
    const pwdInput = document.getElementById("login-password");
    const icon = togglePwdBtn.querySelector("i");
    if (!pwdInput) return;
    const isPwd = pwdInput.type === "password";
    pwdInput.type = isPwd ? "text" : "password";
    if (icon) icon.className = isPwd ? "fa-solid fa-eye-slash" : "fa-solid fa-eye";
  });

  showForgotBtn?.addEventListener("click", () => switchView("forgot"));
  backToLoginBtns.forEach((btn) => btn.addEventListener("click", () => switchView("login")));

  // Admin Login Submit
  loginForm?.addEventListener("submit", async (e) => {
    e.preventDefault();
    clearAuthAlert();
    if (!isFirebaseConfigured()) {
      showAuthAlert("Please configure js/firebase-config.js with your Firebase project credentials first.", "warning");
      return;
    }
    const email = document.getElementById("login-email").value.trim();
    const password = document.getElementById("login-password").value;
    if (!email || !password) {
      showAuthAlert("Please enter both email and password.");
      return;
    }
    try {
      showLoader("Authenticating admin...");
      const cred = await signInWithEmailAndPassword(auth, email, password);
      const admin = await ensureAdminRecord(cred.user);
      if (admin.role !== "admin") {
        await signOut(auth);
        hideLoader();
        showAuthAlert("This account is not authorized as an administrator.");
        return;
      }
      await logActivity({
        action: "LOGIN",
        module: "Authentication",
        description: `Admin ${email} logged in.`
      });
      window.location.href = "dashboard.html";
    } catch (err) {
      hideLoader();
      showAuthAlert(getErrorMessage(err), "danger");
    }
  });

  // Forgot Password Submit
  forgotForm?.addEventListener("submit", async (e) => {
    e.preventDefault();
    clearAuthAlert();
    if (!isFirebaseConfigured()) {
      showAuthAlert("Firebase is not configured yet.", "warning");
      return;
    }
    const email = document.getElementById("forgot-email").value.trim();
    if (!email) {
      showAuthAlert("Please enter your admin email address.");
      return;
    }
    try {
      showLoader("Sending reset link...");
      await sendPasswordResetEmail(auth, email);
      hideLoader();
      showAuthAlert(`Password reset email sent to ${email}. Check your inbox and spam folder.`, "success");
    } catch (err) {
      hideLoader();
      showAuthAlert(getErrorMessage(err), "danger");
    }
  });

  // Confirm Password Reset Submit
  resetForm?.addEventListener("submit", async (e) => {
    e.preventDefault();
    clearAuthAlert();
    const newPwd = document.getElementById("reset-new-password").value;
    const confirmPwd = document.getElementById("reset-confirm-password").value;
    if (newPwd.length < 6) {
      showAuthAlert("Password must be at least 6 characters long.");
      return;
    }
    if (newPwd !== confirmPwd) {
      showAuthAlert("Passwords do not match.");
      return;
    }
    try {
      showLoader("Updating password...");
      await confirmPasswordReset(auth, oobCode, newPwd);
      hideLoader();
      showAuthAlert("Your password has been reset. You can now sign in.", "success");
      setTimeout(() => switchView("login"), 1800);
    } catch (err) {
      hideLoader();
      showAuthAlert(getErrorMessage(err), "danger");
    }
  });
}
