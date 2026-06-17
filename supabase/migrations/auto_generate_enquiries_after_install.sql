-- Auto-generate service call enquiries 90 days after purifier installation
-- Creates ONE enquiry per service cycle (not multiple per customer)
-- Manages progression: 1st service at 90 days, 2nd at 180, 3rd at 270 days

CREATE OR REPLACE FUNCTION public.generate_call_enquiries()
RETURNS void AS $$
DECLARE
  v_interval_days integer := 90;
  v_customer RECORD;
  v_completed_count integer;
  v_last_completed_at date;
  v_pending_exists boolean;
  v_next_due_date date;
  v_service_type text;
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
    -- Count completed services for this customer
    SELECT COUNT(*)
    INTO v_completed_count
    FROM public.call_enquiries
    WHERE customer_id = v_customer.customer_id
    AND call_status = 'service_done';

    -- Only proceed if less than 3 services completed
    IF v_completed_count < 3 THEN
      -- Check if pending (uncalled) enquiry already exists
      SELECT EXISTS(
        SELECT 1 FROM public.call_enquiries
        WHERE customer_id = v_customer.customer_id
        AND call_status = 'pending'
        AND last_called_at IS NULL
      )
      INTO v_pending_exists;

      -- Only create if no pending uncalled enquiry exists
      IF NOT v_pending_exists THEN
        -- Determine if this is time for next service
        IF v_completed_count = 0 THEN
          -- First service: 90 days after installation
          v_next_due_date := v_customer.installed_date + (COALESCE(v_customer.interval_days, v_interval_days) || ' days')::interval;
          
          -- Only create if due date has passed or is today
          IF v_next_due_date <= CURRENT_DATE THEN
            -- Randomly assign service type for variety
            v_service_type := CASE (random() * 2)::integer
              WHEN 0 THEN 'general_service'
              WHEN 1 THEN 'inline_set'
              ELSE 'membrane'
            END;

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
              v_service_type,
              v_next_due_date,
              'pending',
              'Auto-generated from installation date',
              NOW(),
              NOW()
            )
            ON CONFLICT DO NOTHING;
          END IF;
        ELSE
          -- Subsequent services: 90 days after last completed service
          SELECT COALESCE(MAX(ce.created_at::date), CURRENT_DATE)
          INTO v_last_completed_at
          FROM public.call_enquiries ce
          WHERE ce.customer_id = v_customer.customer_id
          AND ce.call_status = 'service_done'
          ORDER BY ce.created_at DESC
          LIMIT 1;

          v_next_due_date := v_last_completed_at + (COALESCE(v_customer.interval_days, v_interval_days) || ' days')::interval;

          -- Only create if due date has passed or is today
          IF v_next_due_date <= CURRENT_DATE THEN
            -- Randomly assign service type for variety
            v_service_type := CASE (random() * 2)::integer
              WHEN 0 THEN 'general_service'
              WHEN 1 THEN 'inline_set'
              ELSE 'membrane'
            END;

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
              v_service_type,
              v_next_due_date,
              'pending',
              'Auto-generated from previous service completion',
              NOW(),
              NOW()
            )
            ON CONFLICT DO NOTHING;
          END IF;
        END IF;
      END IF;
    END IF;
  END LOOP;
  
  RAISE NOTICE 'Service call enquiries generated - one per customer per cycle';
END;
$$ LANGUAGE plpgsql;


-- Create a function to automatically check and generate enquiries (can be scheduled)
CREATE OR REPLACE FUNCTION public.auto_check_service_enquiries()
RETURNS void AS $$
BEGIN
  PERFORM public.generate_call_enquiries();
END;
$$ LANGUAGE plpgsql;
