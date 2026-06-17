# Cabinet Name is NULL - Visual Guide

## The Problem in 3 Scenarios

### Scenario A: No Cabinet Items in Stock (Most Likely)

```
stock table                      purifiers table           Result
┌─────────────────┐             ┌──────────────────┐
│ category = ...  │             │ model = UUID     │
│ Pump            │──NO JOIN    │ model = NULL     │───► cabinet_name = ❌ NULL
│ Filter          │             └──────────────────┘
│ Electrical      │
│ (NO CABINET!)   │
└─────────────────┘
```

**Fix:** Create a Cabinet in stock first

---

### Scenario B: Cabinets Exist But UUIDs Don't Match

```
stock table                      purifiers table           Result
┌─────────────────────────────┐  ┌──────────────────┐
│ id = ABC123-UUID-ABC123     │  │ model =          │
│ name = Standard Cabinet     │  │ 'XYZ999-UUID'    │───► cabinet_name = ❌ NULL
│                             │  │ (doesn't match)  │     (UUID mismatch)
│ id = DEF456-UUID-DEF456     │  └──────────────────┘
│ name = Premium Cabinet      │
└─────────────────────────────┘
```

**Fix:** Use the correct Cabinet UUID from stock

---

### Scenario C: Correct Setup (Should Work)

```
stock table                      purifiers table           Result
┌─────────────────────────────┐  ┌──────────────────────────┐
│ id = ABC123-UUID-ABC123     │  │ model = ABC123-UUID-ABC  │
│ name = Standard Cabinet     │──JOIN MATCH───────────────►│ cabinet_name = ✅
│ category = Cabinet          │  └──────────────────────────┘ Standard Cabinet
└─────────────────────────────┘
```

---

## Step-by-Step Fix

### 1️⃣ Check What Cabinets Exist
```sql
SELECT id, name FROM stock WHERE category = 'Cabinet';
```

**If empty:** Continue to Step 2
**If has data:** Copy the UUID and go to Step 4

---

### 2️⃣ Create a Cabinet (If Needed)
```sql
INSERT INTO stock (name, category, business, branch, qty, selling_price)
VALUES ('Standard Cabinet', 'Cabinet', 'b2c', 'branch_1', 100, 0)
RETURNING id;
```

**Copy the UUID returned** (looks like: `550e8400-e29b-41d4-a716-446655440000`)

---

### 3️⃣ Delete Old Records With NULL
```sql
DELETE FROM purifiers 
WHERE customer_id IN (
  SELECT id FROM customers WHERE type = 'installation'
);
```

---

### 4️⃣ Create Records With Correct UUID

**Template:**
```sql
INSERT INTO purifiers (customer_id, model, serial_no, installed_date, status)
SELECT 
  c.id,
  'YOUR_CABINET_UUID_HERE',  -- Paste the UUID you copied
  'SN-' || c.customer_id || '-' || c.name,
  c.since::date,
  'active'
FROM customers c
WHERE c.type = 'installation';
```

**Example with real UUID:**
```sql
INSERT INTO purifiers (customer_id, model, serial_no, installed_date, status)
SELECT 
  c.id,
  '550e8400-e29b-41d4-a716-446655440000',  -- Real Cabinet UUID
  'SN-' || c.customer_id || '-' || c.name,
  c.since::date,
  'active'
FROM customers c
WHERE c.type = 'installation';
```

---

### 5️⃣ Verify Success
```sql
SELECT 
  c.customer_id,
  c.name,
  s.name as cabinet_name
FROM customers c
LEFT JOIN purifiers p ON c.id = p.customer_id
LEFT JOIN stock s ON s.id = p.model::uuid
WHERE c.type = 'installation'
LIMIT 10;
```

**Good result** → cabinet_name shows actual names (like "Standard Cabinet")
**Bad result** → cabinet_name still NULL

---

### 6️⃣ Refresh Browser

If Step 5 showed actual cabinet names, refresh and cabinets will display! 🎉

---

## Error When Running Step 3-4?

**Error: "invalid input syntax for type uuid"**
- The UUID format is wrong
- Check it doesn't have extra characters or spaces
- Should look like: `550e8400-e29b-41d4-a716-446655440000`

**Error: "UNIQUE constraint failed"**
- Records already exist
- Run Step 3 first (DELETE old records)
- Then try Step 4 again

---

## Summary

| Current Issue | Solution |
|---------------|----------|
| cabinet_name = NULL | Follow steps 1-6 above |
| "invalid UUID" error | Check UUID format in Step 2 copy |
| Cabinet still not showing after refresh | Verify Step 5 shows actual names |

**Run these in order and cabinets WILL display!** ✅
