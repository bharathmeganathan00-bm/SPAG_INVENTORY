-- Add component selection fields to customers table
ALTER TABLE customers 
ADD COLUMN IF NOT EXISTS cabinet uuid REFERENCES stock(id),
ADD COLUMN IF NOT EXISTS membrane uuid REFERENCES stock(id),
ADD COLUMN IF NOT EXISTS pump uuid REFERENCES stock(id),
ADD COLUMN IF NOT EXISTS pre_carbon uuid REFERENCES stock(id),
ADD COLUMN IF NOT EXISTS sediment uuid REFERENCES stock(id),
ADD COLUMN IF NOT EXISTS post_carbon uuid REFERENCES stock(id),
ADD COLUMN IF NOT EXISTS alkaline boolean DEFAULT false,
ADD COLUMN IF NOT EXISTS copper boolean DEFAULT false;
