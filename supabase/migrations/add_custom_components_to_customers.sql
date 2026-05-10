-- Add custom_components JSONB column to customers table
ALTER TABLE customers 
ADD COLUMN IF NOT EXISTS custom_components jsonb DEFAULT '{}'::jsonb;
