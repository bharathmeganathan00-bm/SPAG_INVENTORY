# Fix: Function 400 Error - Step by Step

## Problem
- ❌ Error: `Failed to load resource: the status of 400`
- ❌ RPC function `generate_call_enquiries` not found or has errors
- ✅ Test data was inserted successfully
- ✅ No customers showing because function isn't running

## Solution: Deploy the Function to Supabase

### Step 1: Open Supabase SQL Editor
1. Go to your Supabase project
2. Click **SQL Editor** (left sidebar)
3. Click **New Query**

### Step 2: Deploy the Fixed Function
1. Open file: `supabase/migrations/fix_generate_call_enquiries_simple.sql`
2. Copy **entire content**
3. Paste into Supabase SQL Editor
4. Click **RUN** (top right)
5. Wait for ✅ success message

### Step 3: Verify Function Created
Run this verification query:
```sql
-- Check if function exists
SELECT routine_name 
FROM information_schema.routines 
WHERE routine_name = 'generate_call_enquiries'
AND routine_schema = 'public';
```

Expected result:
```
routine_name
------------------------
generate_call_enquiries
```

### Step 4: Test Function Manually
Run this in Supabase:
```sql
-- Manually trigger the function
SELECT public.generate_call_enquiries();
```

Expected result:
```
generate_call_enquiries
------------------------
[empty result - function executed successfully]
```

### Step 5: Check if Enquiries Were Created
```sql
-- Verify enquiries were created for test customers
SELECT c.name, c.mobile, COUNT(ce.id) as pending_count
FROM customers c
LEFT JOIN call_enquiries ce ON ce.customer_id = c.id 
  AND ce.call_status = 'pending' 
  AND ce.last_called_at IS NULL
WHERE c.mobile LIKE '9000%'
GROUP BY c.id, c.name, c.mobile
ORDER BY c.name;
```

Expected result:
```
name                           | mobile     | pending_count
-----------------------------------------------------------
Test Customer 1 - Recent       | 9000000001 | 0
Test Customer 2 - 90 Days      | 9000000002 | 1
Test Customer 3 - 120 Days     | 9000000003 | 1
Test Customer 4 - With History | 9000000004 | 1
Test Customer 5 - Multiple     | 9000000005 | 1
```

### Step 6: Refresh Your App
1. Close and reopen **Service Calls** page
2. Should now see: **4 customers with pending services** ✅

---

## If Still Getting 400 Error

### Check 1: Function Exists
Run in Supabase SQL Editor:
```sql
SELECT 1 FROM pg_proc 
WHERE proname = 'generate_call_enquiries' 
AND pronamespace = (SELECT oid FROM pg_namespace WHERE nspname = 'public');
```

If no result → Function doesn't exist → Re-run Step 2

### Check 2: View Function Definition
```sql
-- See what the function looks like
SELECT pg_get_functiondef(oid) 
FROM pg_proc 
WHERE proname = 'generate_call_enquiries'
AND pronamespace = (SELECT oid FROM pg_namespace WHERE nspname = 'public');
```

### Check 3: Check Browser Console
1. Open browser DevTools (F12)
2. Go to **Console** tab
3. Look for detailed error message
4. Scroll up to see full error

### Check 4: Verify Supabase Connection
```sql
-- Simple test to verify DB connection
SELECT NOW();
```

Should return current timestamp. If fails → Supabase connection issue

---

## Complete Workflow Checklist

- [ ] Opened Supabase SQL Editor
- [ ] Copied `fix_generate_call_enquiries_simple.sql` content
- [ ] Pasted into SQL Editor
- [ ] Clicked RUN
- [ ] Got ✅ success (no errors)
- [ ] Ran verification query (function exists)
- [ ] Ran test query (manually triggered function)
- [ ] Checked pending count (4 customers with 1 pending each)
- [ ] Refreshed Service Calls page in app
- [ ] See **"4 customers with pending services"** at top

---

## Alternative: Check RLS Policies

If function exists but still getting 400, might be RLS (Row Level Security) issue:

```sql
-- Check if RLS is blocking the function
SELECT * FROM pg_policies 
WHERE schemaname = 'public' 
AND tablename = 'call_enquiries';
```

If you see policies, make sure RLS allows:
- ✅ SELECT on call_enquiries
- ✅ INSERT on call_enquiries

For testing, you can temporarily disable RLS:
```sql
-- Disable RLS on call_enquiries table (temporary for testing)
ALTER TABLE public.call_enquiries DISABLE ROW LEVEL SECURITY;

-- Then try function again
SELECT public.generate_call_enquiries();

-- Re-enable when done
ALTER TABLE public.call_enquiries ENABLE ROW LEVEL SECURITY;
```

---

## Manual Test (No Function Call)

If you want to manually create the enquiries for Customer 2 (test without function):

```sql
-- Manually create enquiry for Customer 2
INSERT INTO public.call_enquiries (
  customer_id,
  customer_name,
  customer_mobile,
  customer_area,
  phone,
  inquiry_type,
  service_type,
  due_date,
  call_status,
  notes,
  created_at,
  updated_at
) VALUES (
  '00000002-0000-0000-0000-000000000002',
  'Test Customer 2 - 90 Days',
  '9000000002',
  'Test Area B',
  '9000000002',
  'service_call',
  'general_service',
  CURRENT_DATE - INTERVAL '90 days',
  'pending',
  'Manual test enquiry',
  NOW(),
  NOW()
);

-- Verify it was created
SELECT * FROM call_enquiries 
WHERE customer_id = '00000002-0000-0000-0000-000000000002';
```

---

## Quick Debugging Steps

1. **Is the function there?**
   ```sql
   SELECT EXISTS(
     SELECT 1 FROM pg_proc 
     WHERE proname = 'generate_call_enquiries'
   ) as function_exists;
   ```

2. **Does it run without errors?**
   ```sql
   BEGIN;
   SELECT public.generate_call_enquiries();
   ROLLBACK; -- Undo to test again
   ```

3. **Were enquiries actually created?**
   ```sql
   SELECT COUNT(*) FROM call_enquiries 
   WHERE call_status = 'pending';
   ```

4. **Do test customers exist?**
   ```sql
   SELECT COUNT(*) FROM customers 
   WHERE mobile LIKE '9000%';
   ```

---

## Still Stuck?

Check these files:
- ✅ `supabase/migrations/fix_generate_call_enquiries_simple.sql` - Latest function
- ✅ `SERVICE_CALL_TESTING_GUIDE.md` - Full testing guide
- ✅ `test_data_service_calls.sql` - Test data

**Next steps:**
1. Deploy the function (Step 1-5 above)
2. Refresh Service Calls page
3. Should see customers with pending services
4. Click "View Services" to see the enquiries

**If still broken:**
- Share the exact error message from browser console
- Check Supabase logs for database errors
- Verify RLS policies aren't blocking
