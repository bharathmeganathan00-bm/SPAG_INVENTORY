-- ============================================================
-- FINAL SOLUTION: Cabinet Names Still NULL
-- Follow EXACTLY in this order
-- ============================================================

-- ╔════════════════════════════════════════════════════════════╗
-- ║ STEP 1: Check Status - Run this FIRST                     ║
-- ╚════════════════════════════════════════════════════════════╝

SELECT 'Checking System Status...' as status;

SELECT 
  'Cabinet Items' as item,
  COUNT(*) as count
FROM stock WHERE category = 'Cabinet'
UNION ALL
SELECT 'Purifier Records', COUNT(*) FROM purifiers
UNION ALL
SELECT 'Installation Customers', COUNT(*) FROM customers WHERE type = 'installation';

-- Expected: Cabinet Items = 1+, Purifiers = 0 or old data, Customers = 13

-- ╔════════════════════════════════════════════════════════════╗
-- ║ STEP 2: Clean Up Old Data                                 ║
-- ╚════════════════════════════════════════════════════════════╝

DELETE FROM purifiers 
WHERE customer_id IN (SELECT id FROM customers WHERE type = 'installation');

-- Expected: Deleted X rows

-- ╔════════════════════════════════════════════════════════════╗
-- ║ STEP 3: Get Cabinet UUID                                  ║
-- ╚════════════════════════════════════════════════════════════╝

SELECT 
  id as CABINET_UUID_COPY_THIS,
  name as cabinet_name,
  qty as quantity
FROM stock 
WHERE category = 'Cabinet'
LIMIT 1;

-- 👉 COPY the CABINET_UUID_COPY_THIS value (the long code)
-- You'll need it for STEP 4

-- ╔════════════════════════════════════════════════════════════╗
-- ║ STEP 4: Insert Purifiers with Cabinet UUID                ║
-- ║ Replace 'PASTE_UUID_HERE' with UUID from STEP 3           ║
-- ╚════════════════════════════════════════════════════════════╝

INSERT INTO purifiers (customer_id, model, serial_no, installed_date, status)
SELECT 
  c.id,
  'PASTE_UUID_HERE',  -- 👈 REPLACE with UUID from STEP 3
  'SN-' || c.customer_id || '-' || c.name,
  c.since::date,
  'active'
FROM customers c
WHERE c.type = 'installation';

-- Expected: Inserted 13 rows

-- ╔════════════════════════════════════════════════════════════╗
-- ║ STEP 5: Verify Success                                    ║
-- ╚════════════════════════════════════════════════════════════╝

SELECT 
  c.customer_id,
  c.name,
  s.name as cabinet_name,
  CASE WHEN s.name IS NULL THEN '❌ FAILED' ELSE '✅ SUCCESS' END as result
FROM customers c
LEFT JOIN purifiers p ON c.id = p.customer_id
LEFT JOIN stock s ON s.id = p.model::uuid
WHERE c.type = 'installation'
ORDER BY c.customer_id;

-- Expected: All rows show ✅ SUCCESS and cabinet_name = "Standard Cabinet"

-- ╔════════════════════════════════════════════════════════════╗
-- ║ STEP 6: Refresh Browser                                   ║
-- ║ If STEP 5 shows all SUCCESS, go to browser and refresh!   ║
-- ╚════════════════════════════════════════════════════════════╝

-- Cabinet column should now display: "Standard Cabinet" ✅
