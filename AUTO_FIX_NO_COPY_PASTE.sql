-- ============================================================
-- COMPLETE AUTOMATED FIX - RUN ALL AT ONCE
-- No manual UUID replacement needed - it finds it automatically
-- ============================================================

-- STEP 1: Create Cabinet (if not exists)
INSERT INTO stock (name, category, business, branch, qty, selling_price)
SELECT 'Standard Cabinet', 'Cabinet', 'b2c', 'branch_1', 100, 0
WHERE NOT EXISTS (SELECT 1 FROM stock WHERE category = 'Cabinet' LIMIT 1);

-- ============================================================

-- STEP 2: Delete old purifier records
DELETE FROM purifiers 
WHERE customer_id IN (
  SELECT id FROM customers WHERE type = 'installation'
);

-- ============================================================

-- STEP 3: Insert new purifier records with AUTO-SELECTED Cabinet UUID
INSERT INTO purifiers (customer_id, model, serial_no, installed_date, status)
SELECT 
  c.id,
  (SELECT id::text FROM stock WHERE category = 'Cabinet' ORDER BY created_at DESC LIMIT 1),
  'SN-' || c.customer_id || '-' || c.name,
  c.since::date,
  'active'
FROM customers c
WHERE c.type = 'installation';

-- ============================================================

-- STEP 4: Verify SUCCESS
SELECT 
  c.customer_id,
  c.name,
  s.name as cabinet_name,
  CASE WHEN s.name IS NOT NULL THEN '✅ SUCCESS' ELSE '❌ FAILED' END as result
FROM customers c
LEFT JOIN purifiers p ON c.id = p.customer_id
LEFT JOIN stock s ON s.id = p.model::uuid
WHERE c.type = 'installation'
ORDER BY c.customer_id;

-- If all show ✅ SUCCESS, refresh your browser!
