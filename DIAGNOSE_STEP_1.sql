-- ============================================================
-- STEP 1: CHECK DATABASE STATE
-- Run each query individually and share the results
-- ============================================================

-- Query A: Do Cabinet items exist in stock?
SELECT 
  id,
  name,
  category,
  qty
FROM stock 
WHERE category = 'Cabinet';

-- ============================================================

-- Query B: What's in the purifiers table?
SELECT 
  COUNT(*) as total_purifiers,
  COUNT(DISTINCT customer_id) as customers_with_purifiers
FROM purifiers
WHERE customer_id IN (SELECT id FROM customers WHERE type = 'installation');

-- ============================================================

-- Query C: Show actual purifiers records
SELECT 
  p.id,
  p.customer_id,
  p.model,
  p.serial_no
FROM purifiers p
LEFT JOIN customers c ON p.customer_id = c.id
WHERE c.type = 'installation'
LIMIT 15;

-- ============================================================
