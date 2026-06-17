-- Find where customer's cabinet selection is stored
-- Run this to see all fields in customers table

SELECT column_name, data_type 
FROM information_schema.columns 
WHERE table_name = 'customers'
ORDER BY ordinal_position;

-- ============================================================

-- Also check if there's a cabinet column or similar field
SELECT * FROM customers LIMIT 1;
