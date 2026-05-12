-- ============================================================
-- ADD BRANCH SYSTEM SUPPORT
-- Run this migration in Supabase SQL Editor
-- ============================================================

-- Create branches table
CREATE TABLE IF NOT EXISTS branches (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Insert default branches
INSERT INTO branches (id, name) VALUES ('branch_1', 'Branch 1') ON CONFLICT (id) DO NOTHING;

-- Add branch column to stock table
ALTER TABLE stock ADD COLUMN IF NOT EXISTS branch TEXT DEFAULT 'branch_1';

-- Add branch column to customers table
ALTER TABLE customers ADD COLUMN IF NOT EXISTS branch TEXT DEFAULT 'branch_1';

-- Add branch column to bag_stock table
ALTER TABLE bag_stock ADD COLUMN IF NOT EXISTS branch TEXT DEFAULT 'branch_1';

-- Add branch column to service_calls table
ALTER TABLE service_calls ADD COLUMN IF NOT EXISTS branch TEXT DEFAULT 'branch_1';

-- Create indexes for better query performance
CREATE INDEX IF NOT EXISTS idx_stock_branch ON stock(branch);
CREATE INDEX IF NOT EXISTS idx_customers_branch ON customers(branch);
CREATE INDEX IF NOT EXISTS idx_bag_stock_branch ON bag_stock(branch);
CREATE INDEX IF NOT EXISTS idx_service_calls_branch ON service_calls(branch);

-- Optional: Add branch column to other related tables for consistency
ALTER TABLE stock_movements ADD COLUMN IF NOT EXISTS branch TEXT DEFAULT 'branch_1';
ALTER TABLE update_log ADD COLUMN IF NOT EXISTS branch TEXT DEFAULT 'branch_1';
