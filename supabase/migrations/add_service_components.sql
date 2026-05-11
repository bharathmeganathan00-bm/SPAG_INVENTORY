-- Add service_components table to track components installed/replaced in each service
CREATE TABLE IF NOT EXISTS service_components (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  job_id UUID REFERENCES jobs(id) ON DELETE CASCADE,
  service_call_id UUID REFERENCES service_calls(id) ON DELETE CASCADE,
  customer_id UUID REFERENCES customers(id) ON DELETE CASCADE,
  components JSONB DEFAULT '{}',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Add service_components column to jobs table to store component data
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS components_installed JSONB DEFAULT '{}';

-- Add notes column to jobs table for service-specific notes
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS service_notes TEXT DEFAULT '';

-- Index for faster queries
CREATE INDEX IF NOT EXISTS idx_service_components_job_id ON service_components(job_id);
CREATE INDEX IF NOT EXISTS idx_service_components_service_call_id ON service_components(service_call_id);
CREATE INDEX IF NOT EXISTS idx_service_components_customer_id ON service_components(customer_id);
