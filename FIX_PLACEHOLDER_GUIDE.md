# Fix Cabinet Showing "PASTE_CABINET_UUID_HERE"

## What Happened

You ran the QUICK_FIX_CABINET.sql, but didn't replace the placeholder:
- `'PASTE_CABINET_UUID_HERE'` was inserted as **literal text** instead of a real cabinet UUID
- This is why you see it showing in the Cabinet column

## Solution - 4 Easy Steps

### Step 1: Delete Wrong Data

Run this in Supabase SQL Editor:
```sql
DELETE FROM purifiers 
WHERE model = 'PASTE_CABINET_UUID_HERE';
```

This removes all the incorrect placeholder records.

### Step 2: See Available Cabinets

Run this to see what cabinets you have:
```sql
SELECT id, name FROM stock WHERE category = 'Cabinet';
```

**You'll see results like:**
```
id                                   | name
-------------------------------------+------------------------
550e8400-e29b-41d4-a716-446655440000 | Standard Cabinet
750e8400-e29b-41d4-a716-446655440001 | Installation Cabinet
850e8400-e29b-41d4-a716-446655440002 | Premium Cabinet
```

**Copy ONE of the UUID values** (the long alphanumeric code in the `id` column)

### Step 3: Create Correct Records

Replace `ACTUAL_CABINET_UUID_HERE` with the UUID you copied from Step 2, then run:

```sql
INSERT INTO purifiers (customer_id, model, serial_no, installed_date, status)
SELECT 
  c.id,
  '550e8400-e29b-41d4-a716-446655440000',  -- <-- Your Cabinet UUID here
  'SN-' || c.customer_id || '-' || c.name,
  c.since::date,
  'active'
FROM customers c
WHERE c.type = 'installation' 
  AND c.id NOT IN (
    SELECT DISTINCT customer_id 
    FROM purifiers 
    WHERE customer_id IS NOT NULL
  );
```

**Example with actual UUID:**
```sql
INSERT INTO purifiers (customer_id, model, serial_no, installed_date, status)
SELECT 
  c.id,
  '550e8400-e29b-41d4-a716-446655440000',  -- Standard Cabinet UUID
  'SN-' || c.customer_id || '-' || c.name,
  c.since::date,
  'active'
FROM customers c
WHERE c.type = 'installation' 
  AND c.id NOT IN (
    SELECT DISTINCT customer_id 
    FROM purifiers 
    WHERE customer_id IS NOT NULL
  );
```

### Step 4: Verify & Refresh

Run this to confirm:
```sql
SELECT 
  c.customer_id,
  c.name,
  s.name as cabinet_name
FROM customers c
LEFT JOIN purifiers p ON c.id = p.customer_id
LEFT JOIN stock s ON s.id = p.model::uuid
WHERE c.type = 'installation'
ORDER BY c.customer_id;
```

You should see actual cabinet names instead of "PASTE_CABINET_UUID_HERE"

Then: **Refresh your browser** - Cabinet names will display! 🎉

---

## If You Don't See Any Cabinets in Step 2

That means your stock table doesn't have Cabinet items yet. You need to add one first:

```sql
INSERT INTO stock (name, category, business, branch, qty, selling_price)
VALUES ('Standard Cabinet', 'Cabinet', 'b2c', 'branch_1', 100, 0)
RETURNING id, name;
```

Then use the returned UUID in the INSERT above.

---

## Quick Reference

| Step | Command | Purpose |
|------|---------|---------|
| 1 | `DELETE FROM purifiers WHERE model = 'PASTE_CABINET_UUID_HERE'` | Remove wrong data |
| 2 | `SELECT id, name FROM stock WHERE category = 'Cabinet'` | Find cabinet UUIDs |
| 3 | `INSERT INTO purifiers...` | Create correct records |
| 4 | `SELECT...` | Verify the fix |

---

## Still Showing "PASTE_CABINET_UUID_HERE"?

Make sure you:
1. ✅ Deleted wrong records (Step 1)
2. ✅ Copied actual UUID from Step 2 (not just copying the text)
3. ✅ Replaced the placeholder in the INSERT statement
4. ✅ Ran the INSERT to create new records
5. ✅ Refreshed browser

Then cabinet names should display! 🚀
