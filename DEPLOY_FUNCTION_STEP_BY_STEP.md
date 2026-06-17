# Deploy Function - Step by Step (Fix 400 Error)

## The Real Issue
The function `generate_call_enquiries()` needs to be deployed to your Supabase database. The 400 error means the function doesn't exist or has permission issues.

---

## ✅ Complete Deployment Steps

### Step 1: Prepare (30 seconds)
1. Open Supabase Dashboard: `https://app.supabase.com`
2. Select your project
3. Click **SQL Editor** (left sidebar)
4. Click **"New Query"** (top right)

### Step 2: Copy the Function Code (30 seconds)
1. Open file: `supabase/migrations/deploy_generate_call_enquiries.sql`
2. Select **ALL** text (Ctrl+A)
3. Copy (Ctrl+C)

### Step 3: Paste into Supabase (15 seconds)
1. Click in the SQL Editor text area
2. Paste the code (Ctrl+V)
3. You should see the complete SQL function code

### Step 4: Execute the Function Deployment (15 seconds)
1. Click **"RUN"** button (top right, or Ctrl+Enter)
2. Wait 3-5 seconds for execution
3. Look at the bottom of the screen for result

**Expected Result:**
```
Query successful (5ms)

status
Function created successfully
```

✅ If you see this, the function is deployed!

### Step 5: Verify Function Exists (30 seconds)

**Run this verification query in Supabase:**
```sql
SELECT routine_name, routine_type
FROM information_schema.routines
WHERE routine_schema = 'public'
AND routine_name = 'generate_call_enquiries';
```

**Expected Result:**
```
routine_name              | routine_type
generate_call_enquiries   | FUNCTION
```

✅ If you see this row, function exists!

### Step 6: Test the Function (30 seconds)

**Run this test in Supabase:**
```sql
SELECT public.generate_call_enquiries();
```

**Expected Result:**
```
generate_call_enquiries
(returns nothing - success!)
```

✅ If no error appears, function works!

### Step 7: Check if Enquiries Were Created (1 minute)

**Run this query in Supabase:**
```sql
SELECT c.name, c.mobile, 
       COUNT(ce.id) as pending_services
FROM customers c
LEFT JOIN call_enquiries ce 
  ON ce.customer_id = c.id 
  AND ce.call_status = 'pending'
  AND ce.last_called_at IS NULL
WHERE c.mobile LIKE '9000%'
GROUP BY c.id, c.name, c.mobile
ORDER BY c.name;
```

**Expected Result (if test data inserted):**
```
name                           | mobile     | pending_services
Test Customer 2 - 90 Days      | 9000000002 | 1
Test Customer 3 - 120 Days     | 9000000003 | 1
Test Customer 4 - With History | 9000000004 | 1
Test Customer 5 - Multiple     | 9000000005 | 1
```

✅ Services showing = function working!

### Step 8: Refresh Your App (1 minute)
1. Go to **Service Calls** page in your app
2. Press **F5** or click **Refresh**
3. Wait 2 seconds for page to load
4. Should see customers listed

✅ Page loads without error = Success!

---

## Troubleshooting - If Still Getting 400 Error

### Check 1: Did the Deployment Script Run?
```sql
-- See all functions in public schema
SELECT routine_name 
FROM information_schema.routines
WHERE routine_schema = 'public'
ORDER BY routine_name;
```

If `generate_call_enquiries` not in list → Function wasn't created

**Fix:** Go back to Step 2-4 and make sure you:
- Copy the **entire** content of `deploy_generate_call_enquiries.sql`
- Paste it **all** into Supabase SQL Editor
- Click **RUN** (not Run Query button if available)

### Check 2: Does Supabase Show Errors?
Look at the bottom of SQL Editor after clicking RUN:
- **Green checkmark** = Success ✅
- **Red X** = Error ❌

If error, read the message carefully. Common errors:
- `syntax error` - Copy-paste issue
- `already exists` - Function already created (that's OK)
- `permission denied` - RLS policy issue

### Check 3: Check Your Project's Functions
In Supabase Dashboard:
1. Click **Database** (left sidebar)
2. Click **Functions** (tab)
3. Should see `generate_call_enquiries` listed
4. Click it to see details

If not in the list → Function not deployed yet

### Check 4: Manually Bypass and Test

**Temporarily skip auto-generation in app:**

The page now handles the 400 error gracefully - it will still show customers even if function fails. 

But if you want to manually create test services:
```sql
-- Manually create 1 service for Customer 2
INSERT INTO public.call_enquiries (
  customer_id, customer_name, customer_mobile, customer_area,
  phone, inquiry_type, service_type, due_date, call_status, created_at, updated_at
)
VALUES (
  '00000002-0000-0000-0000-000000000002',
  'Test Customer 2 - 90 Days',
  '9000000002',
  'Test Area B',
  '9000000002',
  'service_call',
  'general_service',
  CURRENT_DATE - INTERVAL '90 days',
  'pending',
  NOW(),
  NOW()
);
```

Then refresh your app → Should see Customer 2 with 1 pending service

---

## If Function is Deployed But Still 400 Error

### Clear Your Browser Cache
1. Press **F12** (DevTools)
2. Click **Application** tab
3. Click **Clear Site Data**
4. Close and reopen browser
5. Try Service Calls page again

### Check Supabase Status
Go to: `https://status.supabase.com`
- Check if any incidents are active
- Check if API is green

### Contact Supabase Support
If function is deployed but still getting 400:
- Share the error from browser console
- Include your project URL
- Mention you deployed function `generate_call_enquiries()`

---

## Summary Checklist

- [ ] Opened Supabase SQL Editor
- [ ] Copied `deploy_generate_call_enquiries.sql` (all content)
- [ ] Pasted into SQL Editor
- [ ] Clicked RUN
- [ ] Got success message (green checkmark)
- [ ] Ran verification query (function_exists check)
- [ ] Ran test query (public.generate_call_enquiries())
- [ ] Checked pending services count (shows 1 for test customers)
- [ ] Refreshed app (F5)
- [ ] Service Calls page loads without error
- [ ] See customers with pending services

✅ All checked = System ready!

---

## Final Verification in Your App

### What You Should See on Service Calls Page:

**If test data was inserted:**
```
"4 customers with pending services"

□ Test Customer 2 - 90 Days       9000000002   1 service
□ Test Customer 3 - 120 Days      9000000003   1 service
□ Test Customer 4 - With History  9000000004   1 service
□ Test Customer 5 - Multiple      9000000005   1 service
```

### What You Can Do:
1. ✅ Click "View Services →" on each customer
2. ✅ Click "📞 Call" button
3. ✅ Select call result
4. ✅ Status changes from 🔴 to 🟠
5. ✅ Confirm service
6. ✅ Complete service
7. ✅ Status becomes 🟢 GREEN

---

## Still Stuck?

**Quick diagnostic:**
Run these in Supabase SQL Editor, one at a time:

```sql
-- 1. Check if function exists
SELECT 1 FROM pg_proc 
WHERE proname = 'generate_call_enquiries';

-- 2. Check if test customers exist
SELECT COUNT(*) FROM customers WHERE mobile LIKE '9000%';

-- 3. Check if any services exist
SELECT COUNT(*) FROM call_enquiries;

-- 4. Check RLS status
SELECT * FROM pg_tables 
WHERE tablename = 'call_enquiries';

-- 5. Manually run function
SELECT public.generate_call_enquiries();
```

**Share the results and I can diagnose the issue!**
