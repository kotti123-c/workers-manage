# Workers Management System

A complete, real-time workforce, payroll, attendance, advance, expense, and financial analytics web application built with **HTML5**, **CSS3**, **Vanilla JavaScript (ES6+ Modules)**, **Chart.js**, **jsPDF**, **SheetJS**, and **Firebase** (Authentication, Cloud Firestore, Storage, and Hosting).

---

## Key Features

- **Secure Admin Authentication**: Email/password sign-in, forgot password, password reset, route protection, and role verification via `admins` collection.
- **Real-Time Dashboard**: Live KPI cards and 7 Chart.js analytics charts calculated directly from Firestore records.
- **Worker Management**: Auto-generated Worker IDs (`WRK-0001`), Daily/Hourly pay types, Active/Inactive status, search & filters, and individual profile modal.
- **Attendance Management**: Individual & Bulk attendance marking, automatic Regular & Overtime hour calculation, duplicate prevention (`workerDocId_YYYY-MM-DD`), editable saved records, and Attendance History.
- **Automatic Wage Calculation**: Daily, Hourly, Half-Day, Overtime, Allowances, Deductions, and Authorized Wage Adjustments with full audit history.
- **Worker Payments**: Individual & Bulk worker payouts (Cash, UPI, Bank Transfer), Full/Partial payments, duplicate transaction reference checks, and downloadable **PDF Payment Receipts**.
- **Advances Management**: Tracked separately from wage payments to prevent double counting, with transactional partial/full recovery (`runTransaction`).
- **Expense Management**: 10 default categories + custom categories, bill/receipt uploads to **Firebase Storage**, and live totals.
- **Financial Analysis**: Daily, Weekly, Monthly, and Yearly expense snapshots, Worker Cost (`Basic + Overtime + Allowances`), Total Business Expenditure (`Worker Cost + Operational Expenses`), and category/worker breakdowns.
- **Reports & Individual Worker Reports**: 9 system reports + individual worker reports with **PDF**, **Excel (.xlsx)**, **CSV**, and **Print** exports.
- **Settings & Audit Logs**: Company details, logo upload, standard work hours, monthly budget target, admin password change, and append-only `activityLogs`.
- **Light & Dark Mode**: Responsive Dark Navy, White, and Blue theme across desktop and mobile.

---

## Project Structure

```text
workers-management-system/
├── index.html
├── login.html
├── dashboard.html
├── workers.html
├── attendance.html
├── wages.html
├── payments.html
├── advances.html
├── expenses.html
├── analysis.html
├── reports.html
├── settings.html
├── css/
│   ├── style.css
│   ├── dashboard.css
│   └── responsive.css
├── js/
│   ├── firebase-config.js
│   ├── auth.js
│   ├── dashboard.js
│   ├── workers.js
│   ├── attendance.js
│   ├── wages.js
│   ├── payments.js
│   ├── advances.js
│   ├── expenses.js
│   ├── analysis.js
│   ├── reports.js
│   └── settings.js
├── assets/
│   ├── images/
│   └── icons/
├── firebase.json
├── firestore.rules
├── firestore.indexes.json
├── storage.rules
└── README.md
```

---

## Firebase Plan Guide (Spark Free Plan vs Blaze Paid Plan)

### Included on Firebase **Spark (Free)** Plan
- **Firebase Authentication**: Email/Password sign-in, password reset emails, session persistence.
- **Cloud Firestore**: Database storage, real-time `onSnapshot` listeners, composite indexes, batched writes, and transactions (up to generous free daily quotas: 50K reads, 20K writes, 20K deletes/day, 1 GiB storage).
- **Firebase Hosting**: Free SSL, global CDN, `*.web.app` / `*.firebaseapp.com` URL (10 GB storage, 360 MB/day transfer).
- **Client-Side PDF/Excel/CSV Generation**: Generated directly in the browser using `jsPDF` and `SheetJS` at zero server cost.

### Features Requiring **Blaze (Pay-as-you-go)** Plan
- **Firebase Storage** (Note: Since October 2024, enabling *new* default Cloud Storage buckets in Firebase requires upgrading the project to the **Blaze** plan, though it still includes a free tier of 5 GB storage and 1 GB/day downloads before any billing occurs. Without Storage/Blaze, all Firestore & Auth features work 100%, and you can skip uploading receipt images/logos or upgrade to Blaze with a ₹0–₹100 budget alert).
- **Cloud Functions / Scheduled Server Emails** (not required by this app, as all calculations and PDFs run client-side).

---

## Step-by-Step Firebase Setup & Deployment

### Step 1: Create a Firebase Project
1. Go to the [Firebase Console](https://console.firebase.google.com/).
2. Click **Create a project** (or **Add project**), enter a name (e.g., `workers-management-system`), and complete creation.

### Step 2: Register a Web Application
1. On the Project Overview page, click the **Web (`</>`)** icon.
2. Enter an app nickname (e.g., `WMS Web App`), optionally check **Also set up Firebase Hosting**, and click **Register app**.
3. Copy the `firebaseConfig` object displayed.

### Step 3: Enable Firebase Authentication
1. In the left sidebar, go to **Build > Authentication** and click **Get started**.
2. Under **Sign-in method**, enable **Email/Password** and click **Save**.
3. Go to the **Users** tab and click **Add user** to create your Admin login email and password.

### Step 4: Enable Cloud Firestore
1. Go to **Build > Firestore Database** and click **Create database**.
2. Choose **Production mode** and select your closest region (e.g., `asia-south1` Mumbai for India).

### Step 5: Enable Firebase Storage (For Expense Receipts & Company Logo)
1. Go to **Build > Storage** and click **Get started**.
2. Note: If prompted to upgrade to the **Blaze** plan to create the Storage bucket, follow the prompt (Firebase provides a free monthly quota inside Blaze; set a billing budget alert for safety).

### Step 6: Connect Firebase Configuration to the Website
Open `js/firebase-config.js` and replace the placeholder values inside `firebaseConfig`:

```javascript
export const firebaseConfig = {
  apiKey: "AIzaSy...",
  authDomain: "your-project-id.firebaseapp.com",
  projectId: "your-project-id",
  storageBucket: "your-project-id.appspot.com",
  messagingSenderId: "1234567890",
  appId: "1:1234567890:web:abcdef123456"
};
```

### Step 7: Configure Security Rules & Indexes
Either paste the contents of `firestore.rules`, `firestore.indexes.json`, and `storage.rules` directly in the Firebase Console **Rules** / **Indexes** tabs, OR deploy them with Firebase CLI (Step 9).

> **Important Security Note:** The provided `firestore.rules` allows an authenticated Firebase user to create their own `admins/{uid}` document on first login. For strict multi-user lockdown in production, pre-create your admin document in `admins/{uid}` with `{ uid, email, role: "admin" }` and change `allow create` in `firestore.rules` to `allow create: if isAdmin();`.

### Step 8: Test Locally
Because this app uses ES6 JavaScript modules (`type="module"`), serve it over a local HTTP server rather than opening `file://` directly:

- Using VS Code **Live Server** extension on `index.html`, **OR**
- Using Python:
  ```bash
  cd workers-management-system
  python -m http.server 5500
  ```
  Then open `http://localhost:5500` in your browser.

**Module Testing Checklist:**
1. Sign in on `login.html` and verify redirect to `dashboard.html`.
2. Add 2–3 workers in `workers.html` (test both Daily and Hourly types).
3. Mark Bulk Attendance and Individual Attendance in `attendance.html`, verify overtime calculation and duplicate prevention, and edit a saved record.
4. Check `wages.html` to verify automatic calculation, add an allowance, deduction, and wage adjustment with reason.
5. Record a single payment and bulk payment in `payments.html`, and download a **PDF Payment Receipt**.
6. Issue and partially recover an advance in `advances.html`.
7. Add an expense with a receipt upload in `expenses.html`.
8. Verify totals and formulas in `analysis.html`, export PDF/Excel/CSV in `reports.html`, and update company settings in `settings.html`.

### Step 9: Deploy Using Firebase Hosting
1. Install Firebase CLI globally (requires Node.js on your local machine for CLI deployment only):
   ```bash
   npm install -g firebase-tools
   ```
2. Log in and select your project inside `workers-management-system/`:
   ```bash
   cd workers-management-system
   firebase login
   firebase use --add
   ```
3. Deploy Hosting, Firestore Rules, Firestore Indexes, and Storage Rules:
   ```bash
   firebase deploy
   ```
   *(If you have not enabled Firebase Storage on the Spark plan, deploy without storage rules using `firebase deploy --only hosting,firestore`.)*

4. Once deployment finishes, Firebase CLI prints your live Hosting URL:
   `https://<your-project-id>.web.app`
