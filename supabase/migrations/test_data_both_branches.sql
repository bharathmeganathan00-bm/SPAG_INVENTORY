-- ============================================================
-- TEST DATA FOR BRANCH FILTERING - BOTH LOCATIONS
-- ============================================================

-- Insert some test items for HEAD OFFICE
INSERT INTO stock (business, branch, name, category, qty, min_qty, landing_price, purchase_price, selling_price, notes, created_at) VALUES
('b2c', 'head_office', 'HEAD: Aqua Raga Gold', 'Cabinet', 2, 5, 0, 0, 0, 'Test - Head Office', NOW()),
('b2c', 'head_office', 'HEAD: Otayo Filter', 'Filter', 3, 5, 0, 0, 0, 'Test - Head Office', NOW()),
('b2c', 'head_office', 'HEAD: Solenoid Valve', 'Pump & Electrical', 2, 3, 0, 0, 0, 'Test - Head Office', NOW());

-- Insert some test items for BRANCH 1  
INSERT INTO stock (business, branch, name, category, qty, min_qty, landing_price, purchase_price, selling_price, notes, created_at) VALUES
('b2c', 'branch_1', 'BR1: Innovica Cabinet', 'Cabinet', 5, 5, 0, 0, 0, 'Test - Branch 1', NOW()),
('b2c', 'branch_1', 'BR1: Filter House', 'Filter', 8, 5, 0, 0, 0, 'Test - Branch 1', NOW()),
('b2c', 'branch_1', 'BR1: Float Switch', 'Pump & Electrical', 4, 3, 0, 0, 0, 'Test - Branch 1', NOW());
