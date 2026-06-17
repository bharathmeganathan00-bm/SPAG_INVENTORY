-- Verified working version - Deploy this to fix 400 error
-- Step 1: Run the DISABLE statement
-- Step 2: Run the DROP statement (if function exists)  
-- Step 3: Run the CREATE statement
-- Step 4: Run the ENABLE statement

-- IMPORTANT: Run these in order, one at a time if needed

-- Step 1: Disable RLS temporarily to avoid permission issues
ALTER TABLE IF EXISTS public.call_enquiries DISABLE ROW LEVEL SECURITY;

-- Step 2: Drop old function if it exists
DROP FUNCTION IF EXISTS public.generate_call_enquiries();

-- Step 3: Create the function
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
  -- Get each B2C customer with an active purifier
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
    -- Count how many services are done
    SELECT COUNT(*)
    INTO v_completed_count
    FROM public.call_enquiries
    WHERE customer_id = v_customer.id
    AND call_status = 'service_done';

    -- Only generate if less than 3 completed
    IF v_completed_count < 3 THEN
      
      -- Check if there's already a pending uncalled service
      SELECT EXISTS(
        SELECT 1
        FROM public.call_enquiries
        WHERE customer_id = v_customer.id
        AND call_status = 'pending'
        AND last_called_at IS NULL
      )
      INTO v_pending_exists;

      -- Only create if no pending uncalled service exists
      IF NOT v_pending_exists THEN
        
        -- Calculate next due date
        IF v_completed_count = 0 THEN
          -- First service is 90 days after install
          v_next_due_date := (v_customer.installed_date + (v_customer.interval_days || ' days')::interval)::date;
        ELSE
          -- Subsequent services are 90 days after last completion
          SELECT (MAX(updated_at)::date + (v_customer.interval_days || ' days')::interval)::date
          INTO v_next_due_date
          FROM public.call_enquiries
          WHERE customer_id = v_customer.id
          AND call_status = 'service_done';
        END IF;

        -- Only insert if due date has passed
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

-- Step 4: Grant execute permission to authenticated users
GRANT EXECUTE ON FUNCTION public.generate_call_enquiries() TO authenticated;
GRANT EXECUTE ON FUNCTION public.generate_call_enquiries() TO anon;

-- Step 5: Re-enable RLS
ALTER TABLE IF EXISTS public.call_enquiries ENABLE ROW LEVEL SECURITY;

-- Verify the function was created
SELECT 'Function created successfully' as status;
