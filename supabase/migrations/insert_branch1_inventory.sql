-- ============================================================
-- INSERT BRANCH 1 INVENTORY ITEMS
-- B2C - RO Spare Parts
-- ============================================================

-- CABINET CATEGORY
INSERT INTO stock (business, branch, name, category, qty, min_qty, landing_price, purchase_price, selling_price, notes, created_at) VALUES
('b2c', 'branch_1', 'Aqua Raga Next Gold', 'Cabinet', 1, 5, 0, 0, 0, 'Main Cabinet', NOW()),
('b2c', 'branch_1', 'Aqua Raga Next Pesta Green', 'Cabinet', 1, 5, 0, 0, 0, 'Main Cabinet', NOW()),
('b2c', 'branch_1', 'Innovica - Metallic Blue', 'Cabinet', 1, 5, 0, 0, 0, 'Main Cabinet', NOW()),
('b2c', 'branch_1', 'Clean Water - White with Blue', 'Cabinet', 1, 5, 0, 0, 0, 'Main Cabinet', NOW()),
('b2c', 'branch_1', 'Aqua V5 Metallic - Blue with Black', 'Cabinet', 1, 5, 0, 0, 0, 'Main Cabinet', NOW());

-- FILTER CATEGORY
INSERT INTO stock (business, branch, name, category, qty, min_qty, landing_price, purchase_price, selling_price, notes, created_at) VALUES
('b2c', 'branch_1', 'Otayo 80', 'Filter', 1, 5, 0, 0, 0, 'RO Filter', NOW()),
('b2c', 'branch_1', 'Otaya 100 GPD', 'Filter', 1, 5, 0, 0, 0, 'RO Filter', NOW()),
('b2c', 'branch_1', 'U Flow - 100 GPD', 'Filter', 3, 5, 0, 0, 0, 'RO Filter', NOW()),
('b2c', 'branch_1', 'Oxen 100 GPD', 'Filter', 4, 5, 0, 0, 0, 'RO Filter', NOW()),
('b2c', 'branch_1', 'HID 100 GPD', 'Filter', 1, 5, 0, 0, 0, 'RO Filter', NOW()),
('b2c', 'branch_1', 'Aqua Mineral', 'Filter', 1, 5, 0, 0, 0, 'Mineral Filter', NOW()),
('b2c', 'branch_1', 'Aqua B12 Alkaline', 'Filter', 1, 5, 0, 0, 0, 'Alkaline Filter', NOW()),
('b2c', 'branch_1', 'Aqua Copper', 'Filter', 1, 5, 0, 0, 0, 'Copper Filter', NOW()),
('b2c', 'branch_1', 'Transparent Span Blow', 'Filter', 1, 5, 0, 0, 0, 'Pre-filter', NOW()),
('b2c', 'branch_1', 'Membrane House', 'Filter', 6, 5, 0, 0, 0, 'RO Membrane Housing', NOW()),
('b2c', 'branch_1', 'White Span', 'Filter', 1, 5, 0, 0, 0, 'Pre-filter', NOW()),
('b2c', 'branch_1', 'Aqua Down Sediment', 'Filter', 1, 5, 0, 0, 0, 'Sediment Filter', NOW()),
('b2c', 'branch_1', 'Aqua Down Pre Carbon', 'Filter', 1, 5, 0, 0, 0, 'Carbon Pre-filter', NOW()),
('b2c', 'branch_1', 'Aqua Down Post Carbon', 'Filter', 1, 5, 0, 0, 0, 'Carbon Post-filter', NOW()),
('b2c', 'branch_1', 'Aqua Yellow Post Carbon', 'Filter', 1, 5, 0, 0, 0, 'Carbon Post-filter', NOW()),
('b2c', 'branch_1', '120 GM PP Span Filter', 'Filter', 1, 5, 0, 0, 0, 'PP Span Filter', NOW()),
('b2c', 'branch_1', '90 GM PP Span Filter', 'Filter', 12, 5, 0, 0, 0, 'PP Span Filter', NOW()),
('b2c', 'branch_1', 'UF Filter', 'Filter', 1, 5, 0, 0, 0, 'Ultrafiltration Filter', NOW());

-- PUMP & ELECTRICAL CATEGORY
INSERT INTO stock (business, branch, name, category, qty, min_qty, landing_price, purchase_price, selling_price, notes, created_at) VALUES
('b2c', 'branch_1', 'Solenoid Valve Black', 'Pump & Electrical', 5, 3, 0, 0, 0, 'Water Control Valve', NOW()),
('b2c', 'branch_1', '24V 2.5 AMP F.Pure', 'Pump & Electrical', 1, 3, 0, 0, 0, 'Adapter/Power Supply', NOW()),
('b2c', 'branch_1', '24V 2.5 AMP UAP', 'Pump & Electrical', 3, 3, 0, 0, 0, 'Adapter/Power Supply', NOW()),
('b2c', 'branch_1', 'G-Tech + Pump', 'Pump & Electrical', 1, 3, 0, 0, 0, 'Complete Pump Unit', NOW()),
('b2c', 'branch_1', 'Float Switch', 'Pump & Electrical', 1, 3, 0, 0, 0, 'Water Level Switch', NOW()),
('b2c', 'branch_1', 'Low Pressure Switch', 'Pump & Electrical', 1, 3, 0, 0, 0, 'Pressure Control Switch', NOW());

-- FITTINGS & ACCESSORIES CATEGORY
INSERT INTO stock (business, branch, name, category, qty, min_qty, landing_price, purchase_price, selling_price, notes, created_at) VALUES
('b2c', 'branch_1', 'Anti Scalant Ball', 'Fittings & Accessories', 27, 10, 0, 0, 0, 'Water Treatment', NOW()),
('b2c', 'branch_1', 'Small Thread Elbow', 'Fittings & Accessories', 20, 10, 0, 0, 0, 'Pipe Fitting', NOW()),
('b2c', 'branch_1', 'Straight Joint', 'Fittings & Accessories', 20, 10, 0, 0, 0, 'Pipe Coupling', NOW()),
('b2c', 'branch_1', 'Large Thread', 'Fittings & Accessories', 40, 10, 0, 0, 0, 'Threaded Fitting', NOW()),
('b2c', 'branch_1', 'Pushfit Elbow', 'Fittings & Accessories', 79, 10, 0, 0, 0, 'Quick Connector Elbow', NOW()),
('b2c', 'branch_1', 'Bulkhead', 'Fittings & Accessories', 37, 10, 0, 0, 0, 'Tank Connector', NOW()),
('b2c', 'branch_1', 'Top Connector', 'Fittings & Accessories', 8, 10, 0, 0, 0, 'Tank Top Connector', NOW()),
('b2c', 'branch_1', 'Nipple', 'Fittings & Accessories', 4, 10, 0, 0, 0, 'Small Connector', NOW()),
('b2c', 'branch_1', 'Nipple Valve', 'Fittings & Accessories', 5, 10, 0, 0, 0, 'Valve Nipple', NOW()),
('b2c', 'branch_1', 'Medium Thread', 'Fittings & Accessories', 31, 10, 0, 0, 0, 'Threaded Fitting', NOW()),
('b2c', 'branch_1', 'Stem Elbow', 'Fittings & Accessories', 3, 10, 0, 0, 0, 'Valve Stem Fitting', NOW());
