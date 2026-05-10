# Service Call System - Updated Implementation (Max 3 Services)

## How It Works Now ✅

### Installation Timeline
```
Installation → 3 months wait → Service 1 due
              Complete Service 1 → 3 months wait → Service 2 due
                                Complete Service 2 → 3 months wait → Service 3 due
                                                  Complete Service 3 → STOP (No more services)
```

### Key Rules
1. **No automatic service after installation** - Customer waits 3 months
2. **Service 1** - Created after 3 months from last_service_date
3. **Service 2** - Only created after Service 1 is completed + due date arrives
4. **Service 3** - Only created after Service 2 is completed + due date arrives
5. **Max 3 services** - System stops generating services after 3 are completed

---

## Required SQL Migrations

Run these in your **Supabase SQL Editor** in this order:

### Step 1: Add Tracking Fields to Database
```sql
-- Add service_number field to call_enquiries to track service cycles (1, 2, or 3)
ALTER TABLE call_enquiries 
ADD COLUMN IF NOT EXISTS service_number INT DEFAULT 1 CHECK (service_number IN (1, 2, 3));

ALTER TABLE call_enquiries 
ADD COLUMN IF NOT EXISTS parent_enquiry_id UUID REFERENCES call_enquiries(id) ON DELETE SET NULL;

-- Create indexes for performance
CREATE INDEX IF NOT EXISTS idx_call_enquiries_service_number ON call_enquiries(service_number);
CREATE INDEX IF NOT EXISTS idx_call_enquiries_parent_enquiry ON call_enquiries(parent_enquiry_id);
```

### Step 2: Update Service Generation Function
```sql
-- Replace the generate_call_enquiries function with max 3 services limit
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
```

---

## Code Changes (Frontend)

### ✅ Text Changed
- "No Action Yet" → "No Service Call Yet"

### ✅ CompleteService Function
- Removed auto-creation of next service
- Now just tracks the service_number when completing
- Next service is created through "Generate New Enquiries" when it's due

---

## Testing Steps

1. **Install a new customer/service**
2. **Wait 3 months (or set due_date 3 months from now)**
3. **Click "Generate New Enquiries"** → Service 1 appears with status "pending"
4. **Call and complete Service 1**
5. **After 3 months, click "Generate New Enquiries"** → Service 2 appears
6. **Complete Service 2**
7. **After 3 months, click "Generate New Enquiries"** → Service 3 appears
8. **Complete Service 3**
9. **After 3 months, click "Generate New Enquiries"** → NO Service 4 (stops at 3) ✅

---

## Files Created
- `supabase/migrations/add_service_number_tracking.sql` - Database schema updates
- `supabase/migrations/update_generate_call_enquiries_max_3_services.sql` - Updated generation function

## Files Modified
- `src/pages/ServicesCall.jsx` - UI text + removed auto-creation logic
