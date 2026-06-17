-- Sample Test Data for Service Call Auto-Generation Testing
-- This creates 5 test customers with purifiers installed 90-270+ days ago
-- So you can see service calls auto-generate on the Service Call page

-- Delete existing test data (optional - comment out if you want to keep)
-- DELETE FROM call_enquiries WHERE customer_id IN (SELECT id FROM customers WHERE mobile LIKE '9000%');
-- DELETE FROM purifiers WHERE customer_id IN (SELECT id FROM customers WHERE mobile LIKE '9000%');
-- DELETE FROM customers WHERE mobile LIKE '9000%';

-- ============================================================
-- TEST DATA: 5 Sample Customers with Purifiers
-- ============================================================

-- CUSTOMER 1: Recently installed (< 90 days) - NO service call yet
INSERT INTO public.customers (
  id, name, mobile, address, area, business_type, source, since, status, created_at
) VALUES (
  '00000001-0000-0000-0000-000000000001',
  'Test Customer 1 - Recent Install',
  '9000000001',
  '123 Test Street',
  'Test Area A',
  'b2c',
  'offline',
  CURRENT_DATE,
  'completed',
  NOW()
) ON CONFLICT DO NOTHING;

INSERT INTO public.purifiers (
  id, customer_id, model, serial_no, installed_date, status, interval_days, created_at
) VALUES (
  '10000001-0000-0000-0000-000000000001',
  '00000001-0000-0000-0000-000000000001',
  'RO-Pro 2000',
  'SN-TEST-001',
  CURRENT_DATE - INTERVAL '30 days',  -- 30 days ago (not yet due)
  'active',
  90,
  NOW()
) ON CONFLICT DO NOTHING;

-- CUSTOMER 2: Installed exactly 90 days ago - Service call should appear
INSERT INTO public.customers (
  id, name, mobile, address, area, business_type, source, since, status, created_at
) VALUES (
  '00000002-0000-0000-0000-000000000002',
  'Test Customer 2 - 90 Days',
  '9000000002',
  '456 Sample Lane',
  'Test Area B',
  'b2c',
  'offline',
  CURRENT_DATE,
  'completed',
  NOW()
) ON CONFLICT DO NOTHING;

INSERT INTO public.purifiers (
  id, customer_id, model, serial_no, installed_date, status, interval_days, created_at
) VALUES (
  '10000002-0000-0000-0000-000000000002',
  '00000002-0000-0000-0000-000000000002',
  'RO-Ultra 3000',
  'SN-TEST-002',
  CURRENT_DATE - INTERVAL '90 days',  -- Exactly 90 days ago
  'active',
  90,
  NOW()
) ON CONFLICT DO NOTHING;

-- CUSTOMER 3: Installed 120 days ago - Service call should appear
INSERT INTO public.customers (
  id, name, mobile, address, area, business_type, source, since, status, created_at
) VALUES (
  '00000003-0000-0000-0000-000000000003',
  'Test Customer 3 - 120 Days',
  '9000000003',
  '789 Demo Road',
  'Test Area C',
  'b2c',
  'offline',
  CURRENT_DATE,
  'completed',
  NOW()
) ON CONFLICT DO NOTHING;

INSERT INTO public.purifiers (
  id, customer_id, model, serial_no, installed_date, status, interval_days, created_at
) VALUES (
  '10000003-0000-0000-0000-000000000003',
  '00000003-0000-0000-0000-000000000003',
  'RO-Elite 2500',
  'SN-TEST-003',
  CURRENT_DATE - INTERVAL '120 days',  -- 120 days ago
  'active',
  90,
  NOW()
) ON CONFLICT DO NOTHING;

-- CUSTOMER 4: Installed 200 days ago with 1 completed service - 2nd service should appear
INSERT INTO public.customers (
  id, name, mobile, address, area, business_type, source, since, status, created_at
) VALUES (
  '00000004-0000-0000-0000-000000000004',
  'Test Customer 4 - With History',
  '9000000004',
  '321 Historic Plaza',
  'Test Area D',
  'b2c',
  'offline',
  CURRENT_DATE,
  'completed',
  NOW()
) ON CONFLICT DO NOTHING;

INSERT INTO public.purifiers (
  id, customer_id, model, serial_no, installed_date, status, interval_days, created_at
) VALUES (
  '10000004-0000-0000-0000-000000000004',
  '00000004-0000-0000-0000-000000000004',
  'RO-Pro 2000',
  'SN-TEST-004',
  CURRENT_DATE - INTERVAL '200 days',  -- 200 days ago
  'active',
  90,
  NOW()
) ON CONFLICT DO NOTHING;

-- Add completed 1st service for Customer 4 (so 2nd service can generate)
INSERT INTO public.call_enquiries (
  id, customer_id, customer_name, customer_mobile, customer_area, phone, inquiry_type, 
  service_type, due_date, call_status, notes, created_at, updated_at
) VALUES (
  '20000004-0000-0000-0000-000000000001',
  '00000004-0000-0000-0000-000000000004',
  'Test Customer 4 - With History',
  '9000000004',
  'Test Area D',
  '9000000004',
  'service_call',
  'general_service',
  CURRENT_DATE - INTERVAL '110 days',
  'service_done',
  'First service - completed',
  NOW() - INTERVAL '30 days',
  NOW() - INTERVAL '30 days'
) ON CONFLICT DO NOTHING;

-- Update customer's last service date
UPDATE public.customers 
SET last_service_date = NOW() - INTERVAL '30 days'
WHERE id = '00000004-0000-0000-0000-000000000004';

-- CUSTOMER 5: Installed 270 days ago with 2 completed services - 3rd service should appear
INSERT INTO public.customers (
  id, name, mobile, address, area, business_type, source, since, status, created_at
) VALUES (
  '00000005-0000-0000-0000-000000000005',
  'Test Customer 5 - Multiple Services',
  '9000000005',
  '654 Veteran Street',
  'Test Area E',
  'b2c',
  'offline',
  CURRENT_DATE,
  'completed',
  NOW()
) ON CONFLICT DO NOTHING;

INSERT INTO public.purifiers (
  id, customer_id, model, serial_no, installed_date, status, interval_days, created_at
) VALUES (
  '10000005-0000-0000-0000-000000000005',
  '00000005-0000-0000-0000-000000000005',
  'RO-Master 4000',
  'SN-TEST-005',
  CURRENT_DATE - INTERVAL '270 days',  -- 270 days ago
  'active',
  90,
  NOW()
) ON CONFLICT DO NOTHING;

-- Add 1st completed service for Customer 5
INSERT INTO public.call_enquiries (
  id, customer_id, customer_name, customer_mobile, customer_area, phone, inquiry_type, 
  service_type, due_date, call_status, notes, created_at, updated_at
) VALUES (
  '20000005-0000-0000-0000-000000000001',
  '00000005-0000-0000-0000-000000000005',
  'Test Customer 5 - Multiple Services',
  '9000000005',
  'Test Area E',
  '9000000005',
  'service_call',
  'inline_set',
  CURRENT_DATE - INTERVAL '180 days',
  'service_done',
  'First service - completed',
  NOW() - INTERVAL '120 days',
  NOW() - INTERVAL '120 days'
) ON CONFLICT DO NOTHING;

-- Add 2nd completed service for Customer 5
INSERT INTO public.call_enquiries (
  id, customer_id, customer_name, customer_mobile, customer_area, phone, inquiry_type, 
  service_type, due_date, call_status, notes, created_at, updated_at
) VALUES (
  '20000005-0000-0000-0000-000000000002',
  '00000005-0000-0000-0000-000000000005',
  'Test Customer 5 - Multiple Services',
  '9000000005',
  'Test Area E',
  '9000000005',
  'service_call',
  'membrane',
  CURRENT_DATE - INTERVAL '90 days',
  'service_done',
  'Second service - completed',
  NOW() - INTERVAL '60 days',
  NOW() - INTERVAL '60 days'
) ON CONFLICT DO NOTHING;

-- Update customer's last service date
UPDATE public.customers 
SET last_service_date = NOW() - INTERVAL '60 days'
WHERE id = '00000005-0000-0000-0000-000000000005';

-- ============================================================
-- SUMMARY OF TEST DATA
-- ============================================================
-- 
-- Customer 1: Installed 30 days ago
--   ├─ Status: No service call yet (will appear after 90 days)
--   └─ Visible on Service Call page: NO
--
-- Customer 2: Installed 90 days ago (TODAY is due date)
--   ├─ Status: 1st service due TODAY
--   └─ Visible on Service Call page: YES (🔴 RED - Pending call)
--
-- Customer 3: Installed 120 days ago
--   ├─ Status: 1st service overdue by 30 days
--   └─ Visible on Service Call page: YES (🔴 RED - OVERDUE)
--
-- Customer 4: Installed 200 days ago, 1st service completed
--   ├─ 1st Service: COMPLETED 30 days ago
--   ├─ 2nd Service: Should appear (180-day mark passed)
--   └─ Visible on Service Call page: YES (🔴 RED - Pending call for 2nd service)
--
-- Customer 5: Installed 270 days ago, 2 services completed
--   ├─ 1st Service: COMPLETED 120 days ago
--   ├─ 2nd Service: COMPLETED 60 days ago
--   ├─ 3rd Service: Should appear (3rd service due 90 days after 2nd)
--   └─ Visible on Service Call page: YES (🔴 RED - Pending call for 3rd service)
--
-- ============================================================

-- Run this to verify the data was created:
-- SELECT c.id, c.name, c.mobile, c.area, p.installed_date, 
--        CURRENT_DATE - p.installed_date::date as days_old
-- FROM customers c
-- LEFT JOIN purifiers p ON p.customer_id = c.id
-- WHERE c.mobile LIKE '9000%'
-- ORDER BY c.name;
