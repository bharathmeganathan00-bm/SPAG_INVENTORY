-- Updated function to respect max 3 services per customer
-- Services should only be created when due (90 days after last service)
-- AND only if customer has fewer than 3 completed services

CREATE OR REPLACE FUNCTION public.generate_call_enquiries()
RETURNS void AS $$
DECLARE
  interval_days integer := 90;
  amc_customer RECORD;
  completed_services_count integer;
  last_completed_service_number integer;
  next_service_number integer;
  last_enquiry_id uuid;
BEGIN
  -- Remove existing pending enquiries that haven't been called
  DELETE FROM public.call_enquiries
  WHERE call_status = 'pending' 
  AND last_called_at IS NULL;

  -- Generate new enquiries for B2C customers based on their service due dates
  FOR amc_customer IN 
    SELECT 
      c.id,
      c.name,
      c.mobile,
      c.area,
      COALESCE(c.last_service_date, c.created_at) as last_service_date
    FROM public.customers c
    WHERE c.business_type = 'b2c'
    AND c.status = 'completed'
  LOOP
    DECLARE
      next_due_date date;
      service_types text[] := ARRAY['general_service', 'inline_set', 'membrane'];
      st text;
    BEGIN
      -- Count completed services (service_done status) for this customer
      SELECT COALESCE(MAX(service_number), 0), COALESCE(MAX(id), NULL)
      INTO last_completed_service_number, last_enquiry_id
      FROM public.call_enquiries
      WHERE customer_id = amc_customer.id
      AND call_status = 'service_done';

      -- Only generate new services if less than 3 are completed
      IF last_completed_service_number < 3 THEN
        next_service_number := last_completed_service_number + 1;
        next_due_date := (amc_customer.last_service_date::date + (interval_days || ' days')::interval)::date;
        
        -- Create enquiries for each service type
        FOREACH st IN ARRAY service_types LOOP
          INSERT INTO public.call_enquiries (
            customer_id,
            customer_name,
            customer_mobile,
            customer_area,
            service_type,
            due_date,
            call_status,
            service_number,
            parent_enquiry_id,
            created_at,
            updated_at
          ) VALUES (
            amc_customer.id,
            amc_customer.name,
            amc_customer.mobile,
            amc_customer.area,
            st,
            next_due_date,
            'pending',
            next_service_number,
            CASE WHEN last_completed_service_number > 0 THEN last_enquiry_id ELSE NULL END,
            NOW(),
            NOW()
          )
          ON CONFLICT DO NOTHING;
        END LOOP;
      END IF;
    END;
  END LOOP;
  
  RAISE NOTICE 'Call enquiries generated successfully with max 3 services limit';
END;
$$ LANGUAGE plpgsql;
