-- Add service_number field to call_enquiries to track service cycles (1, 2, or 3)
-- This allows us to create automatic follow-up services 3 months apart

ALTER TABLE call_enquiries 
ADD COLUMN IF NOT EXISTS service_number INT DEFAULT 1 CHECK (service_number IN (1, 2, 3));

ALTER TABLE call_enquiries 
ADD COLUMN IF NOT EXISTS parent_enquiry_id UUID REFERENCES call_enquiries(id) ON DELETE SET NULL;

-- Create index for faster lookups
CREATE INDEX IF NOT EXISTS idx_call_enquiries_service_number ON call_enquiries(service_number);
CREATE INDEX IF NOT EXISTS idx_call_enquiries_parent_enquiry ON call_enquiries(parent_enquiry_id);

-- Add comment for documentation
COMMENT ON COLUMN call_enquiries.service_number IS 'Service cycle: 1 (initial), 2 (after 3 months), 3 (after 6 months)';
COMMENT ON COLUMN call_enquiries.parent_enquiry_id IS 'Reference to the parent service enquiry when this is a follow-up service';
