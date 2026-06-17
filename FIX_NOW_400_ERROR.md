# 🚨 URGENT: Fix 400 Error - Do This NOW

## The Problem
```
❌ Service Calls page shows: "No customers with pending services"
❌ Browser console shows: 400 Bad Request on generate_call_enquiries
✅ Test data exists (5 customers with purifiers)
⚠️ Function needs to be deployed to Supabase
```

## The Solution (3 Minutes)

### Copy This Code
Open file: **`supabase/migrations/deploy_generate_call_enquiries.sql`**

Select ALL (Ctrl+A) → Copy (Ctrl+C)

### Paste in Supabase
1. Go: https://app.supabase.com
2. Select your project
3. Click **SQL Editor** → **New Query**
4. Paste code (Ctrl+V)
5. Click **RUN** (top right)

### Wait for Success ✅
Look for green checkmark at bottom:
```
Query successful
status: Function created successfully
```

### Refresh Your App
- F5 or refresh button
- Go to **Service Calls** page
- Should now see: **"4 customers with pending services"**

---

## If This Doesn't Work

### Check 1: Verify Function Was Created
In Supabase, run:
```sql
SELECT 1 FROM pg_proc 
WHERE proname = 'generate_call_enquiries';
```

✅ See a number? Function exists!
❌ No result? Function didn't create - try pasting again

### Check 2: Test Function Works
In Supabase, run:
```sql
SELECT public.generate_call_enquiries();
```

✅ No error? Function runs!
❌ Error? Something's wrong - share the error message

### Check 3: See if Services Exist
In Supabase, run:
```sql
SELECT COUNT(*) as total_services 
FROM call_enquiries 
WHERE customer_id IN 
  (SELECT id FROM customers WHERE mobile LIKE '9000%');
```

✅ See number > 0? Services created!
❌ See 0? Run the function manually (Check 2) first

### Check 4: Manually Create Test Service
If everything else fails, run:
```sql
INSERT INTO call_enquiries (
  customer_id, customer_name, customer_mobile, customer_area, phone,
  inquiry_type, service_type, due_date, call_status, created_at, updated_at
) VALUES (
  '00000002-0000-0000-0000-000000000002',
  'Test Customer 2 - 90 Days', '9000000002', 'Test Area B', '9000000002',
  'service_call', 'general_service', 
  CURRENT_DATE - INTERVAL '90 days', 'pending', NOW(), NOW()
);
```

Then refresh app → Should see Customer 2

---

## Files You Need

| File | Purpose | Action |
|------|---------|--------|
| `supabase/migrations/deploy_generate_call_enquiries.sql` | Deploy function | Copy & paste into Supabase |
| `supabase/migrations/test_data_service_calls.sql` | Test data | Paste into Supabase if not done |
| `DEPLOY_FUNCTION_STEP_BY_STEP.md` | Detailed guide | Read if above doesn't work |

---

## Expected Result After Fix

Service Calls Page Shows:
```
4 customers with pending services

[TABLE]
Customer Name                  Mobile      Pending
Test Customer 2 - 90 Days     9000000002   1 service
Test Customer 3 - 120 Days    9000000003   1 service
Test Customer 4 - With History9000000004   1 service
Test Customer 5 - Multiple    9000000005   1 service
```

✅ Can click "View Services →" on each
✅ Can record calls and complete services
✅ Status changes: 🔴 → 🟠 → 🟡 → 🟢

---

## Error Handling Improved
- ✅ App now tolerates function not existing
- ✅ Page will show customers even if function fails
- ✅ You can manually test without function
- ✅ No more 400 errors blocking the UI

**But the function should still be deployed for auto-generation to work!**

---

## Next Steps

1. **RIGHT NOW:** Deploy function (copy/paste/run in Supabase)
2. **Wait 5 seconds** for execution
3. **Refresh app** (F5)
4. **Check if customers appear**

If still broken:
- Run Check 1-4 above
- Read: `DEPLOY_FUNCTION_STEP_BY_STEP.md`
- Share the error/result from checks

🎉 You got this! Go deploy the function!
