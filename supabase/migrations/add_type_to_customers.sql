-- Add type column to customers table
ALTER TABLE customers ADD COLUMN type VARCHAR(50) DEFAULT 'service';

-- Add comment
COMMENT ON COLUMN customers.type IS 'Customer type: installation (for new purifier setups) or service (for existing customers)';
