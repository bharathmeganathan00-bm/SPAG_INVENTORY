-- ============================================================
-- ADD CUSTOMER DATA TO CALL_ENQUIRIES TABLE
-- ============================================================

-- Add customer data columns to call_enquiries table
ALTER TABLE public.call_enquiries
ADD COLUMN IF NOT EXISTS customer_address text DEFAULT '',
ADD COLUMN IF NOT EXISTS customer_area text DEFAULT '',
ADD COLUMN IF NOT EXISTS customer_business_type text DEFAULT 'b2c',
ADD COLUMN IF NOT EXISTS customer_source text DEFAULT 'offline',
ADD COLUMN IF NOT EXISTS customer_status text DEFAULT 'completed',
ADD COLUMN IF NOT EXISTS customer_phone text,
ADD COLUMN IF NOT EXISTS customer_email text;

-- Create an index for better query performance on customer area
CREATE INDEX IF NOT EXISTS idx_call_enquiries_customer_area ON public.call_enquiries(customer_area);
CREATE INDEX IF NOT EXISTS idx_call_enquiries_customer_business_type ON public.call_enquiries(customer_business_type);

-- Update existing enquiries with customer data from customers table
UPDATE public.call_enquiries ce
SET 
  customer_address = c.address,
  customer_area = COALESCE(ce.customer_area, c.area),
  customer_business_type = c.business_type,
  customer_source = c.source,
  customer_status = c.status
FROM public.customers c
WHERE ce.customer_id = c.id
AND ce.customer_area = '';

-- Create or replace function to sync customer data when creating/updating enquiries
CREATE OR REPLACE FUNCTION public.sync_customer_data_to_enquiry()
RETURNS TRIGGER AS $$
BEGIN
  IF TG_OP = 'INSERT' OR TG_OP = 'UPDATE' THEN
    -- Fetch customer data and update the enquiry
    UPDATE public.call_enquiries
    SET 
      customer_name = (SELECT name FROM public.customers WHERE id = NEW.customer_id),
      customer_mobile = (SELECT mobile FROM public.customers WHERE id = NEW.customer_id),
      customer_address = (SELECT address FROM public.customers WHERE id = NEW.customer_id),
      customer_area = (SELECT area FROM public.customers WHERE id = NEW.customer_id),
      customer_business_type = (SELECT business_type FROM public.customers WHERE id = NEW.customer_id),
      customer_source = (SELECT source FROM public.customers WHERE id = NEW.customer_id),
      customer_status = (SELECT status FROM public.customers WHERE id = NEW.customer_id)
    WHERE id = NEW.id;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Drop old trigger if exists and create new one
DROP TRIGGER IF EXISTS trigger_sync_customer_data_on_enquiry ON public.call_enquiries;
CREATE TRIGGER trigger_sync_customer_data_on_enquiry
AFTER INSERT OR UPDATE ON public.call_enquiries
FOR EACH ROW
EXECUTE FUNCTION sync_customer_data_to_enquiry();

-- Update the generate_call_enquiries function to include customer data
CREATE OR REPLACE FUNCTION public.generate_call_enquiries()
RETURNS void AS $$
DECLARE
  interval_days integer := 90;
  amc_customer RECORD;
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
      c.address,
      c.business_type,
      c.source,
      c.status,
      COALESCE(c.last_service_date, c.created_at) as last_service_date
    FROM public.customers c
    WHERE c.business_type = 'b2c'
    AND c.status = 'completed'
  LOOP
    -- Determine next service due date
    DECLARE
      next_due_date date;
      service_types text[] := ARRAY['general_service', 'inline_set', 'membrane'];
      st text;
    BEGIN
      next_due_date := (amc_customer.last_service_date::date + (interval_days || ' days')::interval)::date;
      
      -- Create enquiries for each service type with full customer data
      FOREACH st IN ARRAY service_types LOOP
        INSERT INTO public.call_enquiries (
          customer_id,
          customer_name,
          customer_mobile,
          customer_area,
          customer_address,
          customer_business_type,
          customer_source,
          customer_status,
          service_type,
          due_date,
          call_status,
          created_at,
          updated_at
        ) VALUES (
          amc_customer.id,
          amc_customer.name,
          amc_customer.mobile,
          amc_customer.area,
          amc_customer.address,
          amc_customer.business_type,
          amc_customer.source,
          amc_customer.status,
          st,
          next_due_date,
          'pending',
          NOW(),
          NOW()
        )
        ON CONFLICT DO NOTHING;
      END LOOP;
    END;
  END LOOP;
  
  RAISE NOTICE 'Call enquiries generated successfully with customer data';
END;
$$ LANGUAGE plpgsql;

-- Display summary
SELECT 
  COUNT(*) as total_enquiries,
  COUNT(CASE WHEN call_status = 'pending' THEN 1 END) as pending,
  COUNT(CASE WHEN call_status = 'service_done' THEN 1 END) as completed
FROM public.call_enquiries;
