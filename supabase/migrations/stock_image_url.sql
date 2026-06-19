-- ============================================================
-- Product image for inventory items.
-- Stores a small compressed image as a data URL (no storage bucket needed).
-- Run once in Supabase -> SQL Editor. Safe to re-run.
-- ============================================================
alter table public.stock add column if not exists image_url text;

notify pgrst, 'reload schema';

select 'stock.image_url ready ✓' as status;
