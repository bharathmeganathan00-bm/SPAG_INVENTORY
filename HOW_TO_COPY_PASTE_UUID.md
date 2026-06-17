# Fix: "invalid input syntax for type uuid: PASTE_UUID_HERE"

## The Problem

You copied the SQL file with the placeholder `'PASTE_UUID_HERE'` and ran it directly. PostgreSQL tried to treat this literal text as a UUID and failed.

## The Solution: 3 Simple Steps

### Step 1: Get a Real Cabinet UUID

Run this query:
```sql
SELECT id, name FROM stock WHERE category = 'Cabinet' LIMIT 1;
```

**You'll see results like:**
```
id                                   | name
-------------------------------------+------------------
550e8400-e29b-41d4-a716-446655440000 | Standard Cabinet
```

**👉 Copy the `id` value** (the long string): `550e8400-e29b-41d4-a716-446655440000`

---

### Step 2: Copy the Template Below

```sql
INSERT INTO purifiers (customer_id, model, serial_no, installed_date, status)
SELECT 
  c.id,
  'PASTE_THE_UUID_YOU_COPIED_HERE',  -- Replace this entire text with your UUID
  'SN-' || c.customer_id || '-' || c.name,
  c.since::date,
  'active'
FROM customers c
WHERE c.type = 'installation';
```

---

### Step 3: Replace the Placeholder

**Template:** `'PASTE_THE_UUID_YOU_COPIED_HERE'`

**Your UUID:** `550e8400-e29b-41d4-a716-446655440000`

**Result:** `'550e8400-e29b-41d4-a716-446655440000'`

---

### Final Query (Example)

```sql
INSERT INTO purifiers (customer_id, model, serial_no, installed_date, status)
SELECT 
  c.id,
  '550e8400-e29b-41d4-a716-446655440000',  -- ✅ Actual UUID
  'SN-' || c.customer_id || '-' || c.name,
  c.since::date,
  'active'
FROM customers c
WHERE c.type = 'installation';
```

Run this and it should work! ✅

---

## Step-by-Step Screenshots

### Query 1: Get UUID
```
Run:  SELECT id, name FROM stock WHERE category = 'Cabinet' LIMIT 1;

Result:
┌──────────────────────────────────────┬──────────────────┐
│ id                                   │ name             │
├──────────────────────────────────────┼──────────────────┤
│ 550e8400-e29b-41d4-a716-446655440000 │ Standard Cabinet │
└──────────────────────────────────────┴──────────────────┘

COPY: 550e8400-e29b-41d4-a716-446655440000
```

### Query 2: Insert with Real UUID
```
Run:  
INSERT INTO purifiers (...) SELECT c.id, '550e8400-e29b-41d4-a716-446655440000', ...

Result: ✅ Query successful
```

### Query 3: Verify
```
Run:  SELECT c.customer_id, c.name, s.name as cabinet_name ...

Result:
┌─────────────┬──────────┬──────────────────┐
│customer_id  │ name     │ cabinet_name     │
├─────────────┼──────────┼──────────────────┤
│ SEG006      │ MOHAMAD  │ Standard Cabinet │
│ SEG007      │ SWETHA   │ Standard Cabinet │
└─────────────┴──────────┴──────────────────┘

✅ Shows actual names, NOT NULL!
```

---

## Common Mistakes to Avoid

❌ **Wrong:** `'PASTE_UUID_HERE'` (literal text)  
✅ **Right:** `'550e8400-e29b-41d4-a716-446655440000'` (actual UUID)

❌ **Wrong:** Missing quotes: `550e8400-e29b-41d4-a716-446655440000`  
✅ **Right:** With quotes: `'550e8400-e29b-41d4-a716-446655440000'`

❌ **Wrong:** Extra spaces: `' 550e8400-e29b-41d4-a716-446655440000 '`  
✅ **Right:** No extra spaces: `'550e8400-e29b-41d4-a716-446655440000'`

---

## Use This File

👉 Use **STEP_BY_STEP_FIX.sql** instead

It has queries marked with numbers showing exactly which ones to run in order!

---

## Summary

| Do This | Example |
|---------|---------|
| 1. Get UUID | Run: `SELECT id FROM stock WHERE category = 'Cabinet'` |
| 2. Copy UUID | `550e8400-e29b-41d4-a716-446655440000` |
| 3. Replace placeholder | Change `'PASTE_UUID_HERE'` to `'550e8400-e29b-41d4-a716-446655440000'` |
| 4. Run INSERT | Copy full INSERT with your UUID |
| 5. Verify | Cabinet names should show (not NULL) |
| 6. Refresh browser | See cabinets in table! |

**Run STEP_BY_STEP_FIX.sql for guided instructions!** 📄
