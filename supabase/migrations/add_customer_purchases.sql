-- ============================================================
-- ADD CUSTOMER PURCHASES TRACKING
-- Run this migration in Supabase SQL Editor
-- ============================================================

-- Create customer_purchases table to track products purchased by customers
CREATE TABLE IF NOT EXISTS customer_purchases (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  stock_id UUID NOT NULL REFERENCES stock(id) ON DELETE CASCADE,
  stock_name TEXT NOT NULL,
  category TEXT DEFAULT 'General',
  quantity INT NOT NULL,
  unit_price NUMERIC(10,2) NOT NULL,
  total_price NUMERIC(10,2) NOT NULL,
  branch TEXT DEFAULT 'branch_1',
  notes TEXT DEFAULT '',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  created_by UUID
);

-- Create indexes for better query performance
CREATE INDEX IF NOT EXISTS idx_customer_purchases_customer_id ON customer_purchases(customer_id);
CREATE INDEX IF NOT EXISTS idx_customer_purchases_stock_id ON customer_purchases(stock_id);
CREATE INDEX IF NOT EXISTS idx_customer_purchases_branch ON customer_purchases(branch);
CREATE INDEX IF NOT EXISTS idx_customer_purchases_created_at ON customer_purchases(created_at);

-- Add purchase tracking to stock_movements (optional: comment out if not needed)
ALTER TABLE stock_movements ADD COLUMN IF NOT EXISTS customer_id UUID REFERENCES customers(id) ON DELETE SET NULL;
ALTER TABLE stock_movements ADD COLUMN IF NOT EXISTS purchase_id UUID REFERENCES customer_purchases(id) ON DELETE SET NULL;

-- Create index for tracking movements
CREATE INDEX IF NOT EXISTS idx_stock_movements_customer ON stock_movements(customer_id);
CREATE INDEX IF NOT EXISTS idx_stock_movements_purchase ON stock_movements(purchase_id);
