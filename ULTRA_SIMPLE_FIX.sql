-- ============================================================
-- ULTRA SIMPLE: Just follow the numbered steps in order
-- ============================================================

-- STEP 1️⃣ : Find Cabinet UUID
-- Run this first, COPY the result
SELECT id, name FROM stock WHERE category = 'Cabinet' LIMIT 1;

-- Copy the "id" value - you'll need it for STEP 3

-- ============================================================

-- STEP 2️⃣ : Delete old records
DELETE FROM purifiers WHERE customer_id IN (
  SELECT id FROM customers WHERE type = 'installation'
);

-- ============================================================

-- STEP 3️⃣ : Insert with YOUR UUID
-- REPLACE: '550e8400-e29b-41d4-a716-446655440000'
-- WITH: The UUID you copied from STEP 1

INSERT INTO purifiers (customer_id, model, serial_no, installed_date, status)
SELECT 
  c.id,
  '550e8400-e29b-41d4-a716-446655440000',  -- ⭐ CHANGE THIS to your UUID
  'SN-' || c.customer_id || '-' || c.name,
  c.since::date,
  'active'
FROM customers c
WHERE c.type = 'installation';

-- ============================================================

-- STEP 4️⃣ : Check if it worked
SELECT 
  c.customer_id,
  s.name as cabinet_name
FROM customers c
LEFT JOIN purifiers p ON c.id = p.customer_id
LEFT JOIN stock s ON s.id = p.model::uuid
WHERE c.type = 'installation'
ORDER BY c.customer_id;

-- If cabinet_name shows real names (not NULL), refresh browser! 🎉
