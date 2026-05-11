# Smart Attendance - Quick Start Guide (5 Minutes)

## ⚡ Fast Setup

### Step 1: Create Database Table (1 min)
1. Go to Supabase → SQL Editor
2. Create new query
3. Copy-paste this SQL:

```sql
CREATE TABLE IF NOT EXISTS attendance (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  employee_name TEXT NOT NULL,
  employee_id TEXT NOT NULL,
  check_in_time TIMESTAMP DEFAULT NOW(),
  attendance_date DATE DEFAULT CURRENT_DATE,
  created_at TIMESTAMP DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS unique_daily_attendance
ON attendance(employee_id, attendance_date);

CREATE INDEX IF NOT EXISTS idx_attendance_date ON attendance(attendance_date);
CREATE INDEX IF NOT EXISTS idx_employee_id ON attendance(employee_id);

ALTER TABLE attendance ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Allow all to view attendance"
ON attendance FOR SELECT USING (true);

CREATE POLICY "Allow all to insert attendance"
ON attendance FOR INSERT WITH CHECK (true);
```

4. Click "Run"

### Step 2: Setup Environment (1 min)
1. Create file `.env.local` in project root
2. Add your Supabase credentials:
```
VITE_SUPABASE_URL=https://xxxxx.supabase.co
VITE_SUPABASE_ANON_KEY=your_key_here
```

### Step 3: Access the Pages (1 min)
- **Mark Attendance**: http://localhost:5173/attendance
- **QR Scanner**: http://localhost:5173/qr-scanner
- **Track Attendance**: http://localhost:5173/attendance-tracker (login required)

### Step 4: Test (2 min)
1. Go to http://localhost:5173/attendance
2. Enter:
   - Name: "John Doe"
   - ID: "EMP001"
3. Click "Mark Attendance"
4. See success message ✓
5. Try again with same ID - should show "Already marked today" ✓

## 📱 Try the App

### Test Check-in
```
Page: http://localhost:5173/attendance
Name: John Doe
ID: EMP001
Expected: Success ✓
```

### View History
```
Page: http://localhost:5173/attendance-tracker
Login: Use your admin account
View: Today's attendance list
```

## 🎯 Next: Create QR Codes

1. Install QR library:
   ```bash
   npm install qrcode
   ```

2. Create QR code:
   ```bash
   node scripts/generateQRCodes.js
   ```

3. Print and place at office entrances

## 🚀 Deployment Checklist

- [ ] Database table created
- [ ] Environment variables set
- [ ] Test attendance marking works
- [ ] Test tracking page works
- [ ] QR codes generated
- [ ] QR codes printed and placed
- [ ] Staff trained on usage
- [ ] Monitor first day of usage

## 📞 Troubleshooting

**Issue**: "Error connecting to database"
**Solution**: Check .env.local credentials match Supabase

**Issue**: "Attendance already marked today"
**Solution**: This is correct! Same employee can only mark once per day

**Issue**: Empty attendance list
**Solution**: First time? It's empty. Mark some attendance first.

## 💡 Quick Tips

- Employees can mark from any device
- One check-in per employee per day
- Managers can view/track from dashboard
- QR codes make it super easy
- Mobile responsive design works everywhere

## 📊 Sample Test Data

Want to test with data first? Insert test records:

```sql
INSERT INTO attendance (employee_name, employee_id, check_in_time, attendance_date)
VALUES 
  ('Alice Johnson', 'EMP001', NOW(), CURRENT_DATE),
  ('Bob Smith', 'EMP002', NOW() - INTERVAL '5 minutes', CURRENT_DATE),
  ('Carol Davis', 'EMP003', NOW() - INTERVAL '10 minutes', CURRENT_DATE);
```

Then view at `/attendance-tracker`

## 🎓 Understanding the Flow

```
1. Employee scans QR code
   ↓
2. Opens /attendance page
   ↓
3. Enters name and ID
   ↓
4. System checks if already marked today
   ↓
5a. If YES: Show "Already marked today" error
5b. If NO: Save to database
   ↓
6. Show success message
   ↓
7. Update real-time history below
```

## 📂 File Locations

| File | Purpose |
|------|---------|
| `src/pages/Attendance.jsx` | Main attendance marking form |
| `src/pages/QRScanner.jsx` | QR code scanner interface |
| `src/pages/AttendanceTracker.jsx` | Admin tracking dashboard |
| `src/lib/attendanceUtils.js` | Database functions |
| `.env.local` | Your credentials (create this!) |
| `supabase/migrations/create_attendance_table.sql` | Database schema |

## 🎉 You're Ready!

The attendance system is now ready to use. Start with:

1. ✅ Database created
2. ✅ Environment set
3. ✅ Pages accessible
4. ✅ Testing complete
5. ✅ QR codes ready

**Next**: Print QR codes and place them at office entrances!

---

**Total Setup Time**: ~5 minutes ⏱️
**Difficulty**: Easy 😊
**Support**: Check ATTENDANCE_SYSTEM_GUIDE.md for detailed docs
