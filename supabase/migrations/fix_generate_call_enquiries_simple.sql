-- Clean version of generate_call_enquiries function for Supabase
-- Copy and paste this entire file into Supabase SQL Editor and run it

DROP FUNCTION IF EXISTS public.generate_call_enquiries();

CREATE OR REPLACE FUNCTION public.generate_call_enquiries()
RETURNS void AS $$
DECLARE
  v_interval_days integer := 90;
  v_customer record;
  v_completed_count integer;
  v_pending_exists boolean;
  v_next_due_date date;
BEGIN
  -- Process each B2C customer with active purifiers
  FOR v_customer IN 
    SELECT DISTINCT
      c.id as customer_id,
      c.name,
      c.mobile,
      c.area,
      p.installed_date,
      p.interval_days
    FROM public.customers c
    INNER JOIN public.purifiers p ON p.customer_id = c.id
    WHERE c.business_type = 'b2c'
    AND c.status = 'completed'
    AND p.status = 'active'
    AND p.installed_date IS NOT NULL
  LOOP
    -- Count completed services
    SELECT COUNT(*)
    INTO v_completed_count
    FROM public.call_enquiries
    WHERE customer_id = v_customer.customer_id
    AND call_status = 'service_done';

    -- Only if less than 3 services completed
    IF v_completed_count < 3 THEN
      -- Check if pending (uncalled) enquiry already exists
      SELECT EXISTS(
        SELECT 1 FROM public.call_enquiries
        WHERE customer_id = v_customer.customer_id
        AND call_status = 'pending'
        AND last_called_at IS NULL
      )
      INTO v_pending_exists;

      IF NOT v_pending_exists THEN
        IF v_completed_count = 0 THEN
          -- First service: 90 days after installation
          v_next_due_date := v_customer.installed_date + (COALESCE(v_customer.interval_days, v_interval_days))::interval;
        ELSE
          -- Subsequent services: 90 days after last completed
          SELECT COALESCE(MAX(updated_at)::date, CURRENT_DATE)
          INTO v_next_due_date
          FROM public.call_enquiries
          WHERE customer_id = v_customer.customer_id
          AND call_status = 'service_done';
          
          v_next_due_date := v_next_due_date + (COALESCE(v_customer.interval_days, v_interval_days))::interval;
        END IF;

        -- Only create if due date has passed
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
          ) VALUES (
            v_customer.customer_id,
            v_customer.name,
            v_customer.mobile,
            v_customer.area,
            v_customer.mobile,
            'service_call',
            'general_service',
            v_next_due_date,
            'pending',
            'Auto-generated service call',
            NOW(),
            NOW()
          )
          ON CONFLICT DO NOTHING;
        END IF;
      END IF;
    END IF;
  END LOOP;
END;
$$ LANGUAGE plpgsql;
