-- Check what cabinet data is stored for each customer
SELECT 
  c.customer_id,
  c.name,
  c.cabinet as cabinet_uuid,
  s.id as stock_id,
  s.name as stock_name,
  s.category,
  CASE 
    WHEN c.cabinet IS NULL THEN '❌ NULL'
    WHEN s.category = 'Cabinet' AND s.name LIKE '%Aqua Jade%' THEN '⚠️ Generic Cabinet'
    WHEN s.category = 'Cabinet' THEN '✅ Specific Model'
    ELSE '❓ Unknown Category: ' || s.category
  END as cabinet_type
FROM customers c
LEFT JOIN stock s ON s.id = c.cabinet::uuid
WHERE c.type = 'installation'
ORDER BY c.customer_id;

-- ============================================================

-- Check purifiers table too
SELECT 
  c.customer_id,
  p.model,
  s.name as model_name,
  s.category
FROM customers c
LEFT JOIN purifiers p ON c.id = p.customer_id
LEFT JOIN stock s ON s.id = p.model::uuid
WHERE c.type = 'installation'
ORDER BY c.customer_id;
