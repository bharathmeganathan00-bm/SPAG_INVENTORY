-- Disable RLS on call_enquiries table
-- This allows all authenticated users to read and write without RLS restrictions
ALTER TABLE public.call_enquiries DISABLE ROW LEVEL SECURITY;
