# QR Attendance System - Quick Start Guide (5 Minutes)

## ⚡ Quick Setup

### Step 1: Generate QR Codes (1 minute)
```bash
cd c:\Project\inventory-system-SPAG
npm run generate:qr
```

**Output:**
- ✅ `public/qr-codes/attendance-start-qr.png`
- ✅ `public/qr-codes/attendance-end-qr.png`

---

### Step 2: Run Database Migration (2 minutes)

1. Open Supabase SQL Editor
2. Copy entire content from: `supabase/migrations/add_qr_technician_attendance.sql`
3. Paste and execute in SQL Editor
4. Wait for completion (should see green checkmark)

**Tables Created:**
- `technician_attendance_tracking` ✓
- `qr_scan_history` ✓
- Views and triggers ✓

---

### Step 3: Print QR Codes (1 minute)

1. Open: `public/qr-codes/attendance-start-qr.png`
2. Print at 4x4 inches (100 DPI)
3. Laminate for durability
4. Cut and place:
   - **START QR** → Office entry point
   - **END QR** → Office exit point

---

### Step 4: Update Router (1 minute)

In your `src/App.jsx` or routing file:

```jsx
import TechnicianAttendance from './pages/TechnicianAttendance.jsx';
import AttendanceDashboard from './pages/AttendanceDashboard.jsx';

// Add these routes:
<Route path="/technician-attendance" element={<TechnicianAttendance 
  technicianId="EMP001" 
  technicianName="Technician Name" 
  branch="HEAD_OFFICE"
/>} />

<Route path="/attendance-dashboard" element={<AttendanceDashboard userRole="admin" />} />
```

---

## 🎯 How It Works

### For Technicians:
1. **Visit:** `/technician-attendance`
2. **Click:** "📱 QR Scanner" tab
3. **Scan:** START QR code
   - Timer starts automatically ✓
   - Status shows "🟢 Currently Working"
4. **Work:** Timer counts up in real-time
5. **Scan:** END QR code
   - Timer stops automatically ✓
   - Duration calculated and displayed
   - Example: "9h 30m"

### For Admin/Managers:
1. **Visit:** `/attendance-dashboard`
2. **View:** 
   - 📈 Overview (summary cards)
   - 🟢 Currently Working (live technicians)
   - ✅ Completed (finished sessions)
   - 📅 Daily Report (by date)
3. **Filter:** By branch or technician name
4. **Export:** Any view to CSV

---

## 📊 Summary Cards on Dashboard

```
┌──────────────────┐  ┌──────────────────┐
│ 25 Technicians   │  │ 8 Currently 🟢   │
├──────────────────┤  ├──────────────────┤
│                  │  │ Live • Real-time │
└──────────────────┘  └──────────────────┘

┌──────────────────┐  ┌──────────────────┐
│ 12 Completed ✅  │  │ 95.5h Total      │
├──────────────────┤  ├──────────────────┤
│ Finished today   │  │ Hours worked     │
└──────────────────┘  └──────────────────┘
```

---

## 🔒 Security Built-in

✓ Cannot scan START twice per day
✓ Cannot scan END before START
✓ Cannot have multiple active sessions
✓ Automatic duration calculation
✓ Audit trail (QR scan history)

---

## 📱 Mobile Testing

### On Your Phone:
1. Open: `http://localhost:5173/technician-attendance`
2. Tap "📱 QR Scanner"
3. Allow camera access when prompted
4. Point camera at QR code
5. Scanner automatically detects and processes

---

## 🐛 Quick Troubleshooting

| Issue | Solution |
|-------|----------|
| QR codes not generated | Run `npm run generate:qr` again |
| Database error | Check migration ran successfully in Supabase |
| Camera not working | Check browser permissions, refresh page |
| Timer not updating | Check internet connection, reload page |
| Page not found | Verify routes added to App.jsx |

---

## ✨ Key Features

| Feature | Benefit |
|---------|---------|
| QR Scanner | No manual entry needed |
| Auto Timer | Accurate tracking |
| Live Elapsed Time | Real-time display |
| Live Status | Know who's working now |
| CSV Export | Easy reporting |
| Mobile Friendly | Works on phones |
| Security Rules | Prevents errors |

---

## 📋 Deployment Checklist

```
□ QR codes generated
□ Database migration completed
□ QR codes printed and placed
□ Routes added to React app
□ Test START scan on mobile
□ Test END scan on mobile
□ Check timer accuracy
□ Check admin dashboard loads
□ Test CSV export
□ Train technicians (5 min each)
```

---

## 🚀 You're Ready!

✅ QR Codes Generated
✅ Database Tables Created
✅ Components Built
✅ Security Validated
✅ Timer Functional
✅ Dashboard Live

### Next Steps:
1. Print QR codes
2. Place at office entry/exit
3. Technicians scan and track
4. Managers monitor dashboard
5. Admin generates reports

---

## 📚 Full Documentation
See: `QR_ATTENDANCE_SYSTEM_GUIDE.md` for complete details

---

**Time to Deploy:** ~5 minutes
**Complexity:** Simple
**Accuracy:** High
**Mobile:** Yes
**Reports:** Yes

Happy tracking! 📊✨
