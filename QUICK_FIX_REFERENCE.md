# Quick Reference - Exact Steps to Fix

## 30-Second Fix

### Step A: Copy Function
```
File: supabase/migrations/deploy_generate_call_enquiries.sql
Action: Select ALL (Ctrl+A) → Copy (Ctrl+C)
```

### Step B: Deploy to Supabase
```
1. Open: https://app.supabase.com
2. Select your project
3. Click: SQL Editor
4. Click: New Query
5. Paste: Ctrl+V
6. Run: Ctrl+Enter
```

### Step C: Verify
```
Look for: Green checkmark at bottom
Success message: "Function created successfully"
```

### Step D: Refresh App
```
Press: F5
Go to: Service Calls page
Expected: 4 customers showing
```

---

## If 400 Error Still Shows

### Quick Debug (Copy-Paste These One at a Time in Supabase)

```sql
-- Test 1: Function exists?
SELECT 1 FROM pg_proc WHERE proname = 'generate_call_enquiries';
-- Expected: See a number (1)

-- Test 2: Function works?
SELECT public.generate_call_enquiries();
-- Expected: No error

-- Test 3: Services created?
SELECT COUNT(*) FROM call_enquiries WHERE customer_id IN 
  (SELECT id FROM customers WHERE mobile LIKE '9000%');
-- Expected: See a number > 0
```

---

## Backup: If Function Won't Deploy

### Manually Create Test Services
```sql
-- Copy-paste this entire block into Supabase SQL Editor

INSERT INTO call_enquiries (
  customer_id, customer_name, customer_mobile, customer_area, phone,
  inquiry_type, service_type, due_date, call_status, created_at, updated_at
) VALUES
('00000002-0000-0000-0000-000000000002', 'Test Customer 2 - 90 Days', '9000000002', 
 'Test Area B', '9000000002', 'service_call', 'general_service', 
 CURRENT_DATE - INTERVAL '90 days', 'pending', NOW(), NOW()),
('00000003-0000-0000-0000-000000000003', 'Test Customer 3 - 120 Days', '9000000003',
 'Test Area C', '9000000003', 'service_call', 'general_service',
 CURRENT_DATE - INTERVAL '120 days', 'pending', NOW(), NOW()),
('00000004-0000-0000-0000-000000000004', 'Test Customer 4 - With History', '9000000004',
 'Test Area D', '9000000004', 'service_call', 'general_service',
 CURRENT_DATE - INTERVAL '110 days', 'pending', NOW(), NOW()),
('00000005-0000-0000-0000-000000000005', 'Test Customer 5 - Multiple', '9000000005',
 'Test Area E', '9000000005', 'service_call', 'general_service',
 CURRENT_DATE - INTERVAL '90 days', 'pending', NOW(), NOW());

-- Then refresh app
```

---

## Full Reference Files

| Urgent | File | Use When |
|--------|------|----------|
| 🔴 | `FIX_NOW_400_ERROR.md` | 400 error happening |
| 📋 | `DEPLOY_FUNCTION_STEP_BY_STEP.md` | Need detailed guide |
| ⚙️ | `deploy_generate_call_enquiries.sql` | Deploy the function |
| 🧪 | `test_data_service_calls.sql` | Insert test data |

---

## What Should Happen

### Current State ❌
```
Service Calls page
    ↓
Try to call generate_call_enquiries()
    ↓
400 Bad Request error
    ↓
No customers showing
```

### After Fix ✅
```
Service Calls page
    ↓
Try to call generate_call_enquiries()
    ↓
✅ Function runs silently
    ↓
Shows 4 customers with pending services
```

---

**Go deploy the function now! You've got this! 💪**
