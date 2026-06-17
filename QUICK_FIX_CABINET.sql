-- ============================================================
-- QUICK FIX: Cabinet Not Showing - Step by Step Guide
-- ============================================================

-- STEP 1: First, check if you have Cabinet items in stock
SELECT id, name, category, qty FROM stock WHERE category = 'Cabinet' LIMIT 5;

-- Result: If you see Cabinet items, copy one UUID (id column)
-- If you see nothing: You need to ADD Cabinet items to your stock table first!
-- If you need to add Cabinet, use:
-- INSERT INTO stock (name, category, business, branch, qty, selling_price) 
-- VALUES ('Standard Cabinet', 'Cabinet', 'b2c', 'branch_1', 50, 0);

-- ============================================================
-- STEP 2: Check if purifiers table is empty
SELECT COUNT(*) as total_purifier_records FROM purifiers;

-- Result should show a number. If it's 0, that's your problem!
-- ============================================================

-- STEP 3: If purifiers is empty, create records for existing customers
-- IMPORTANT: Replace 'PASTE_CABINET_UUID_HERE' with the UUID from STEP 1

INSERT INTO purifiers (customer_id, model, serial_no, installed_date, status)
SELECT 
  c.id,
  'PASTE_CABINET_UUID_HERE',  -- <-- Copy the Cabinet UUID from STEP 1 result
  'SN-' || c.customer_id || '-' || c.name,
  c.since::date,
  'active'
FROM customers c
WHERE c.type = 'installation' 
  AND c.id NOT IN (SELECT DISTINCT customer_id FROM purifiers WHERE customer_id IS NOT NULL)
  AND c.customer_id IN ('SEG013', 'SEG012', 'SEG011', 'SEG010', 'SEG009', 'SEG008', 'SEG007', 'SEG006');

-- ============================================================
-- STEP 4: Verify the fix worked
SELECT 
  c.customer_id,
  c.name,
  COUNT(p.id) as cabinet_count
FROM customers c
LEFT JOIN purifiers p ON c.id = p.customer_id
WHERE c.customer_id IN ('SEG013', 'SEG012', 'SEG011', 'SEG010', 'SEG009', 'SEG008', 'SEG007', 'SEG006')
GROUP BY c.customer_id, c.name;

-- If cabinet_count shows 1 for each customer, refresh your browser and cabinets should display!
