# Quick Fix: 400 Error (5 Minutes)

## The Problem
```
Service Call Page Loads
    ↓
Calls generate_call_enquiries() function
    ↓
❌ 400 Error - Function not found or broken
    ↓
No customers showing on page
```

## The Fix

### 🔧 Step 1: Deploy Function (3 minutes)

**Open Supabase Dashboard:**
```
supabase.co
  → Your Project
    → SQL Editor (left sidebar)
      → New Query
```

**Copy this entire code:**
```
supabase/migrations/fix_generate_call_enquiries_simple.sql
```

**Paste into SQL Editor box**

**Click RUN** (top right button)

✅ Should see green checkmark (success)

---

### ✅ Step 2: Verify Function Works (1 minute)

**Run this test in Supabase:**
```sql
SELECT public.generate_call_enquiries();
```

✅ Should execute with no error

---

### 🔍 Step 3: Check Customers Created (1 minute)

**Run this query in Supabase:**
```sql
SELECT c.name, c.mobile, 
       (SELECT COUNT(*) FROM call_enquiries 
        WHERE customer_id = c.id 
        AND call_status = 'pending') as pending_services
FROM customers c
WHERE c.mobile LIKE '9000%'
ORDER BY c.name;
```

✅ Should show:
```
Test Customer 1 | 9000000001 | 0
Test Customer 2 | 9000000002 | 1  ← Service due!
Test Customer 3 | 9000000003 | 1  ← Service overdue!
Test Customer 4 | 9000000004 | 1  ← 2nd service
Test Customer 5 | 9000000005 | 1  ← 3rd service
```

---

### 🔄 Step 4: Refresh App (30 seconds)

**In your app:**
1. Go to **Service Calls** page
2. Press **F5** or **Refresh** button
3. Wait 2 seconds for page to load

✅ Should now see:
```
"4 customers with pending services"

□ Test Customer 2 - 90 Days       9000000002    1 service
□ Test Customer 3 - 120 Days      9000000003    1 service  
□ Test Customer 4 - With History  9000000004    1 service
□ Test Customer 5 - Multiple      9000000005    1 service
```

---

## That's It! ✅

Now test:
- Click "View Services →" on Customer 2
- Click "📞 Call" button
- Select "No answer"
- Click "Save"
- Status should change to 🟠 ORANGE

---

## If Still Showing 400 Error

### Quick Diagnostic
Run in Supabase to check if function exists:
```sql
SELECT 1 FROM pg_proc 
WHERE proname = 'generate_call_enquiries';
```

**No result?** 
- Function didn't deploy
- Go back to Step 1, copy and run the code again

**Got a number?**
- Function exists, check RLS policies:
```sql
ALTER TABLE public.call_enquiries DISABLE ROW LEVEL SECURITY;
```
Then try Service Calls page again.

---

## Files to Use

1. **Deploy this function:**
   `supabase/migrations/fix_generate_call_enquiries_simple.sql`

2. **Insert test data (if not done):**
   `supabase/migrations/test_data_service_calls.sql`

3. **Full guide:**
   `FIX_400_ERROR_GUIDE.md`

4. **Testing scenarios:**
   `SERVICE_CALL_TESTING_GUIDE.md`

---

## Expected Result After Fix

✅ Service Calls page loads
✅ Shows: "4 customers with pending services"
✅ Can click each customer to see their services
✅ Can call, confirm, and complete services
✅ Status changes: 🔴 RED → 🟠 ORANGE → 🟡 YELLOW → 🟢 GREEN

🎉 System working perfectly!
