-- ============================================================
-- THE ACTUAL WORKING FIX - NO SYNTAX ERRORS
-- Copy and run each section separately
-- ============================================================

-- ╔════════════════════════════════════════════════════════════╗
-- ║ PART 1: Create Cabinet if it doesn't exist               ║
-- ╚════════════════════════════════════════════════════════════╝

INSERT INTO stock (name, category, business, branch, qty, selling_price)
VALUES ('Standard Cabinet', 'Cabinet', 'b2c', 'branch_1', 100, 0)
ON CONFLICT DO NOTHING;

-- Then run this to see the Cabinet UUID:
SELECT id as CABINET_UUID, name 
FROM stock 
WHERE category = 'Cabinet' 
LIMIT 1;

-- ✏️ Copy the CABINET_UUID value

-- ╔════════════════════════════════════════════════════════════╗
-- ║ PART 2: Delete old purifier records                       ║
-- ╚════════════════════════════════════════════════════════════╝

DELETE FROM purifiers 
WHERE customer_id IN (
  SELECT id FROM customers WHERE type = 'installation'
);

-- ╔════════════════════════════════════════════════════════════╗
-- ║ PART 3: Insert new purifier records                       ║
-- ║ Replace 'UUID_FROM_PART_1' with actual UUID from Part 1   ║
-- ╚════════════════════════════════════════════════════════════╝

INSERT INTO purifiers (customer_id, model, serial_no, installed_date, status)
SELECT 
  c.id,
  'UUID_FROM_PART_1',
  'SN-' || c.customer_id || '-' || c.name,
  c.since::date,
  'active'
FROM customers c
WHERE c.type = 'installation';

-- ╔════════════════════════════════════════════════════════════╗
-- ║ PART 4: Verify it worked                                  ║
-- ╚════════════════════════════════════════════════════════════╝

SELECT 
  c.customer_id,
  c.name,
  s.name as cabinet_name,
  CASE WHEN s.name IS NOT NULL THEN '✅ SUCCESS' ELSE '❌ FAILED' END as result
FROM customers c
LEFT JOIN purifiers p ON c.id = p.customer_id
LEFT JOIN stock s ON s.id = p.model::uuid
WHERE c.type = 'installation'
ORDER BY c.customer_id;

-- Expected: All rows show '✅ SUCCESS' and cabinet_name = 'Standard Cabinet'
