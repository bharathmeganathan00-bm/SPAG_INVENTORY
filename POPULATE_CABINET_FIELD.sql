-- ============================================================
-- POPULATE CUSTOMERS.CABINET FROM PURIFIERS.MODEL DATA
-- This copies the cabinet UUID from purifiers to customers table
-- ============================================================

-- STEP 1: Update customers.cabinet with the cabinet from purifiers
UPDATE customers c
SET cabinet = p.model
FROM purifiers p
WHERE c.id = p.customer_id 
  AND c.type = 'installation'
  AND c.cabinet IS NULL
  AND p.model IS NOT NULL;

-- ============================================================

-- STEP 2: Verify it worked
SELECT 
  c.customer_id,
  c.name,
  c.cabinet as cabinet_uuid,
  s.name as cabinet_name,
  CASE WHEN s.name IS NOT NULL THEN '✅ SUCCESS' ELSE '❌ FAILED' END as result
FROM customers c
LEFT JOIN stock s ON s.id = c.cabinet::uuid
WHERE c.type = 'installation'
ORDER BY c.customer_id;

-- Expected: All rows should show ✅ SUCCESS with cabinet_name = "Aqua Jade - White blue"

-- ============================================================

-- STEP 3: If all SUCCESS, refresh your browser! 🎉
