-- ============================================================
-- SOLUTION: Fix Cabinet Display - Understanding Your Data
-- ============================================================

-- The error "CR-500" shows that p.model contains PRODUCT CODES, not UUIDs
-- This is why the diagnostic query failed when trying to cast to UUID

-- ============================================================
-- STEP 1: Understand current data
-- ============================================================

-- What's actually in purifiers.model?
SELECT DISTINCT p.model, COUNT(*) as count
FROM purifiers p
GROUP BY p.model
ORDER BY count DESC;

-- ============================================================
-- STEP 2: Match product codes to stock items
-- ============================================================

-- Show the mapping between product codes and stock items
SELECT 
  p.model as product_code,
  s.id as stock_uuid,
  s.name as stock_name,
  s.category,
  COUNT(p.id) as customer_count
FROM purifiers p
LEFT JOIN stock s ON p.model = s.name OR p.model = s.id::text
GROUP BY p.model, s.id, s.name, s.category
ORDER BY customer_count DESC;

-- ============================================================
-- STEP 3: Check which customers are missing cabinets
-- ============================================================

SELECT 
  c.customer_id,
  c.name,
  c.type,
  COUNT(p.id) as cabinet_count,
  CASE 
    WHEN COUNT(p.id) = 0 THEN '❌ NO CABINET'
    ELSE '✅ HAS CABINET'
  END as status
FROM customers c
LEFT JOIN purifiers p ON c.id = p.customer_id
WHERE c.type = 'installation'
GROUP BY c.customer_id, c.name, c.type
ORDER BY c.customer_id;

-- ============================================================
-- STEP 4: See what Cabinet options are available
-- ============================================================

SELECT 
  id,
  name,
  category,
  qty,
  branch,
  business
FROM stock
WHERE category = 'Cabinet'
ORDER BY name;

-- ============================================================
-- STEP 5: If needed - Fix by updating model to stock UUIDs
-- ============================================================

-- This will update purifiers.model to use the actual stock UUID
-- Uncomment and run ONLY if you understand your data structure

/*
UPDATE purifiers p
SET model = s.id::text
FROM stock s
WHERE s.category = 'Cabinet'
  AND (p.model = s.name OR p.model = s.id::text)
  AND p.model != s.id::text;
*/

-- ============================================================
-- STEP 6: Verify the fix worked
-- ============================================================

SELECT 
  c.customer_id,
  c.name,
  COUNT(p.id) as cabinet_count,
  s.name as cabinet_name
FROM customers c
LEFT JOIN purifiers p ON c.id = p.customer_id
LEFT JOIN stock s ON p.model = s.id::text
WHERE c.type = 'installation'
GROUP BY c.customer_id, c.name, s.name
ORDER BY c.customer_id;
