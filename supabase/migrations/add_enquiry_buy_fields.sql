-- ============================================================
-- ENQUIRY: fields required for the buy / cart + source flow
-- Run this in the Supabase SQL Editor. Safe to run multiple times.
-- ============================================================

ALTER TABLE IF EXISTS public.call_enquiries
  ADD COLUMN IF NOT EXISTS source         text,                       -- reference / online / banner / offline
  ADD COLUMN IF NOT EXISTS stock_id       uuid,                       -- legacy single-item link (kept for old rows)
  ADD COLUMN IF NOT EXISTS stock_deducted boolean DEFAULT false,      -- whether stock was already reduced
  ADD COLUMN IF NOT EXISTS items          jsonb   DEFAULT '[]'::jsonb;-- [{ stock_id, name, category, qty, price }]

-- Make sure RLS isn't blocking inserts/updates from the app
ALTER TABLE IF EXISTS public.call_enquiries DISABLE ROW LEVEL SECURITY;

-- Quick check
SELECT 'call_enquiries buy fields ready ✓' as status;
