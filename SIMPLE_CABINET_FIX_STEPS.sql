-- ============================================================
-- HELPER: Ready-to-Use Cabinet Fixes
-- This shows you the exact SQL commands to run
-- ============================================================

-- STEP A: See all available Cabinets with their UUIDs
-- Run this first and copy the UUID of the Cabinet you want
SELECT 
  id as cabinet_uuid,
  name as cabinet_name,
  qty,
  business,
  branch
FROM stock 
WHERE category = 'Cabinet'
ORDER BY name;

-- ============================================================
-- STEP B: Delete all wrong placeholder records
-- ============================================================
DELETE FROM purifiers WHERE model = 'PASTE_CABINET_UUID_HERE';

-- ============================================================
-- STEP C: Choose ONE Cabinet from Step A, then run the matching INSERT below
-- 
-- Copy the cabinet_uuid from Step A results
-- Find the INSERT for that cabinet
-- Run it
-- ============================================================

-- Example 1: If your first Cabinet is UUID "550e8400-e29b-41d4-a716-446655440000"
-- Run:
INSERT INTO purifiers (customer_id, model, serial_no, installed_date, status)
SELECT 
  c.id,
  '550e8400-e29b-41d4-a716-446655440000',
  'SN-' || c.customer_id || '-' || c.name,
  c.since::date,
  'active'
FROM customers c
WHERE c.type = 'installation' 
  AND c.id NOT IN (SELECT DISTINCT customer_id FROM purifiers WHERE customer_id IS NOT NULL)
LIMIT 10;

-- ============================================================
-- STEP D: Verify it worked
-- ============================================================
SELECT 
  c.customer_id,
  c.name,
  s.name as cabinet_name,
  p.serial_no
FROM customers c
LEFT JOIN purifiers p ON c.id = p.customer_id
LEFT JOIN stock s ON s.id = p.model::uuid
WHERE c.type = 'installation'
  AND c.customer_id IN ('SEG013', 'SEG012', 'SEG011', 'SEG010', 'SEG009', 'SEG008', 'SEG007', 'SEG006')
ORDER BY c.customer_id;

-- Result should show actual Cabinet names (not "PASTE_CABINET_UUID_HERE")
-- Then refresh your browser!
