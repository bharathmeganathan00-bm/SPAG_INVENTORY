-- ============================================================
-- DIAGNOSE: Check if INSERT actually worked
-- ============================================================

-- QUERY 1: What's in stock table? (Do Cabinet items exist?)
SELECT 
  COUNT(*) as total_cabinets,
  STRING_AGG(name, ', ') as cabinet_names
FROM stock 
WHERE category = 'Cabinet';

-- ============================================================

-- QUERY 2: What's in purifiers table? (Did INSERT run?)
SELECT 
  COUNT(*) as total_purifiers,
  COUNT(DISTINCT customer_id) as customers_with_purifiers,
  STRING_AGG(DISTINCT model, ', ') as model_values
FROM purifiers;

-- ============================================================

-- QUERY 3: Show actual purifiers records
SELECT 
  p.id,
  p.customer_id,
  c.customer_id as cust_id,
  p.model,
  p.serial_no,
  p.status
FROM purifiers p
LEFT JOIN customers c ON p.customer_id = c.id
WHERE c.type = 'installation'
ORDER BY c.customer_id
LIMIT 15;

-- ============================================================

-- QUERY 4: Debug the JOIN
SELECT 
  c.customer_id,
  p.model as purifier_model,
  s.id as stock_id,
  s.name as stock_name,
  CASE 
    WHEN p.model IS NULL THEN '❌ model is NULL'
    WHEN s.id IS NULL THEN '❌ Stock item NOT FOUND'
    WHEN s.id = p.model::uuid THEN '✅ MATCH'
    ELSE '⚠️ UUID mismatch'
  END as debug
FROM customers c
LEFT JOIN purifiers p ON c.id = p.customer_id
LEFT JOIN stock s ON s.id = p.model::uuid
WHERE c.type = 'installation'
  AND c.customer_id IN ('SEG001', 'SEG006', 'SEG013')
ORDER BY c.customer_id;

-- ============================================================

-- QUERY 5: Do the UUIDs even match?
SELECT 
  (SELECT COUNT(*) FROM stock WHERE category = 'Cabinet' AND id IN (SELECT DISTINCT model::uuid FROM purifiers)) as matching_cabinets,
  (SELECT COUNT(*) FROM stock WHERE category = 'Cabinet') as total_cabinets,
  (SELECT COUNT(DISTINCT model) FROM purifiers) as distinct_models_in_purifiers;
