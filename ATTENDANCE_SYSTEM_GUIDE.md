# Smart Attendance System - Setup & Guide

## Overview
Smart Attendance is a QR-based attendance tracking system integrated into your inventory management system. Employees scan office QR codes to mark their attendance, and managers can track attendance records.

## Features
- ✅ QR code-based check-in
- ✅ Employee attendance marking
- ✅ Duplicate prevention (one check-in per employee per day)
- ✅ Real-time attendance history
- ✅ Attendance tracking dashboard
- ✅ Mobile-responsive design
- ✅ Toast notifications
- ✅ Loading indicators
- ✅ Date range filtering
- ✅ Employee history lookup

## Pages

### 1. **Attendance Page** (`/attendance`)
- **Access**: Public (via QR code or direct link)
- **Purpose**: Where employees mark their attendance
- **Features**:
  - Employee name input
  - Employee ID input
  - Real-time today's attendance list
  - Success confirmation
  - Duplicate prevention with error messages
  - Loading spinner during submission

### 2. **QR Scanner Page** (`/qr-scanner`)
- **Access**: Public
- **Purpose**: Scan QR codes to mark attendance
- **Features**:
  - Camera access with torch toggle
  - Mobile-optimized interface
  - Manual entry fallback
  - Scanner tips and instructions

### 3. **Attendance Tracker Page** (`/attendance-tracker`)
- **Access**: Protected (Admin/Manager only)
- **Purpose**: View and analyze attendance records
- **Features**:
  - Today's attendance view
  - Date range filtering
  - Employee history lookup
  - Statistics (total records, unique employees, unique dates)
  - Sortable attendance table

## Setup Instructions

### Step 1: Run SQL Migration
Execute this SQL in your Supabase database:

```sql
-- Create attendance table for QR-based check-in system
CREATE TABLE IF NOT EXISTS attendance (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  employee_name TEXT NOT NULL,
  employee_id TEXT NOT NULL,
  check_in_time TIMESTAMP DEFAULT NOW(),
  attendance_date DATE DEFAULT CURRENT_DATE,
  created_at TIMESTAMP DEFAULT NOW()
);

-- Create unique index to prevent duplicate attendance on same day
CREATE UNIQUE INDEX IF NOT EXISTS unique_daily_attendance
ON attendance(employee_id, attendance_date);

-- Create indexes for faster queries
CREATE INDEX IF NOT EXISTS idx_attendance_date ON attendance(attendance_date);
CREATE INDEX IF NOT EXISTS idx_employee_id ON attendance(employee_id);

-- Enable RLS (Row Level Security)
ALTER TABLE attendance ENABLE ROW LEVEL SECURITY;

-- Create policy for viewing attendance (allow all to view)
CREATE POLICY "Allow all to view attendance"
ON attendance
FOR SELECT
USING (true);

-- Create policy for inserting attendance (allow all to insert)
CREATE POLICY "Allow all to insert attendance"
ON attendance
FOR INSERT
WITH CHECK (true);
```

Or simply execute the migration file:
`supabase/migrations/create_attendance_table.sql`

### Step 2: Environment Variables
1. Copy `.env.attendance.example` to `.env.local`
2. Add your Supabase credentials:
   ```
   VITE_SUPABASE_URL=your_supabase_project_url
   VITE_SUPABASE_ANON_KEY=your_supabase_anon_key
   ```

### Step 3: Install QR Code Libraries (Optional)
For full QR scanning functionality:
```bash
npm install qr-scanner
# or
npm install jsqr
```

## Usage Guide

### For Employees - Marking Attendance

1. **Via QR Code**:
   - Find the office QR code at your department/entrance
   - Scan with your phone's camera or QR scanner app
   - This opens the attendance marking page
   - Enter your name and employee ID
   - Tap "Mark Attendance"
   - See confirmation message

2. **Via Direct Link**:
   - Visit: `https://your-domain.com/attendance`
   - Enter your name and employee ID
   - Mark your attendance

### For Managers - Tracking Attendance

1. **View Today's Attendance**:
   - Login to the system
   - Navigate to "Attendance Tracker"
   - See today's check-ins in real-time
   - View latest entries first

2. **Search by Date Range**:
   - Select "Date Range" tab
   - Choose start and end dates
   - Click "Search"
   - View all attendance records in that period

3. **Search by Employee**:
   - Select "Employee" tab
   - Enter employee ID (e.g., EMP001)
   - Click "Search"
   - View complete attendance history for that employee

## Creating QR Codes

### Method 1: Using QR Code Generators

1. **Online Tools**:
   - Visit: https://www.qr-code-generator.com
   - Enter URL: `https://your-domain.com/attendance`
   - Customize (add logo, colors)
   - Download and print

2. **Programmatically (Node.js)**:
   ```bash
   npm install qrcode
   ```
   ```javascript
   const QRCode = require('qrcode');
   QRCode.toFile('qr-code.png', 'https://your-domain.com/attendance', {
     color: {
       dark: '#000000',
       light: '#FFFFFF'
     }
   }, (err) => {
     if (err) throw err;
     console.log('QR code saved!');
   });
   ```

### Placement Strategy
- **Main Entrance**: Entry point for all employees
- **Department Areas**: Department-specific check-in
- **Meeting Rooms**: Room booking + attendance
- **Project Zones**: Project-based tracking

## Database Schema

### `attendance` Table
| Column | Type | Description |
|--------|------|-------------|
| `id` | BIGINT | Primary key (auto-increment) |
| `employee_name` | TEXT | Employee's full name |
| `employee_id` | TEXT | Employee ID (e.g., EMP001) |
| `check_in_time` | TIMESTAMP | Exact check-in timestamp |
| `attendance_date` | DATE | Check-in date |
| `created_at` | TIMESTAMP | Record creation timestamp |

### Indexes
- `unique_daily_attendance`: Prevents duplicate entries per employee per day
- `idx_attendance_date`: Speeds up date-based queries
- `idx_employee_id`: Speeds up employee lookups

## API Functions

All functions are in `src/lib/attendanceUtils.js`:

```javascript
// Check if attendance already marked
await checkAttendanceAlreadyMarked(employeeId)

// Mark attendance
await markAttendance(employeeName, employeeId)

// Get today's records
await getTodayAttendance()

// Get records by date range
await getAttendanceByDateRange(startDate, endDate)

// Get specific employee's history
await getEmployeeAttendance(employeeId)

// Formatting utilities
formatTime(timestamp)
formatDate(dateString)
getTodayDate()
```

## Error Handling

### Common Errors

1. **"Attendance already marked today"**
   - Employee has already checked in today
   - Solution: Try again tomorrow, or manager can delete the record

2. **"Camera access denied"**
   - Browser doesn't have camera permission
   - Solution: Enable camera in browser settings

3. **"Please fill in all fields"**
   - Name or ID field is empty
   - Solution: Enter both name and ID

4. **Database connection error**
   - Check Supabase credentials in `.env.local`
   - Verify table exists in Supabase
   - Check RLS policies

## Mobile Optimization

- ✅ Mobile-first responsive design
- ✅ Touch-friendly buttons and inputs
- ✅ Optimized for landscape and portrait
- ✅ Fast loading times
- ✅ Camera access for QR scanning
- ✅ Torch control for low light conditions

## Security Considerations

### Current Setup
- Public access to attendance marking (via QR code)
- Authorized manager access to tracking dashboard
- Unique constraint prevents duplicates
- No authentication required for public pages (QR scannable)

### For Production
1. Add CAPTCHA to prevent automated abuse
2. Implement IP-based rate limiting
3. Add location verification
4. Implement SSL/TLS encryption
5. Add audit logging
6. Regular backups

## Troubleshooting

### QR Code Not Working
- Verify URL in QR code matches your domain
- Test by manually visiting the URL
- Check browser console for errors
- Ensure Supabase is connected

### Attendance Not Saving
- Check Supabase table exists
- Verify RLS policies are enabled
- Check browser console for errors
- Test with network tab open

### Duplicate Prevention Not Working
- Check if index `unique_daily_attendance` exists
- Check if RLS policies are correct
- Verify employee_id format consistency

### QR Scanner Not Working
- Ensure HTTPS is enabled
- Check browser camera permissions
- Test on different browsers
- Verify camera hardware availability

## Performance Tips

1. **Attendance History**: Limit queries to date range to reduce data
2. **Caching**: Cache today's attendance for 30 seconds
3. **Batch Operations**: Use bulk insert for multiple records
4. **Cleanup**: Archive old records monthly

## Features Coming Soon

- [ ] Multiple location support
- [ ] Geofencing for location verification
- [ ] Email notifications
- [ ] SMS notifications
- [ ] Attendance reports (PDF/Excel)
- [ ] Leave management integration
- [ ] Late/absent alerts
- [ ] Biometric authentication
- [ ] Employee mobile app
- [ ] Real-time dashboard

## Support & Documentation

For more help:
- Check inline code comments
- Review component structures
- Test with sample data
- Review Supabase documentation
- Check browser console for errors

## File Structure

```
src/
├── pages/
│   ├── Attendance.jsx          # Main attendance marking page
│   ├── QRScanner.jsx            # QR code scanner page
│   └── AttendanceTracker.jsx    # Attendance tracking dashboard
├── components/
│   └── Toast.jsx                # Toast notification component
├── lib/
│   └── attendanceUtils.js       # Supabase operations & helpers
supabase/
└── migrations/
    └── create_attendance_table.sql # Database schema
```

## Next Steps

1. ✅ Run SQL migration
2. ✅ Configure environment variables
3. ✅ Generate QR codes
4. ✅ Place QR codes at office locations
5. ✅ Test attendance marking
6. ✅ Train employees on usage
7. ✅ Monitor tracker dashboard

---

**Version**: 1.0.0
**Last Updated**: May 2026
**Status**: Production Ready
