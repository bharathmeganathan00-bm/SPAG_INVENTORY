-- ============================================================
-- DIAGNOSTIC QUERIES - Cabinet Display Issue
-- Run these in Supabase SQL Editor to diagnose the problem
-- ============================================================

-- 0. QUICK CHECK - Show actual data in purifiers.model column
SELECT 
  p.customer_id,
  c.name,
  p.model,
  LENGTH(p.model) as length,
  CASE 
    WHEN p.model ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN 'UUID Format'
    ELSE 'Text/Code Format'
  END as format_type
FROM purifiers p
LEFT JOIN customers c ON p.customer_id = c.id
LIMIT 10;

-- 1. Check if purifiers table has ANY data
SELECT COUNT(*) as total_purifiers FROM purifiers;

-- 2. Show all purifiers with their customer names
SELECT 
  p.id,
  p.customer_id,
  c.name as customer_name,
  c.customer_id as cust_id,
  p.model,
  p.serial_no,
  p.installed_date,
  p.status
FROM purifiers p
LEFT JOIN customers c ON p.customer_id = c.id
ORDER BY c.customer_id;

-- 3. Check stock items (Cabinet category)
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

-- 4. Check if purifiers.model IDs match with stock.id for Cabinet items
-- NOTE: p.model might contain TEXT values, not UUIDs, so we use conditional logic
SELECT 
  p.id as purifier_id,
  p.customer_id,
  c.name as customer_name,
  p.model as model_id_in_purifier,
  s.name as cabinet_name,
  s.category as stock_category,
  CASE 
    WHEN s.id IS NULL THEN '❌ MISSING - Stock item not found'
    WHEN s.category != 'Cabinet' THEN '⚠️ WARNING - Not a Cabinet item'
    ELSE '✅ OK'
  END as status
FROM purifiers p
LEFT JOIN customers c ON p.customer_id = c.id
LEFT JOIN stock s ON (
  -- Try to match by UUID (if p.model is a valid UUID)
  CASE 
    WHEN p.model ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' 
    THEN p.model::uuid = s.id
    -- Otherwise try to match by name
    ELSE p.model = s.name
  END
)
ORDER BY c.customer_id;

-- 5. Show customers with Installation type but no purifiers
SELECT 
  c.id,
  c.customer_id,
  c.name,
  c.type,
  COUNT(p.id) as purifier_count
FROM customers c
LEFT JOIN purifiers p ON c.id = p.customer_id
WHERE c.type = 'installation'
GROUP BY c.id, c.customer_id, c.name, c.type
HAVING COUNT(p.id) = 0
ORDER BY c.customer_id;

-- 6. Check service_calls data for the same customers
SELECT 
  sc.id,
  sc.customer_id,
  c.name,
  sc.spares_replaced,
  sc.total_amount,
  sc.status
FROM service_calls sc
LEFT JOIN customers c ON sc.customer_id = c.id
ORDER BY c.customer_id DESC
LIMIT 10;
