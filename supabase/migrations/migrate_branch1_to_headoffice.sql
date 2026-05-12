-- ============================================================
-- MIGRATE ALL BRANCH 1 DATA TO HEAD OFFICE
-- ============================================================

-- Update all stock items from branch_1 to head_office
UPDATE stock 
SET branch = 'head_office' 
WHERE branch = 'branch_1';

-- Update all bag_stock records from branch_1 to head_office
UPDATE bag_stock 
SET branch = 'head_office' 
WHERE branch = 'branch_1';

-- Update all stock_movements from branch_1 to head_office
UPDATE stock_movements 
SET branch = 'head_office' 
WHERE branch = 'branch_1';

-- Update all customers from branch_1 to head_office
UPDATE customers 
SET branch = 'head_office' 
WHERE branch = 'branch_1';

-- Update all service_calls from branch_1 to head_office
UPDATE service_calls 
SET branch = 'head_office' 
WHERE branch = 'branch_1';

-- Verify the migration (optional - can be removed)
-- SELECT COUNT(*) as total_head_office FROM stock WHERE branch = 'head_office';
-- SELECT COUNT(*) as total_branch1 FROM stock WHERE branch = 'branch_1';
