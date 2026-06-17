-- ============================================================
-- CRITICAL: One command to diagnose everything
-- Run this FIRST to see what the problem is
-- ============================================================

SELECT 
  'STEP 1: Cabinet Items in Stock' as diagnostic_step,
  COUNT(*) as count,
  STRING_AGG(name, ', ') as names
FROM stock 
WHERE category = 'Cabinet'

UNION ALL

SELECT 
  'STEP 2: Purifiers Records Created',
  COUNT(*),
  STRING_AGG(DISTINCT model, ', ')
FROM purifiers

UNION ALL

SELECT 
  'STEP 3: Installation Customers',
  COUNT(*),
  NULL
FROM customers
WHERE type = 'installation';

-- ============================================================
-- If STEP 1 shows 0 count: YOU HAVE NO CABINETS IN STOCK!
-- ============================================================

-- CREATE A CABINET FIRST:
INSERT INTO stock (name, category, business, branch, qty, selling_price)
VALUES ('Standard Cabinet', 'Cabinet', 'b2c', 'branch_1', 100, 0)
RETURNING id, name;

-- Copy the UUID returned above, then use it in the next query

-- ============================================================
-- DELETE OLD RECORDS WITH NULL MODEL
-- ============================================================

DELETE FROM purifiers 
WHERE customer_id IN (
  SELECT id FROM customers WHERE type = 'installation'
);

-- ============================================================
-- CREATE NEW RECORDS WITH CORRECT CABINET UUID
-- Replace 'PASTE_UUID_HERE' with the Cabinet UUID from above
-- ============================================================

INSERT INTO purifiers (customer_id, model, serial_no, installed_date, status)
SELECT 
  c.id,
  'PASTE_UUID_HERE',  -- Cabinet UUID goes here
  'SN-' || c.customer_id || '-' || c.name,
  c.since::date,
  'active'
FROM customers c
WHERE c.type = 'installation';

-- ============================================================
-- VERIFY: Run this to see if it worked
-- ============================================================

SELECT 
  c.customer_id,
  c.name,
  s.name as cabinet_name,
  CASE 
    WHEN s.name IS NULL THEN '❌ FAILED - Still NULL'
    ELSE '✅ SUCCESS'
  END as status
FROM customers c
LEFT JOIN purifiers p ON c.id = p.customer_id
LEFT JOIN stock s ON s.id = p.model::uuid
WHERE c.type = 'installation'
  AND c.customer_id IN ('SEG006', 'SEG007', 'SEG008', 'SEG009', 'SEG010', 'SEG011', 'SEG012', 'SEG013')
ORDER BY c.customer_id;

-- If status shows ✅ SUCCESS for all, refresh your browser!
