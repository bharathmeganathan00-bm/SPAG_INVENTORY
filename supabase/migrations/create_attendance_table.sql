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

-- Create index for faster queries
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
