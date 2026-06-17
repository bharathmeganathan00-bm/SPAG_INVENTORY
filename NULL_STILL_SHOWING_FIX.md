# Cabinet Name Still NULL - Complete Diagnostic & Fix

## Status

Cabinet names are **still NULL** for ALL customers (SEG001-SEG013). This means one of these happened:

1. ❌ The INSERT query didn't run
2. ❌ The INSERT ran but failed silently
3. ❌ Cabinets don't exist in stock table
4. ❌ UUIDs don't match

---

## Solution: Run Diagnostic Queries

### Query 1: Check if Cabinets Exist

```sql
SELECT COUNT(*) as total_cabinets, STRING_AGG(name, ', ') as cabinet_names
FROM stock WHERE category = 'Cabinet';
```

**Possible Results:**

**Result A:** `total_cabinets = 0`
- ❌ You have NO Cabinet items in stock!
- **Action:** Create one first (see below)

**Result B:** `total_cabinets = 1` or more
- ✅ Cabinets exist
- **Action:** Continue to Query 2

---

### Query 2: Check Purifiers Table

```sql
SELECT COUNT(*) as total_purifiers FROM purifiers;
```

**Possible Results:**

**Result A:** `0`
- ❌ Purifiers table is EMPTY!
- The INSERT didn't run
- **Action:** Run ULTRA_SIMPLE_FIX.sql again

**Result B:** Number > 0
- ✅ Records exist
- **Action:** Continue to Query 3

---

### Query 3: See What's Actually in Purifiers

```sql
SELECT p.id, p.customer_id, p.model, p.serial_no FROM purifiers LIMIT 10;
```

**Check the `model` column:**

**Result A:** `model = NULL`
- ❌ NULL values!
- **Action:** Delete and re-insert correctly

**Result B:** `model = 'PASTE_UUID_HERE'` (literal text)
- ❌ Placeholder wasn't replaced!
- **Action:** Delete and re-insert with real UUID

**Result C:** `model = '550e8400-...'` (looks like UUID)
- ✅ Real UUIDs are there
- **Action:** Continue to Query 4

---

### Query 4: Test the JOIN

```sql
SELECT 
  p.model,
  s.id,
  s.name,
  CASE 
    WHEN p.model::uuid = s.id THEN '✅ MATCH'
    ELSE '❌ NO MATCH'
  END as status
FROM purifiers p
LEFT JOIN stock s ON p.model::uuid = s.id
WHERE s.category = 'Cabinet'
LIMIT 5;
```

**Check the `status` column:**

**Result A:** All `❌ NO MATCH`
- ❌ UUIDs don't match!
- Stock table IDs don't match purifiers.model
- **Action:** Delete purifiers and re-insert with correct UUID

**Result B:** All `✅ MATCH`
- ✅ JOIN works!
- But still showing NULL = Something else is wrong
- **Action:** Check Customers.jsx code

---

## If Cabinets Don't Exist (Result A from Query 1)

### Create a Cabinet

```sql
INSERT INTO stock (name, category, business, branch, qty, selling_price)
VALUES ('Standard Cabinet', 'Cabinet', 'b2c', 'branch_1', 100, 0)
RETURNING id, name;
```

**Copy the returned `id`** (your Cabinet UUID)

---

## If Purifiers Table is Empty (Result A from Query 2)

### Complete Fix

```sql
-- Step 1: Get Cabinet UUID
SELECT id FROM stock WHERE category = 'Cabinet' LIMIT 1;

-- Copy the UUID result, then:

-- Step 2: Delete old records
DELETE FROM purifiers 
WHERE customer_id IN (
  SELECT id FROM customers WHERE type = 'installation'
);

-- Step 3: Insert with REAL UUID
INSERT INTO purifiers (customer_id, model, serial_no, installed_date, status)
SELECT 
  c.id,
  '550e8400-e29b-41d4-a716-446655440000',  -- ← REPLACE with UUID from Step 1
  'SN-' || c.customer_id || '-' || c.name,
  c.since::date,
  'active'
FROM customers c
WHERE c.type = 'installation';

-- Step 4: Verify
SELECT c.customer_id, s.name as cabinet_name
FROM customers c
LEFT JOIN purifiers p ON c.id = p.customer_id
LEFT JOIN stock s ON s.id = p.model::uuid
WHERE c.type = 'installation'
ORDER BY c.customer_id;
```

---

## If UUIDs Don't Match (Result A from Query 4)

### Fix the Data

```sql
-- First, see what UUIDs are actually in purifiers
SELECT DISTINCT model FROM purifiers LIMIT 10;

-- Then see what Cabinet UUIDs are in stock
SELECT id, name FROM stock WHERE category = 'Cabinet';

-- If they don't match, delete and re-insert:
DELETE FROM purifiers 
WHERE customer_id IN (
  SELECT id FROM customers WHERE type = 'installation'
);

-- Insert with CORRECT Cabinet UUID
INSERT INTO purifiers (customer_id, model, serial_no, installed_date, status)
SELECT 
  c.id,
  (SELECT id FROM stock WHERE category = 'Cabinet' LIMIT 1)::text,  -- Auto-select first Cabinet
  'SN-' || c.customer_id || '-' || c.name,
  c.since::date,
  'active'
FROM customers c
WHERE c.type = 'installation';
```

---

## Quick Action Plan

1. **Run FULL_DIAGNOSTIC.sql** (all 5 queries)
2. **Read the results**
3. **Pick the fix that matches your result**
4. **Run that fix**
5. **Re-run the verification query**
6. **Refresh browser**

---

## Files

- **FULL_DIAGNOSTIC.sql** - Run this first to see what's wrong
- **ULTRA_SIMPLE_FIX.sql** - If purifiers is empty
- This file (you're reading it) - Explains what to do based on diagnostic results

---

## Next Steps

1. Open Supabase SQL Editor
2. Run: `FULL_DIAGNOSTIC.sql`
3. Screenshot the results
4. Tell me what each query returned
5. I'll tell you exactly which fix to run

**Don't run anything else yet** - The diagnostic will show us exactly what's wrong! 🔍
