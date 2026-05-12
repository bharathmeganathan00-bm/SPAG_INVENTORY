# QR-Based Technician Attendance Tracking System

## Overview
A comprehensive QR code-based attendance tracking system designed for technicians with real-time timer, live status monitoring, and admin dashboard for managing work hours.

---

## ✅ System Features

### 1. **Two Unique QR Codes**
- **START QR Code** - Initiates attendance session
- **END QR Code** - Completes attendance session
- Located in: `public/qr-codes/`
  - `attendance-start-qr.png` - START attendance
  - `attendance-end-qr.png` - END attendance

### 2. **Technician QR Scan Flow**

#### When START QR is Scanned:
```
✓ Automatically starts attendance timer
✓ Records technician name and ID
✓ Captures current date and time
✓ Sets status = 'Working'
✓ Displays live elapsed time
```

#### When END QR is Scanned:
```
✓ Automatically stops timer
✓ Calculates total worked hours
✓ Calculates total worked minutes
✓ Sets status = 'Completed'
✓ Displays final work duration
```

### 3. **Database Structure**
Table: `technician_attendance_tracking`

| Field | Type | Purpose |
|-------|------|---------|
| `id` | UUID | Unique record identifier |
| `technician_id` | TEXT | Technician's unique ID |
| `technician_name` | TEXT | Technician's full name |
| `branch` | TEXT | Branch location |
| `attendance_date` | DATE | Date of attendance |
| `start_time` | TIMESTAMP | When START QR was scanned |
| `end_time` | TIMESTAMP | When END QR was scanned |
| `total_hours` | DECIMAL | Hours worked |
| `total_minutes` | INTEGER | Total minutes worked |
| `status` | TEXT | 'Working', 'Completed', 'Pending', 'Cancelled' |
| `start_qr_scanned_at` | TIMESTAMP | START QR scan timestamp |
| `end_qr_scanned_at` | TIMESTAMP | END QR scan timestamp |

### 4. **Time Calculation**
```javascript
// Automatic calculation on END QR scan
Start Time:  9:00 AM
End Time:    6:30 PM
Result:      9h 30m = 9.5 hours = 570 minutes
```

### 5. **Live Working Status**

#### If START scanned but NOT END:
```
Status: 🟢 "Currently Working"
Timer: Shows real-time elapsed duration
Display: Auto-updates every second
```

#### If END scanned:
```
Status: ✅ "Completed"
Duration: Shows total work hours
Example: "9h 30m" or "570 minutes"
```

---

## 📱 Components

### 1. **QRCodeScanner.jsx**
Mobile-friendly QR scanner component using device camera.

**Features:**
- Real-time camera feed display
- QR code detection using jsQR library
- Live elapsed time display
- Session status indicator
- Error handling and security validation

**Props:**
```jsx
<QRCodeScanner
  technicianId="EMP001"
  technicianName="John Doe"
  branch="HEAD_OFFICE"
  onAttendanceUpdate={(record, action) => {}}
/>
```

**Usage:**
```jsx
import QRCodeScanner from '../components/QRCodeScanner.jsx';

<QRCodeScanner
  technicianId={userId}
  technicianName={userName}
  onAttendanceUpdate={handleUpdate}
/>
```

---

### 2. **TechnicianAttendance.jsx**
Full-featured technician attendance page with scanner and history.

**Tabs:**
1. **QR Scanner** - Real-time QR code scanning
2. **History & Stats** - Past attendance records and statistics

**Features:**
- Live QR scanner
- Today's sessions display
- Date range filtering
- Statistics (Total Days, Hours, Average)
- Detailed history table
- Responsive mobile design

**Usage:**
```jsx
import TechnicianAttendance from './pages/TechnicianAttendance.jsx';

<TechnicianAttendance
  technicianId="EMP001"
  technicianName="John Doe"
  branch="HEAD_OFFICE"
/>
```

---

### 3. **AttendanceDashboard.jsx**
Admin/Manager dashboard for monitoring all technicians.

**Dashboard Views:**

#### Overview
- Total Technicians Registered
- Currently Working Count
- Completed Sessions Today
- Total Hours Worked Today

#### Currently Working
- Live list of active technicians
- Real-time elapsed timer
- Branch filter
- Search by name/ID
- Export to CSV

#### Completed
- All completed sessions for today
- Technician details
- Work duration
- Branch information
- Export to CSV

#### Daily Report
- Attendance records by date
- Branch filter
- Search functionality
- Status indicators
- Export to CSV

**Usage:**
```jsx
import AttendanceDashboard from './pages/AttendanceDashboard.jsx';

<AttendanceDashboard userRole="admin" />
// or
<AttendanceDashboard userRole="manager" />
```

---

## 🔐 Security Rules

### 1. **Duplicate Prevention**
❌ Cannot scan START QR twice on the same day
- Validates against existing active sessions
- Returns error: "Attendance already started today"

### 2. **Sequential Flow**
❌ Cannot scan END QR before START QR
- Checks for active session before allowing END
- Returns error: "No active session found"

### 3. **Multiple Sessions Prevention**
❌ Cannot have multiple active sessions simultaneously
- Only one "Working" status per technician per day
- Must complete previous session before starting new one

### 4. **Validation on Scan**
```javascript
// Automatically validates on each QR scan
const securityCheck = await checkQRSecurityRules(technicianId, qrType);
// Returns { allowed: boolean, reason: string }
```

---

## 🛠 Utility Functions

### Core Functions

#### `startAttendanceQR(technicianId, technicianName, branch)`
Initiates attendance session when START QR is scanned.

```javascript
import { startAttendanceQR } from './lib/attendanceUtils.js';

const record = await startAttendanceQR('EMP001', 'John Doe', 'HEAD_OFFICE');
// Returns: { id, technician_id, start_time, status: 'Working', ... }
```

---

#### `endAttendanceQR(technicianId)`
Completes attendance session when END QR is scanned.

```javascript
import { endAttendanceQR } from './lib/attendanceUtils.js';

const record = await endAttendanceQR('EMP001');
// Returns: { id, end_time, total_hours, total_minutes, status: 'Completed', ... }
```

---

#### `getActiveTechnicianSession(technicianId)`
Retrieves the current active session for a technician.

```javascript
const session = await getActiveTechnicianSession('EMP001');
// Returns: { id, technician_id, start_time, status: 'Working', ... } or null
```

---

#### `getActiveTechnicians()`
Gets all currently working technicians across the system.

```javascript
const active = await getActiveTechnicians();
// Returns: Array of active technician records
```

---

#### `getCompletedAttendanceToday()`
Retrieves all completed attendance records for today.

```javascript
const completed = await getCompletedAttendanceToday();
// Returns: Array of completed attendance records
```

---

#### `calculateElapsedTime(startTime)`
Calculates real-time elapsed time since start.

```javascript
const elapsed = calculateElapsedTime(startTime);
// Returns: { hours, minutes, totalMinutes, formatted: "9h 30m" }
```

---

#### `formatDuration(minutes)`
Formats duration in minutes to readable string.

```javascript
const duration = formatDuration(570);
// Returns: "9h 30m"
```

---

### Query Functions

#### `getTodayTechnicianAttendance(technicianId)`
Get today's attendance records for a specific technician.

```javascript
const records = await getTodayTechnicianAttendance('EMP001');
```

---

#### `getTechnicianAttendanceByDateRange(technicianId, startDate, endDate)`
Get attendance records for a date range.

```javascript
const records = await getTechnicianAttendanceByDateRange(
  'EMP001',
  '2026-05-01',
  '2026-05-12'
);
```

---

#### `getTechnicianStats(technicianId, startDate, endDate)`
Calculate statistics for a technician.

```javascript
const stats = await getTechnicianStats(
  'EMP001',
  '2026-05-01',
  '2026-05-12'
);
// Returns: { totalDays, totalHours, avgHours, records }
```

---

#### `getAttendanceSummaryToday()`
Get aggregated attendance summary for today.

```javascript
const summary = await getAttendanceSummaryToday();
// Returns: { total_technicians, currently_working, completed, total_hours_worked }
```

---

### Security Functions

#### `checkQRSecurityRules(technicianId, qrType)`
Validates security rules before allowing QR scan.

```javascript
const check = await checkQRSecurityRules('EMP001', 'START');
// Returns: { allowed: boolean, reason: string }
```

---

## 📊 Admin Dashboard Features

### Summary Cards
```
┌─────────────────────────────────┐
│ Total Technicians: 25           │ Blue
│ Currently Working: 8  🟢        │ Green (with pulse indicator)
│ Completed Today: 12             │ Purple
│ Total Hours Today: 95.5h        │ Orange
└─────────────────────────────────┘
```

### View Modes

#### 1. Overview
- Shows all summary cards
- Real-time data refresh
- Daily metrics

#### 2. Currently Working
- Live list of active sessions
- Elapsed time counter (updates every second)
- Branch and ID information
- Export to CSV

#### 3. Completed
- Finished sessions for today
- Duration and time details
- Status indicators
- Export to CSV

#### 4. Daily Report
- Full attendance by date
- Filterable by branch
- Searchable by name/ID
- Export to CSV

---

## 🚀 Setup Instructions

### 1. **Generate QR Codes**
```bash
npm run generate:qr
```

This creates:
- `public/qr-codes/attendance-start-qr.png`
- `public/qr-codes/attendance-end-qr.png`

**Print Instructions:**
- Print at 4x4 inches (100 DPI)
- Laminate for durability
- Place START QR at office entry
- Place END QR at office exit

---

### 2. **Database Migration**
Run the SQL migration in Supabase:

```bash
# File: supabase/migrations/add_qr_technician_attendance.sql
# Run in Supabase SQL Editor
```

This creates:
- `technician_attendance_tracking` table
- `qr_scan_history` table (audit trail)
- Indexes for performance
- RLS policies
- Automatic calculation triggers
- Database views

---

### 3. **Import Components**
```jsx
// Technician view
import TechnicianAttendance from './pages/TechnicianAttendance.jsx';

// Admin/Manager view
import AttendanceDashboard from './pages/AttendanceDashboard.jsx';

// QR Scanner component
import QRCodeScanner from './components/QRCodeScanner.jsx';
```

---

### 4. **Update Router**
Add to your routing configuration:

```jsx
// For Technicians
<Route path="/technician-attendance" element={<TechnicianAttendance />} />

// For Admin/Managers
<Route path="/attendance-dashboard" element={<AttendanceDashboard />} />
```

---

## 📈 Usage Examples

### Example 1: Technician Start Attendance

```jsx
function TechnicianPanel() {
  return (
    <TechnicianAttendance
      technicianId="EMP001"
      technicianName="John Doe"
      branch="HEAD_OFFICE"
    />
  );
}
```

**Flow:**
1. Technician opens page
2. Camera is activated automatically
3. Technician scans START QR code
4. System records: Start Time: 9:00 AM, Status: Working
5. Timer shows: 0h 0m (and counts up)
6. Later, scan END QR code
7. System records: End Time: 6:30 PM, Status: Completed
8. Duration displayed: 9h 30m

---

### Example 2: Admin Monitoring

```jsx
function AdminPanel() {
  return (
    <AttendanceDashboard userRole="admin" />
  );
}
```

**Dashboard shows:**
- 25 Total Technicians
- 8 Currently Working (with live timers)
- 12 Completed Today
- 95.5h Total Hours Worked
- Real-time updates every 30 seconds

---

### Example 3: Search and Filter

```jsx
// In AttendanceDashboard
// User searches: "John"
// Filters by Branch: "HEAD_OFFICE"
// View: "Currently Working"

// Results show:
// - John Doe (EMP001) - Currently Working - 3h 45m elapsed
// - John Smith (EMP015) - Currently Working - 2h 30m elapsed
```

---

### Example 4: Export Report

```jsx
// Admin clicks "Export CSV" button
// Downloads file: "daily-report-2026-05-12.csv"

// CSV contains:
// Technician ID, Name, Branch, Start Time, End Time, Duration, Status
// EMP001, John Doe, HEAD_OFFICE, 09:00, 18:30, 9h 30m, Completed
// EMP002, Jane Smith, BRANCH_1, 08:30, 17:00, 8h 30m, Completed
```

---

## 🔄 Real-Time Updates

### Automatic Refresh
- Dashboard refreshes every 30 seconds
- Elapsed timers update every 1 second
- Live status indicators (green pulse for active)

### Database Triggers
- Automatic calculation of duration on END scan
- Automatic status updates
- Automatic QR scan history logging

---

## 📱 Mobile Responsiveness

✅ **Fully responsive design**
- Mobile-first UI
- Touch-friendly buttons (min 44px)
- Portrait and landscape support
- Camera access on mobile devices
- Works with native camera app

---

## 🛡️ Error Handling

### Common Scenarios

#### Scenario 1: Duplicate START
```
User scans START QR twice
System response: ⚠️ "Attendance already started today"
Action: Display warning toast
Result: Scan ignored
```

#### Scenario 2: END before START
```
User scans END QR without START
System response: ⚠️ "No active session found"
Action: Display warning toast
Result: Scan ignored
```

#### Scenario 3: Camera Not Available
```
Browser denies camera access
System response: ❌ "Camera access denied"
Action: Display error message with instructions
Result: QR scanner disabled until permission granted
```

---

## 📊 Data Analysis Capabilities

### Technician Stats
- Total days worked in date range
- Total hours worked
- Average hours per day
- Trend analysis

### Branch Analysis
- Technicians per branch
- Hours worked per branch
- Completion rates
- Peak working hours

### Daily Summary
- Total technicians present
- Currently working count
- Completed sessions
- Total hours aggregated

---

## 🔔 Toast Notifications

### Success Messages
- ✅ "Attendance started! Welcome John Doe"
- ✅ "Attendance ended! Total work time: 9h 30m"

### Warning Messages
- ⚠️ "Attendance already started today"
- ⚠️ "No active session found"

### Error Messages
- ❌ "Camera access denied"
- ❌ "Error processing QR code"

---

## 📝 Important Notes

### QR Code Storage
- Location: `public/qr-codes/`
- Format: PNG (400x400 pixels)
- Data: JSON with action type and URL
- Can be regenerated anytime with: `npm run generate:qr`

### Browser Requirements
- Modern browser with camera API support
- Permissions for camera access
- JavaScript enabled
- Recommended: Chrome, Firefox, Safari (latest versions)

### Database Requirements
- PostgreSQL with UUID extension
- Row Level Security (RLS) enabled
- Proper permissions for authenticated users

---

## 🎯 Future Enhancements

- [ ] Geolocation tracking (GPS coordinates)
- [ ] Photo capture at check-in/check-out
- [ ] Multi-language support
- [ ] Attendance analytics charts
- [ ] Automated email reports
- [ ] SMS/WhatsApp notifications
- [ ] Offline QR scanning (sync later)
- [ ] Break time tracking
- [ ] Overtime management
- [ ] Mobile app (React Native)

---

## 📞 Support & Troubleshooting

### QR Code Not Scanning?
1. Ensure lighting is adequate
2. Check camera lens is clean
3. Ensure QR code is not bent or damaged
4. Try different angles

### Camera Not Working?
1. Check browser permissions
2. Refresh page
3. Clear browser cache
4. Try different browser

### Timer Not Updating?
1. Check internet connection
2. Verify browser JavaScript enabled
3. Check browser console for errors
4. Refresh page

---

## 📋 Checklist for Deployment

- [ ] Run database migration
- [ ] Generate QR codes with `npm run generate:qr`
- [ ] Print and laminate QR codes
- [ ] Place QR codes at office entry/exit
- [ ] Test scanner with mobile device
- [ ] Test timer accuracy
- [ ] Verify admin dashboard loads
- [ ] Test export CSV functionality
- [ ] Train technicians on QR scanning
- [ ] Train managers/admins on dashboard
- [ ] Monitor first day of usage
- [ ] Collect feedback and iterate

---

**Last Updated:** May 12, 2026
**Version:** 1.0.0
**Author:** System Administrator
