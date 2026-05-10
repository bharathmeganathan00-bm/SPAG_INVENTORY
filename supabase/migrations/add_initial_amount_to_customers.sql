-- Add total_amount and initial_amount fields to customers table for EMI tracking
ALTER TABLE customers
ADD COLUMN IF NOT EXISTS total_amount numeric(10,2) DEFAULT 0;

ALTER TABLE customers
ADD COLUMN IF NOT EXISTS initial_amount numeric(10,2) DEFAULT 0;

-- Create indexes for faster queries
CREATE INDEX IF NOT EXISTS idx_customers_total_amount ON customers(total_amount);
CREATE INDEX IF NOT EXISTS idx_customers_initial_amount ON customers(initial_amount);

-- Add comments for documentation
COMMENT ON COLUMN customers.total_amount IS 'Total amount for the purifier system';
COMMENT ON COLUMN customers.initial_amount IS 'Initial amount paid by customer. EMI pending = total_amount - initial_amount';

-- Populate existing customers from their latest service_call if available
UPDATE customers c
SET 
  total_amount = COALESCE(c.total_amount, (
    SELECT sc.total_amount 
    FROM service_calls sc 
    WHERE sc.customer_id = c.id 
    ORDER BY sc.call_datetime DESC 
    LIMIT 1
  ), 0),
  initial_amount = COALESCE(c.initial_amount, (
    SELECT sc.received_amount 
    FROM service_calls sc 
    WHERE sc.customer_id = c.id 
    ORDER BY sc.call_datetime DESC 
    LIMIT 1
  ), 0)
WHERE total_amount IS NULL OR total_amount = 0;

