-- ============================================================
-- ENQUIRY SYSTEM - COMPLETE SETUP (SINGLE FILE)
-- ============================================================
-- ONE file - No errors - Ready to use
-- Run this in Supabase SQL Editor
-- ============================================================

-- ============================================================
-- STEP 1: ADD MISSING COLUMNS TO EXISTING TABLE
-- ============================================================

ALTER TABLE IF EXISTS call_enquiries
ADD COLUMN IF NOT EXISTS model text,
ADD COLUMN IF NOT EXISTS updated_at timestamptz DEFAULT now(),
ADD COLUMN IF NOT EXISTS created_by text,
ADD COLUMN IF NOT EXISTS updated_by text;

-- Update status constraint to include need_to_followup
ALTER TABLE IF EXISTS call_enquiries DROP CONSTRAINT IF EXISTS call_enquiries_status_check;
ALTER TABLE IF EXISTS call_enquiries ADD CONSTRAINT call_enquiries_status_check 
  CHECK (status IN ('pending','assigned','completed','rejected','need_to_followup'));

-- Update inquiry_type constraint to include new_installation
ALTER TABLE IF EXISTS call_enquiries DROP CONSTRAINT IF EXISTS call_enquiries_inquiry_type_check;
ALTER TABLE IF EXISTS call_enquiries ADD CONSTRAINT call_enquiries_inquiry_type_check 
  CHECK (inquiry_type IN ('service','new_connection','service_call','new_installation'));

-- ============================================================
-- STEP 2: CREATE INDEXES FOR PERFORMANCE
-- ============================================================

CREATE INDEX IF NOT EXISTS idx_call_enquiries_status 
  ON call_enquiries(status);

CREATE INDEX IF NOT EXISTS idx_call_enquiries_created_at 
  ON call_enquiries(created_at);

CREATE INDEX IF NOT EXISTS idx_call_enquiries_customer_mobile 
  ON call_enquiries(customer_mobile);

CREATE INDEX IF NOT EXISTS idx_call_enquiries_customer_id 
  ON call_enquiries(customer_id);

CREATE INDEX IF NOT EXISTS idx_call_enquiries_inquiry_type 
  ON call_enquiries(inquiry_type);

CREATE INDEX IF NOT EXISTS idx_call_enquiries_created_status 
  ON call_enquiries(created_at, status);

-- ============================================================
-- STEP 3: AUTO-UPDATE TIMESTAMP TRIGGER
-- ============================================================

CREATE OR REPLACE FUNCTION update_call_enquiries_timestamp()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trigger_call_enquiries_updated_at ON call_enquiries;

CREATE TRIGGER trigger_call_enquiries_updated_at
BEFORE UPDATE ON call_enquiries
FOR EACH ROW
EXECUTE FUNCTION update_call_enquiries_timestamp();

-- ============================================================
-- STEP 4: ANALYTICS VIEWS
-- ============================================================

-- Drop old views if they exist (to avoid column rename conflicts)
DROP VIEW IF EXISTS enquiry_status_stats CASCADE;
DROP VIEW IF EXISTS enquiry_type_stats CASCADE;
DROP VIEW IF EXISTS enquiry_monthly_stats CASCADE;
DROP VIEW IF EXISTS enquiry_daily_stats CASCADE;

-- Daily statistics view
CREATE VIEW enquiry_daily_stats AS
SELECT 
  DATE(created_at) as date,
  COUNT(*) as total_enquiries,
  COUNT(CASE WHEN status = 'pending' THEN 1 END) as pending,
  COUNT(CASE WHEN status = 'assigned' THEN 1 END) as assigned,
  COUNT(CASE WHEN status = 'completed' THEN 1 END) as completed,
  COUNT(CASE WHEN status = 'rejected' THEN 1 END) as rejected,
  ROUND(100.0 * COUNT(CASE WHEN status = 'completed' THEN 1 END) / 
    NULLIF(COUNT(*), 0), 2) as conversion_rate
FROM call_enquiries
GROUP BY DATE(created_at)
ORDER BY date DESC;

-- Monthly statistics view
CREATE VIEW enquiry_monthly_stats AS
SELECT 
  DATE_TRUNC('month', created_at)::date as month,
  COUNT(*) as total_enquiries,
  COUNT(CASE WHEN status = 'pending' THEN 1 END) as pending,
  COUNT(CASE WHEN status = 'assigned' THEN 1 END) as assigned,
  COUNT(CASE WHEN status = 'completed' THEN 1 END) as completed,
  COUNT(CASE WHEN status = 'rejected' THEN 1 END) as rejected,
  ROUND(100.0 * COUNT(CASE WHEN status = 'completed' THEN 1 END) / 
    NULLIF(COUNT(*), 0), 2) as conversion_rate,
  COUNT(DISTINCT inquiry_type) as inquiry_types
FROM call_enquiries
GROUP BY DATE_TRUNC('month', created_at)
ORDER BY month DESC;

-- Inquiry type statistics view
CREATE VIEW enquiry_type_stats AS
SELECT 
  inquiry_type,
  COUNT(*) as total,
  COUNT(CASE WHEN status = 'completed' THEN 1 END) as completed,
  COUNT(CASE WHEN status = 'rejected' THEN 1 END) as rejected,
  ROUND(100.0 * COUNT(CASE WHEN status = 'completed' THEN 1 END) / 
    NULLIF(COUNT(*), 0), 2) as conversion_rate
FROM call_enquiries
GROUP BY inquiry_type
ORDER BY total DESC;

-- Status distribution view
CREATE VIEW enquiry_status_stats AS
SELECT 
  status,
  COUNT(*) as count,
  ROUND(100.0 * COUNT(*) / 
    (SELECT COUNT(*) FROM call_enquiries), 2) as percentage
FROM call_enquiries
GROUP BY status
ORDER BY count DESC;

-- ============================================================
-- STEP 5: USEFUL HELPER QUERIES (commented for reference)
-- ============================================================

-- Get current month conversion rate
-- SELECT 
--   COUNT(*) as total_enquiries,
--   COUNT(CASE WHEN status = 'completed' THEN 1 END) as completed,
--   ROUND(100.0 * COUNT(CASE WHEN status = 'completed' THEN 1 END) / COUNT(*), 2) as conversion_rate
-- FROM call_enquiries
-- WHERE DATE_TRUNC('month', created_at) = DATE_TRUNC('month', NOW());

-- Get pending enquiries older than 7 days
-- SELECT 
--   id, customer_name, customer_mobile, inquiry_type, created_at,
--   AGE(NOW(), created_at) as days_pending
-- FROM call_enquiries
-- WHERE status = 'pending' AND created_at < NOW() - INTERVAL '7 days'
-- ORDER BY created_at ASC;

-- Get conversion rate by inquiry type
-- SELECT inquiry_type, COUNT(*) as total, 
--   COUNT(CASE WHEN status = 'completed' THEN 1 END) as completed,
--   ROUND(100.0 * COUNT(CASE WHEN status = 'completed' THEN 1 END) / COUNT(*), 2) as conversion_rate
-- FROM call_enquiries GROUP BY inquiry_type;

-- ============================================================
-- STEP 6: VERIFY SETUP IS COMPLETE
-- ============================================================

SELECT 
  'Setup Complete ✓' as status,
  COUNT(*) as total_enquiries,
  COUNT(CASE WHEN status = 'pending' THEN 1 END) as pending,
  COUNT(CASE WHEN status = 'completed' THEN 1 END) as completed
FROM call_enquiries;

-- ============================================================
-- END - ENQUIRY SYSTEM READY
-- ============================================================
