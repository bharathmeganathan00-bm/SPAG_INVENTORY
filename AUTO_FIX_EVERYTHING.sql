-- ============================================================
-- AUTOMATED: Do Everything At Once
-- Run all sections in order - they will fix the issue automatically
-- ============================================================

-- SECTION 1: Create Cabinet if it doesn't exist
INSERT INTO stock (name, category, business, branch, qty, selling_price)
SELECT 'Standard Cabinet', 'Cabinet', 'b2c', 'branch_1', 100, 0
WHERE NOT EXISTS (
  SELECT 1 FROM stock WHERE category = 'Cabinet' LIMIT 1
);

-- ============================================================

-- SECTION 2: Get the Cabinet UUID (you'll see it in results)
SELECT 
  id as cabinet_uuid,
  name as cabinet_name
FROM stock 
WHERE category = 'Cabinet'
LIMIT 1;

-- ⭐ Copy the 'cabinet_uuid' from above result

-- ============================================================

-- SECTION 3: Delete old purifier records
DELETE FROM purifiers 
WHERE customer_id IN (
  SELECT id FROM customers WHERE type = 'installation'
);

-- ============================================================

-- SECTION 4: Create new purifier records with CORRECT Cabinet UUID
-- IMPORTANT: After Section 2, you'll have the Cabinet UUID
-- Replace 'YOUR_CABINET_UUID_FROM_SECTION_2' with the actual UUID
-- Example: '550e8400-e29b-41d4-a716-446655440000'

INSERT INTO purifiers (customer_id, model, serial_no, installed_date, status)
SELECT 
  c.id,
  (SELECT id::text FROM stock WHERE category = 'Cabinet' LIMIT 1),  -- Auto-select Cabinet UUID
  'SN-' || c.customer_id || '-' || c.name,
  c.since::date,
  'active'
FROM customers c
WHERE c.type = 'installation'
  AND c.id NOT IN (SELECT customer_id FROM purifiers WHERE customer_id IS NOT NULL);

-- ============================================================

-- SECTION 5: Verify it worked
SELECT 
  c.customer_id,
  c.name,
  s.name as cabinet_name,
  CASE 
    WHEN s.name IS NULL THEN '❌ FAILED - Still NULL'
    ELSE '✅ SUCCESS - ' || s.name
  END as status
FROM customers c
LEFT JOIN purifiers p ON c.id = p.customer_id
LEFT JOIN stock s ON s.id = p.model::uuid
WHERE c.type = 'installation'
ORDER BY c.customer_id;

-- If all show ✅ SUCCESS, refresh your browser!

-- ============================================================

-- SECTION 6: If still failing, run this diagnostic
SELECT 
  'Cabinets in stock' as check_item,
  COUNT(*) as count
FROM stock 
WHERE category = 'Cabinet'
UNION ALL
SELECT 'Purifiers records', COUNT(*) FROM purifiers
UNION ALL
SELECT 'Installation customers', COUNT(*) FROM customers WHERE type = 'installation'
UNION ALL
SELECT 'Purifiers with valid model', COUNT(*) FROM purifiers WHERE model IS NOT NULL AND model != '';
