-- Check if there's a components history table
-- or where the cabinet selection is logged

-- Query 1: Check all tables
SELECT table_name FROM information_schema.tables 
WHERE table_schema = 'public'
ORDER BY table_name;

-- ============================================================

-- Query 2: Look for any "component" or "history" related tables
SELECT table_name FROM information_schema.tables 
WHERE table_schema = 'public'
AND (table_name LIKE '%component%' 
  OR table_name LIKE '%history%'
  OR table_name LIKE '%log%'
  OR table_name LIKE '%service%');

-- ============================================================

-- Query 3: Check if there's data in customer_components or similar
SELECT * FROM information_schema.tables 
WHERE table_schema = 'public'
AND table_name LIKE '%customer%';

-- ============================================================

-- Query 4: List all columns in all tables
SELECT table_name, column_name 
FROM information_schema.columns 
WHERE table_schema = 'public'
  AND table_name IN (
    SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'
  )
ORDER BY table_name, ordinal_position;
