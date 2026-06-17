# 🚀 Deploy Service Calls Function - 5 Minutes

## Step 1: Open Supabase SQL Editor
Go to: https://app.supabase.com → Your Project → SQL Editor → New Query

## Step 2: Copy & Run THE FUNCTION DEPLOYMENT
Copy **ALL** of this and paste into Supabase SQL Editor:

```sql
-- IMPORTANT: Run in this exact order

-- Step 1: Disable RLS
ALTER TABLE IF EXISTS public.call_enquiries DISABLE ROW LEVEL SECURITY;

-- Step 2: Drop old function if exists
DROP FUNCTION IF EXISTS public.generate_call_enquiries();

-- Step 3: Create function
CREATE FUNCTION public.generate_call_enquiries()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_customer record;
  v_completed_count integer;
  v_next_due_date date;
  v_pending_exists boolean;
BEGIN
  FOR v_customer IN (
    SELECT DISTINCT
      c.id,
      c.name,
      c.mobile,
      c.area,
      p.installed_date,
      COALESCE(p.interval_days, 90) as interval_days
    FROM public.customers c
    INNER JOIN public.purifiers p ON p.customer_id = c.id
    WHERE c.business_type = 'b2c'
      AND c.status = 'completed'
      AND p.status = 'active'
      AND p.installed_date IS NOT NULL
  )
  LOOP
    SELECT COUNT(*)
    INTO v_completed_count
    FROM public.call_enquiries
    WHERE customer_id = v_customer.id
    AND call_status = 'service_done';

    IF v_completed_count < 3 THEN
      SELECT EXISTS(
        SELECT 1
        FROM public.call_enquiries
        WHERE customer_id = v_customer.id
        AND call_status = 'pending'
        AND last_called_at IS NULL
      )
      INTO v_pending_exists;

      IF NOT v_pending_exists THEN
        IF v_completed_count = 0 THEN
          v_next_due_date := (v_customer.installed_date + (v_customer.interval_days || ' days')::interval)::date;
        ELSE
          SELECT (MAX(updated_at)::date + (v_customer.interval_days || ' days')::interval)::date
          INTO v_next_due_date
          FROM public.call_enquiries
          WHERE customer_id = v_customer.id
          AND call_status = 'service_done';
        END IF;

        IF v_next_due_date <= CURRENT_DATE THEN
          INSERT INTO public.call_enquiries (
            customer_id,
            customer_name,
            customer_mobile,
            customer_area,
            phone,
            inquiry_type,
            service_type,
            due_date,
            call_status,
            notes,
            created_at,
            updated_at
          )
          VALUES (
            v_customer.id,
            v_customer.name,
            v_customer.mobile,
            v_customer.area,
            v_customer.mobile,
            'service_call',
            'general_service',
            v_next_due_date,
            'pending',
            'Auto-generated from installation',
            NOW(),
            NOW()
          )
          ON CONFLICT DO NOTHING;
        END IF;
      END IF;
    END IF;
  END LOOP;
END;
$$;

-- Step 4: Grant permissions
GRANT EXECUTE ON FUNCTION public.generate_call_enquiries() TO authenticated;
GRANT EXECUTE ON FUNCTION public.generate_call_enquiries() TO anon;

-- Step 5: Keep RLS disabled (Enquiry page needs to insert data)
-- Note: RLS stays disabled to allow Enquiry/Service Call creation
-- If you need RLS later, add proper policies for INSERT/UPDATE

-- Verify
SELECT 'Function deployed ✅' as status;
```

**Click RUN** ✅

---

## Step 3: Insert Test Data
Open another new SQL Query in Supabase and paste:

```sql
-- Test Data - 5 customers at different service stages

-- Customer 1: 30 days (no service yet)
INSERT INTO public.customers (id, name, mobile, address, area, business_type, source, status, created_at)
VALUES ('00000001-0000-0000-0000-000000000001', 'Test Customer 1', '9000000001', '123 Test St', 'Test Area', 'b2c', 'offline', 'completed', NOW())
ON CONFLICT DO NOTHING;

INSERT INTO public.purifiers (id, customer_id, model, serial_no, installed_date, status, interval_days, created_at)
VALUES ('10000001-0000-0000-0000-000000000001', '00000001-0000-0000-0000-000000000001', 'RO-Pro 2000', 'SN-001', CURRENT_DATE - INTERVAL '30 days', 'active', 90, NOW())
ON CONFLICT DO NOTHING;

-- Customer 2: 90 days (1st service due TODAY)
INSERT INTO public.customers (id, name, mobile, address, area, business_type, source, status, created_at)
VALUES ('00000002-0000-0000-0000-000000000002', 'Test Customer 2', '9000000002', '456 Sample Ln', 'Test Area', 'b2c', 'offline', 'completed', NOW())
ON CONFLICT DO NOTHING;

INSERT INTO public.purifiers (id, customer_id, model, serial_no, installed_date, status, interval_days, created_at)
VALUES ('10000002-0000-0000-0000-000000000002', '00000002-0000-0000-0000-000000000002', 'RO-Pro 2000', 'SN-002', CURRENT_DATE - INTERVAL '90 days', 'active', 90, NOW())
ON CONFLICT DO NOTHING;

-- Customer 3: 120 days (1st service overdue)
INSERT INTO public.customers (id, name, mobile, address, area, business_type, source, status, created_at)
VALUES ('00000003-0000-0000-0000-000000000003', 'Test Customer 3', '9000000003', '789 Demo Ave', 'Test Area', 'b2c', 'offline', 'completed', NOW())
ON CONFLICT DO NOTHING;

INSERT INTO public.purifiers (id, customer_id, model, serial_no, installed_date, status, interval_days, created_at)
VALUES ('10000003-0000-0000-0000-000000000003', '00000003-0000-0000-0000-000000000003', 'RO-Pro 2000', 'SN-003', CURRENT_DATE - INTERVAL '120 days', 'active', 90, NOW())
ON CONFLICT DO NOTHING;

-- Customer 4: 200 days + 1 service done (2nd service due)
INSERT INTO public.customers (id, name, mobile, address, area, business_type, source, status, created_at)
VALUES ('00000004-0000-0000-0000-000000000004', 'Test Customer 4', '9000000004', '321 Tech Rd', 'Test Area', 'b2c', 'offline', 'completed', NOW())
ON CONFLICT DO NOTHING;

INSERT INTO public.purifiers (id, customer_id, model, serial_no, installed_date, status, interval_days, created_at)
VALUES ('10000004-0000-0000-0000-000000000004', '00000004-0000-0000-0000-000000000004', 'RO-Pro 2000', 'SN-004', CURRENT_DATE - INTERVAL '200 days', 'active', 90, NOW())
ON CONFLICT DO NOTHING;

INSERT INTO public.call_enquiries (customer_id, customer_name, customer_mobile, customer_area, phone, inquiry_type, service_type, call_status, due_date, notes, created_at, updated_at)
VALUES ('00000004-0000-0000-0000-000000000004', 'Test Customer 4', '9000000004', 'Test Area', '9000000004', 'service_call', 'general_service', 'service_done', CURRENT_DATE - INTERVAL '110 days', 'Completed', NOW() - INTERVAL '110 days', NOW() - INTERVAL '110 days')
ON CONFLICT DO NOTHING;

-- Customer 5: 270 days + 2 services done (3rd service due)
INSERT INTO public.customers (id, name, mobile, address, area, business_type, source, status, created_at)
VALUES ('00000005-0000-0000-0000-000000000005', 'Test Customer 5', '9000000005', '654 Final St', 'Test Area', 'b2c', 'offline', 'completed', NOW())
ON CONFLICT DO NOTHING;

INSERT INTO public.purifiers (id, customer_id, model, serial_no, installed_date, status, interval_days, created_at)
VALUES ('10000005-0000-0000-0000-000000000005', '00000005-0000-0000-0000-000000000005', 'RO-Pro 2000', 'SN-005', CURRENT_DATE - INTERVAL '270 days', 'active', 90, NOW())
ON CONFLICT DO NOTHING;

INSERT INTO public.call_enquiries (customer_id, customer_name, customer_mobile, customer_area, phone, inquiry_type, service_type, call_status, due_date, notes, created_at, updated_at)
VALUES ('00000005-0000-0000-0000-000000000005', 'Test Customer 5', '9000000005', 'Test Area', '9000000005', 'service_call', 'general_service', 'service_done', CURRENT_DATE - INTERVAL '180 days', 'Completed', NOW() - INTERVAL '180 days', NOW() - INTERVAL '180 days')
ON CONFLICT DO NOTHING;

INSERT INTO public.call_enquiries (customer_id, customer_name, customer_mobile, customer_area, phone, inquiry_type, service_type, call_status, due_date, notes, created_at, updated_at)
VALUES ('00000005-0000-0000-0000-000000000005', 'Test Customer 5', '9000000005', 'Test Area', '9000000005', 'service_call', 'general_service', 'service_done', CURRENT_DATE - INTERVAL '90 days', 'Completed', NOW() - INTERVAL '90 days', NOW() - INTERVAL '90 days')
ON CONFLICT DO NOTHING;

SELECT 'Test data inserted ✅' as status;
```

**Click RUN** ✅

---

## Step 4: Refresh App & Test
1. Go back to your app
2. Press **F5** to refresh
3. Navigate to **Service Calls**
4. You should see: **"4 customers with pending services"**

---

## ✅ What You Should See

| Customer | Days Old | Services Done | Expected Status |
|----------|----------|---------------|-----------------|
| Customer 1 | 30 | 0 | ❌ Hidden (not due) |
| Customer 2 | 90 | 0 | ✅ **1st service due** |
| Customer 3 | 120 | 0 | ✅ **1st service OVERDUE** |
| Customer 4 | 200 | 1 | ✅ **2nd service due** |
| Customer 5 | 270 | 2 | ✅ **3rd service due** |

**Expected: "4 customers with pending services" (2-5)**

---

## 🆘 If Still Showing 0 Customers

Run this in Supabase SQL Editor to debug:

```sql
-- Debug Check 1: Function exists?
SELECT routine_name FROM information_schema.routines 
WHERE routine_name = 'generate_call_enquiries';

-- Debug Check 2: Test data exists?
SELECT COUNT(*), GROUP_CONCAT(mobile) FROM customers WHERE mobile LIKE '9000%';

-- Debug Check 3: Manual function call
SELECT * FROM public.generate_call_enquiries();

-- Debug Check 4: Any enquiries created?
SELECT COUNT(*), call_status FROM call_enquiries WHERE customer_id IN 
(SELECT id FROM customers WHERE mobile LIKE '9000%')
GROUP BY call_status;
```

If you see issues, paste the results here and I'll help fix it.
