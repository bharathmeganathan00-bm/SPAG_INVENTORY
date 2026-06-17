-- ============================================================
-- DIAGNOSE: Why Cabinet Names Are NULL
-- ============================================================

-- STEP 1: Check if there are ANY Cabinet items in stock table
SELECT COUNT(*) as total_cabinets FROM stock WHERE category = 'Cabinet';

-- STEP 2: Show ALL Cabinet items with details
SELECT 
  id,
  name,
  category,
  qty,
  business,
  branch
FROM stock 
WHERE category = 'Cabinet'
ORDER BY name;

-- If STEP 2 shows NO results = You have NO Cabinets in stock!
-- This is why cabinet_name is NULL - there's nothing to join with

-- ============================================================
-- STEP 3: Check what's actually in purifiers.model field
-- ============================================================
SELECT 
  p.id,
  p.customer_id,
  p.model,
  LENGTH(p.model) as model_length,
  CASE 
    WHEN p.model IS NULL THEN '❌ NULL'
    WHEN p.model = '' THEN '❌ EMPTY'
    WHEN p.model ~ '^[0-9a-f]{8}-[0-9a-f]{4}-' THEN '✅ UUID Format'
    ELSE '⚠️ Text/Code Format'
  END as format
FROM purifiers p
WHERE p.customer_id IN (
  SELECT id FROM customers WHERE customer_id IN ('SEG006', 'SEG007', 'SEG008', 'SEG009', 'SEG010', 'SEG011', 'SEG012', 'SEG013')
)
ORDER BY p.customer_id;

-- ============================================================
-- STEP 4: Try different JOIN approaches to see which one works
-- ============================================================

-- Attempt 1: Direct UUID JOIN (what's currently failing)
SELECT 
  c.customer_id,
  p.model,
  s.name as cabinet_from_uuid_join
FROM customers c
LEFT JOIN purifiers p ON c.id = p.customer_id
LEFT JOIN stock s ON s.id = p.model::uuid
WHERE c.type = 'installation'
  AND c.customer_id IN ('SEG006', 'SEG007', 'SEG008', 'SEG009', 'SEG010', 'SEG011', 'SEG012', 'SEG013')
LIMIT 5;

-- Attempt 2: Text/Code JOIN (if model stores product codes)
SELECT 
  c.customer_id,
  p.model,
  s.name as cabinet_from_name_join
FROM customers c
LEFT JOIN purifiers p ON c.id = p.customer_id
LEFT JOIN stock s ON s.name = p.model
WHERE c.type = 'installation'
  AND c.customer_id IN ('SEG006', 'SEG007', 'SEG008', 'SEG009', 'SEG010', 'SEG011', 'SEG012', 'SEG013')
LIMIT 5;

-- ============================================================
-- STEP 5: Show the complete picture
-- ============================================================
SELECT 
  'Purifiers with data' as check_type,
  COUNT(*) as count
FROM purifiers
UNION ALL
SELECT 
  'Cabinet stock items',
  COUNT(*)
FROM stock
WHERE category = 'Cabinet'
UNION ALL
SELECT 
  'Installation customers',
  COUNT(*)
FROM customers
WHERE type = 'installation';
