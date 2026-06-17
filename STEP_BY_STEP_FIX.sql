-- ============================================================
-- STEP-BY-STEP FIX: Run ONE query at a time in this order
-- ============================================================

-- ============================================================
-- RUN THIS FIRST: See what exists
-- ============================================================

SELECT 
  'Cabinets in stock' as check,
  COUNT(*) as count
FROM stock WHERE category = 'Cabinet'
UNION ALL
SELECT 'Purifiers records', COUNT(*) FROM purifiers
UNION ALL
SELECT 'Installation customers', COUNT(*) FROM customers WHERE type = 'installation';

-- ============================================================
-- RUN THIS SECOND: Create Cabinet if none exist
-- (ONLY if first query showed 0 for "Cabinets in stock")
-- ============================================================

INSERT INTO stock (name, category, business, branch, qty, selling_price)
VALUES ('Standard Cabinet', 'Cabinet', 'b2c', 'branch_1', 100, 0)
RETURNING id as cabinet_uuid, name as cabinet_name;

-- ⭐ COPY the cabinet_uuid from the result above!
-- It looks like: 550e8400-e29b-41d4-a716-446655440000
-- You'll need this UUID for the next step

-- ============================================================
-- RUN THIS THIRD: Get existing Cabinet UUIDs
-- (If you skipped Step 2, use one of these)
-- ============================================================

SELECT id as cabinet_uuid, name as cabinet_name FROM stock WHERE category = 'Cabinet';

-- ⭐ COPY one of the UUIDs from the results

-- ============================================================
-- RUN THIS FOURTH: Delete old records
-- ============================================================

DELETE FROM purifiers 
WHERE customer_id IN (SELECT id FROM customers WHERE type = 'installation');

-- ============================================================
-- RUN THIS FIFTH: Insert with REAL Cabinet UUID
-- ⭐ Replace 'REAL_UUID_FROM_STEP_2_OR_3' with the actual UUID you copied
-- Example: '550e8400-e29b-41d4-a716-446655440000'
-- ============================================================

INSERT INTO purifiers (customer_id, model, serial_no, installed_date, status)
SELECT 
  c.id,
  'REAL_UUID_FROM_STEP_2_OR_3',  -- ⭐ REPLACE WITH ACTUAL UUID
  'SN-' || c.customer_id || '-' || c.name,
  c.since::date,
  'active'
FROM customers c
WHERE c.type = 'installation';

-- ============================================================
-- RUN THIS SIXTH: Verify success
-- ============================================================

SELECT 
  c.customer_id,
  c.name,
  s.name as cabinet_name,
  CASE WHEN s.name IS NULL THEN '❌ FAILED' ELSE '✅ SUCCESS' END as status
FROM customers c
LEFT JOIN purifiers p ON c.id = p.customer_id
LEFT JOIN stock s ON s.id = p.model::uuid
WHERE c.type = 'installation'
ORDER BY c.customer_id;

-- If all show ✅ SUCCESS and cabinet_name shows actual names, refresh browser!
