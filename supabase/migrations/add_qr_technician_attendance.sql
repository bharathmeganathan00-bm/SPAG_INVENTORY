-- ============================================================
-- Technician QR-Based Attendance Tracking System
-- Supports START and END attendance tracking with timer
-- ============================================================

-- Create the technician_attendance_tracking table
CREATE TABLE IF NOT EXISTS technician_attendance_tracking (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  technician_id TEXT NOT NULL,
  technician_name TEXT NOT NULL,
  branch TEXT DEFAULT 'HEAD_OFFICE',
  attendance_date DATE DEFAULT CURRENT_DATE,
  
  -- QR Scan tracking
  start_qr_scanned_at TIMESTAMP,
  end_qr_scanned_at TIMESTAMP,
  
  -- Time tracking
  start_time TIMESTAMP,
  end_time TIMESTAMP,
  total_hours DECIMAL(10,2),
  total_minutes INTEGER,
  
  -- Status: 'Working' when START scanned, 'Completed' when END scanned
  status TEXT DEFAULT 'Pending' CHECK (status IN ('Pending', 'Working', 'Completed', 'Cancelled')),
  
  -- Additional fields
  notes TEXT DEFAULT '',
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW(),
  created_by_user_id UUID,
  
  CONSTRAINT unique_daily_technician_start 
    UNIQUE (technician_id, attendance_date, start_time)
);

-- Create table for QR scan history (for audit trail)
CREATE TABLE IF NOT EXISTS qr_scan_history (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  attendance_id UUID REFERENCES technician_attendance_tracking(id) ON DELETE CASCADE,
  technician_id TEXT NOT NULL,
  qr_code_type TEXT NOT NULL CHECK (qr_code_type IN ('START', 'END')),
  scanned_at TIMESTAMP DEFAULT NOW(),
  device_info TEXT DEFAULT '',
  ip_address TEXT DEFAULT '',
  notes TEXT DEFAULT ''
);

-- Create indexes for faster queries
CREATE INDEX IF NOT EXISTS idx_technician_attendance_date 
ON technician_attendance_tracking(attendance_date);

CREATE INDEX IF NOT EXISTS idx_technician_id 
ON technician_attendance_tracking(technician_id);

CREATE INDEX IF NOT EXISTS idx_technician_status 
ON technician_attendance_tracking(status);

CREATE INDEX IF NOT EXISTS idx_technician_branch 
ON technician_attendance_tracking(branch);

CREATE INDEX IF NOT EXISTS idx_technician_date_status 
ON technician_attendance_tracking(attendance_date, status);

-- Create composite index for common queries
CREATE INDEX IF NOT EXISTS idx_technician_daily_status 
ON technician_attendance_tracking(attendance_date, technician_id, status);

-- Indexes for QR scan history
CREATE INDEX IF NOT EXISTS idx_qr_scan_attendance_id 
ON qr_scan_history(attendance_id);

CREATE INDEX IF NOT EXISTS idx_qr_scan_technician_id 
ON qr_scan_history(technician_id);

CREATE INDEX IF NOT EXISTS idx_qr_scan_timestamp 
ON qr_scan_history(scanned_at);

-- Enable Row Level Security (RLS)
ALTER TABLE technician_attendance_tracking ENABLE ROW LEVEL SECURITY;
ALTER TABLE qr_scan_history ENABLE ROW LEVEL SECURITY;

-- RLS Policies for technician_attendance_tracking
-- Allow users to view their own attendance
CREATE POLICY "Users can view their own attendance"
ON technician_attendance_tracking
FOR SELECT
USING (technician_id = (SELECT phone FROM app_users WHERE id = auth.uid())
  OR EXISTS (SELECT 1 FROM app_users WHERE id = auth.uid() AND role IN ('admin', 'manager')));

-- Allow users to insert their own attendance (via QR scan)
CREATE POLICY "Users can insert their own attendance"
ON technician_attendance_tracking
FOR INSERT
WITH CHECK (true);

-- Allow users to update their own attendance
CREATE POLICY "Users can update their own attendance"
ON technician_attendance_tracking
FOR UPDATE
USING (technician_id = (SELECT phone FROM app_users WHERE id = auth.uid())
  OR EXISTS (SELECT 1 FROM app_users WHERE id = auth.uid() AND role IN ('admin', 'manager')));

-- Allow admins and managers to view all attendance
CREATE POLICY "Admins and managers can view all attendance"
ON technician_attendance_tracking
FOR SELECT
USING (EXISTS (SELECT 1 FROM app_users WHERE id = auth.uid() AND role IN ('admin', 'manager')));

-- RLS Policies for qr_scan_history
CREATE POLICY "Allow viewing QR scan history"
ON qr_scan_history
FOR SELECT
USING (true);

CREATE POLICY "Allow inserting QR scan records"
ON qr_scan_history
FOR INSERT
WITH CHECK (true);

-- Create a function to calculate total hours and minutes
CREATE OR REPLACE FUNCTION calculate_attendance_duration()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.start_time IS NOT NULL AND NEW.end_time IS NOT NULL THEN
    -- Calculate total minutes
    NEW.total_minutes := EXTRACT(EPOCH FROM (NEW.end_time - NEW.start_time))::INTEGER / 60;
    -- Calculate total hours
    NEW.total_hours := ROUND((NEW.total_minutes::DECIMAL / 60), 2);
    -- Update status to Completed
    NEW.status := 'Completed';
  ELSIF NEW.start_time IS NOT NULL AND NEW.end_time IS NULL THEN
    -- Status is Working when only start time is set
    NEW.status := 'Working';
  END IF;
  
  NEW.updated_at := NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Create trigger to automatically calculate duration
CREATE TRIGGER attendance_duration_trigger
BEFORE INSERT OR UPDATE ON technician_attendance_tracking
FOR EACH ROW
EXECUTE FUNCTION calculate_attendance_duration();

-- Create a function to log QR scans
CREATE OR REPLACE FUNCTION log_qr_scan()
RETURNS TRIGGER AS $$
BEGIN
  INSERT INTO qr_scan_history (attendance_id, technician_id, qr_code_type, scanned_at)
  VALUES (
    NEW.id,
    NEW.technician_id,
    CASE 
      WHEN NEW.start_time IS NOT NULL AND NEW.end_time IS NULL THEN 'START'
      WHEN NEW.end_time IS NOT NULL THEN 'END'
      ELSE 'UNKNOWN'
    END,
    NOW()
  );
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Create trigger for QR scan logging
CREATE TRIGGER qr_scan_logging_trigger
AFTER INSERT OR UPDATE ON technician_attendance_tracking
FOR EACH ROW
WHEN (NEW.start_qr_scanned_at IS NOT NULL OR NEW.end_qr_scanned_at IS NOT NULL)
EXECUTE FUNCTION log_qr_scan();

-- Create a view for today's active technicians
CREATE OR REPLACE VIEW v_active_technicians_today AS
SELECT 
  id,
  technician_id,
  technician_name,
  branch,
  start_time,
  CURRENT_TIMESTAMP - start_time AS elapsed_time,
  status
FROM technician_attendance_tracking
WHERE attendance_date = CURRENT_DATE 
  AND status = 'Working'
ORDER BY start_time DESC;

-- Create a view for today's completed attendance
CREATE OR REPLACE VIEW v_completed_attendance_today AS
SELECT 
  id,
  technician_id,
  technician_name,
  branch,
  start_time,
  end_time,
  total_hours,
  total_minutes,
  status
FROM technician_attendance_tracking
WHERE attendance_date = CURRENT_DATE 
  AND status = 'Completed'
ORDER BY end_time DESC;

-- Create a view for daily attendance summary
CREATE OR REPLACE VIEW v_daily_attendance_summary AS
SELECT 
  attendance_date,
  branch,
  COUNT(DISTINCT technician_id) AS total_technicians,
  COUNT(CASE WHEN status = 'Working' THEN 1 END) AS currently_working,
  COUNT(CASE WHEN status = 'Completed' THEN 1 END) AS completed,
  ROUND(AVG(CASE WHEN status = 'Completed' THEN total_hours END), 2) AS avg_hours_worked,
  SUM(CASE WHEN status = 'Completed' THEN total_hours ELSE 0 END) AS total_hours_worked,
  COUNT(DISTINCT attendance_date) AS days_tracked
FROM technician_attendance_tracking
GROUP BY attendance_date, branch;

COMMIT;
