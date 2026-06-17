-- Add spare purchase tracking to enquiries
ALTER TABLE IF EXISTS call_enquiries
ADD COLUMN IF NOT EXISTS spare_type text,
ADD COLUMN IF NOT EXISTS spare_amount numeric(12,2) DEFAULT 0;

-- Create index for spare amount queries
CREATE INDEX IF NOT EXISTS idx_enquiries_spare_amount ON call_enquiries(spare_amount);
CREATE INDEX IF NOT EXISTS idx_enquiries_spare_type ON call_enquiries(spare_type);

-- Make phone field nullable to allow flexible input
ALTER TABLE IF EXISTS call_enquiries ALTER COLUMN phone DROP NOT NULL;
ALTER TABLE IF EXISTS call_enquiries ALTER COLUMN phone SET DEFAULT '';

-- Disable RLS on call_enquiries table to allow all authenticated users to insert/update/delete
ALTER TABLE IF EXISTS public.call_enquiries DISABLE ROW LEVEL SECURITY;
