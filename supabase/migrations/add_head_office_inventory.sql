-- ============================================================
-- ADD HEAD OFFICE INVENTORY SUPPORT
-- ============================================================

-- Insert head_office branch into branches table (if exists)
INSERT INTO branches (id, name) 
VALUES ('head_office', 'Head Office') 
ON CONFLICT (id) DO NOTHING;

-- Create index for head_office queries
CREATE INDEX IF NOT EXISTS idx_stock_branch_head_office ON stock(branch) WHERE branch = 'head_office';

-- Ensure all existing stock entries have either head_office or branch_1
-- This is safe because branch already defaults to 'branch_1' in the schema
