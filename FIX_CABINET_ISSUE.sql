-- ============================================================
-- FIX CABINET DISPLAY ISSUE
-- Run after running diagnostic queries to understand the problem
-- ============================================================

-- IMPORTANT: 
-- 1. First run the DIAGNOSE_CABINET_ISSUE.sql queries to see what data exists
-- 2. Based on the results, run the appropriate fix below

-- ============================================================
-- OPTION 1: If purifiers table is completely empty
-- This will create purifiers records from service_calls data
-- ============================================================
-- This approach extracts cabinet information from service_calls.spares_replaced
-- and creates purifier records. However, we need to match with stock items first.

-- First, let's find all Cabinet stock items for reference
SELECT id, name FROM stock WHERE category = 'Cabinet';

-- If you have Cabinet stock items, manually match them with customers and run:
-- INSERT INTO purifiers (customer_id, model, serial_no, installed_date, status)
-- VALUES 
--   (customer_uuid, cabinet_stock_id, 'SN-DEFAULT-001', NOW()::date, 'active'),
--   (customer_uuid, cabinet_stock_id, 'SN-DEFAULT-002', NOW()::date, 'active');

-- ============================================================
-- OPTION 2: If service_calls has spares_replaced but purifiers is empty
-- Extract Cabinet names from service_calls and match with stock
-- ============================================================

-- This shows what data is in service_calls
SELECT 
  sc.customer_id,
  c.name as customer_name,
  sc.spares_replaced,
  sc.total_amount,
  sc.call_datetime
FROM service_calls sc
LEFT JOIN customers c ON sc.customer_id = c.id
WHERE sc.spares_replaced LIKE '%Cabinet%' OR sc.spares_replaced LIKE '%cabinet%'
ORDER BY c.customer_id;

-- ============================================================
-- OPTION 3: If there's a data type mismatch
-- Ensure purifiers.model stores the correct UUID format
-- ============================================================

-- Check the data types
SELECT column_name, data_type 
FROM information_schema.columns 
WHERE table_name IN ('purifiers', 'stock', 'customers')
AND column_name IN ('id', 'model', 'customer_id');

-- ============================================================
-- OPTION 4: Comprehensive fix - Link everything correctly
-- After confirming Cabinet items exist in stock table
-- ============================================================

-- Step 1: Verify we have Cabinet items
WITH cabinet_items AS (
  SELECT id, name FROM stock WHERE category = 'Cabinet'
)
SELECT * FROM cabinet_items;

-- Step 2: Create purifiers for installation customers with Cabinet items
-- Assuming you have at least one Cabinet item, run this pattern:
-- (Replace 'CABINET_STOCK_UUID' with actual UUID from stock table)

-- Example: If you have a Cabinet called "Installation Cabinet" with ID abc123...
-- INSERT INTO purifiers (customer_id, model, serial_no, installed_date, status)
-- SELECT 
--   c.id,
--   'CABINET_STOCK_UUID',  -- Replace with actual Cabinet UUID
--   'SN-' || c.customer_id || '-' || TO_CHAR(NOW(), 'YYYYMMDD'),
--   c.since::date,
--   'active'
-- FROM customers c
-- WHERE c.type = 'installation' AND c.id NOT IN (SELECT customer_id FROM purifiers WHERE customer_id IS NOT NULL);

-- ============================================================
-- OPTION 5: Check if business filter is the issue
-- ============================================================

-- Show stock items with their business type
SELECT 
  id,
  name,
  category,
  business,
  branch,
  qty
FROM stock
WHERE category = 'Cabinet'
ORDER BY business, branch;

-- Show customers with their business type
SELECT 
  id,
  customer_id,
  name,
  business_type,
  type,
  branch
FROM customers
WHERE type = 'installation'
ORDER BY customer_id;
