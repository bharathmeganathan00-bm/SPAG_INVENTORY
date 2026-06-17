-- ============================================================
-- FIX: Cabinet showing "PASTE_CABINET_UUID_HERE" 
-- This means the placeholder wasn't replaced with actual UUID
-- ============================================================

-- STEP 1: First, DELETE the wrong records with placeholder text
DELETE FROM purifiers 
WHERE model = 'PASTE_CABINET_UUID_HERE';

-- STEP 2: See what Cabinet options are available in your stock
SELECT id, name, category, qty, branch, business 
FROM stock 
WHERE category = 'Cabinet' 
ORDER BY name;

-- STEP 3: Pick ONE Cabinet from the results above and copy its UUID (id column)
-- Then use it in the INSERT below

-- STEP 4: Insert with CORRECT Cabinet UUID
-- Replace 'ACTUAL_CABINET_UUID_HERE' with the UUID from STEP 2
INSERT INTO purifiers (customer_id, model, serial_no, installed_date, status)
SELECT 
  c.id,
  'ACTUAL_CABINET_UUID_HERE',  -- <-- Replace with real UUID from STEP 2
  'SN-' || c.customer_id || '-' || c.name,
  c.since::date,
  'active'
FROM customers c
WHERE c.type = 'installation' 
  AND c.id NOT IN (
    SELECT DISTINCT customer_id 
    FROM purifiers 
    WHERE customer_id IS NOT NULL 
      AND model != 'PASTE_CABINET_UUID_HERE'
  );

-- STEP 5: Verify the fix
SELECT 
  c.customer_id,
  c.name,
  s.name as cabinet_name,
  COUNT(p.id) as cabinet_count
FROM customers c
LEFT JOIN purifiers p ON c.id = p.customer_id
LEFT JOIN stock s ON s.id = p.model::uuid
WHERE c.type = 'installation'
GROUP BY c.customer_id, c.name, s.name
ORDER BY c.customer_id;

-- If cabinet_name shows actual names (not "PASTE_CABINET_UUID_HERE"), 
-- then refresh your browser!
