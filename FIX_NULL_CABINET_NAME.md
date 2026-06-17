# Cabinet Name is NULL - Root Cause & Complete Fix

## Why Cabinet Names Show as NULL

The `LEFT JOIN` to stock table is **failing** because:

1. **No Cabinet items exist in stock table**, OR
2. **The model values don't match stock IDs**

Result: `cabinet_name` = NULL for all customers

## Solution - Follow These Exact Steps

### Step 1: Check if Cabinet Items Exist

Run this in Supabase SQL Editor:
```sql
SELECT id, name, qty FROM stock WHERE category = 'Cabinet';
```

**Possible Results:**

**Option A: You see Cabinet items**
- Copy the first `id` (UUID) value
- Go to Step 3

**Option B: No results (Empty)**
- You have NO Cabinet items in stock
- Go to Step 2

---

### Step 2: If NO Cabinets - Create One First

Run this to create a Cabinet:
```sql
INSERT INTO stock (name, category, business, branch, qty, selling_price)
VALUES ('Standard Cabinet', 'Cabinet', 'b2c', 'branch_1', 100, 0)
RETURNING id, name;
```

**Copy the returned `id` value** (it's your Cabinet UUID)

---

### Step 3: Delete Old Wrong Records

```sql
DELETE FROM purifiers 
WHERE customer_id IN (
  SELECT id FROM customers 
  WHERE customer_id IN ('SEG006', 'SEG007', 'SEG008', 'SEG009', 'SEG010', 'SEG011', 'SEG012', 'SEG013')
);
```

This removes all the purifiers records that have NULL values.

---

### Step 4: Insert With Correct Cabinet UUID

Replace `YOUR_CABINET_UUID_HERE` with the UUID from Step 1 or Step 2:

```sql
INSERT INTO purifiers (customer_id, model, serial_no, installed_date, status)
SELECT 
  c.id,
  'YOUR_CABINET_UUID_HERE',  -- <-- Paste UUID here (e.g., 550e8400-e29b-41d4-a716-446655440000)
  'SN-' || c.customer_id || '-' || c.name,
  c.since::date,
  'active'
FROM customers c
WHERE c.type = 'installation' 
  AND c.customer_id IN ('SEG006', 'SEG007', 'SEG008', 'SEG009', 'SEG010', 'SEG011', 'SEG012', 'SEG013');
```

**Example (with real UUID):**
```sql
INSERT INTO purifiers (customer_id, model, serial_no, installed_date, status)
SELECT 
  c.id,
  '550e8400-e29b-41d4-a716-446655440000',
  'SN-' || c.customer_id || '-' || c.name,
  c.since::date,
  'active'
FROM customers c
WHERE c.type = 'installation' 
  AND c.customer_id IN ('SEG006', 'SEG007', 'SEG008', 'SEG009', 'SEG010', 'SEG011', 'SEG012', 'SEG013');
```

---

### Step 5: Verify It Worked

```sql
SELECT 
  c.customer_id,
  c.name,
  s.name as cabinet_name,
  p.serial_no
FROM customers c
LEFT JOIN purifiers p ON c.id = p.customer_id
LEFT JOIN stock s ON s.id = p.model::uuid
WHERE c.type = 'installation'
  AND c.customer_id IN ('SEG006', 'SEG007', 'SEG008', 'SEG009', 'SEG010', 'SEG011', 'SEG012', 'SEG013')
ORDER BY c.customer_id;
```

**You should see:**
```
customer_id | name           | cabinet_name       | serial_no
SEG006      | MOHAMAD ALI    | Standard Cabinet   | SN-SEG006-MOHAMAD ALI
SEG007      | SWETHA         | Standard Cabinet   | SN-SEG007-SWETHA
...etc
```

If `cabinet_name` still shows NULL, go to **Troubleshooting** below.

---

### Step 6: Refresh Browser

Cabinets should now display in the Cabinet column! 🎉

---

## Troubleshooting

### Problem: Still getting NULL for cabinet_name

Run this diagnostic:
```sql
SELECT 
  c.customer_id,
  p.model,
  s.id as stock_id,
  s.name
FROM customers c
LEFT JOIN purifiers p ON c.id = p.customer_id
LEFT JOIN stock s ON s.id = p.model::uuid
WHERE c.customer_id IN ('SEG006', 'SEG007')
LIMIT 5;
```

**If model shows NULL:**
- The INSERT failed - check error messages
- Try Step 4 again

**If model shows a value but cabinet_name is NULL:**
- The UUID doesn't match any stock item
- Check that you copied the UUID correctly
- Make sure it's wrapped in quotes: `'550e8400...'` (not `550e8400...`)

### Problem: "invalid input syntax for type uuid"

This means the value in `p.model` is not a valid UUID format.

Run this to see what's stored:
```sql
SELECT DISTINCT p.model FROM purifiers p LIMIT 10;
```

If you see product codes like "CR-500", your model field stores codes, not UUIDs. Contact for next steps.

---

## Quick Summary

| Step | Do This |
|------|---------|
| 1 | Check if Cabinet exists: `SELECT ... FROM stock WHERE category = 'Cabinet'` |
| 2 | If no Cabinet, create one |
| 3 | Delete old wrong records |
| 4 | INSERT with correct Cabinet UUID |
| 5 | Verify with SELECT query |
| 6 | Refresh browser |

The Cabinet names will display once you complete all steps! ✅
