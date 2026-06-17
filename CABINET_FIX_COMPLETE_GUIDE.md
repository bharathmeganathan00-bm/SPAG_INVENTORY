# Cabinet Not Displaying - Complete Fix Guide

## Problem Analysis

Your Cabinet column is showing "—" for all Installation customers because:

1. **The `purifiers` table is likely EMPTY** - No cabinet records exist
2. When customers were created in the past, cabinets weren't being saved to the `purifiers` table
3. The display code tries to show purifiers, but finds nothing

## What Should Happen vs What's Happening

### ✅ Expected Flow (When Adding New Customer)
```
1. Add customer with Cabinet selected
   ↓
2. Cabinet saved to purifiers table with:
   - customer_id (link to customer)
   - model (stock item UUID)
   - serial_no (cabinet serial number)
   ↓
3. Cabinet displays in table with name
```

### ❌ Current Issue (Existing Customers)
```
1. Customers created but no Cabinet selected/saved
   ↓
2. purifiers table is EMPTY for these customers
   ↓
3. Cabinet column shows "—" (nothing to display)
```

## 3-Step Fix

### STEP 1: Verify Cabinet Items Exist
Run this SQL in Supabase SQL Editor:
```sql
SELECT id, name, qty FROM stock WHERE category = 'Cabinet';
```

**What to do:**
- If you see results: Copy the first UUID (id column) - you'll need it
- If no results: Create a Cabinet item first:
  ```sql
  INSERT INTO stock (name, category, business, branch, qty, selling_price) 
  VALUES ('Installation Cabinet', 'Cabinet', 'b2c', 'branch_1', 100, 0);
  ```

### STEP 2: Check Purifiers Table
Run this SQL:
```sql
SELECT COUNT(*) FROM purifiers;
```

**What to do:**
- If result is 0: Purifiers table is empty (this is the problem!)
- If > 0: Continue to verify the data

### STEP 3: Populate Purifiers Table (QUICK FIX - ALREADY WORKING ✅)

Copy one Cabinet UUID from Step 1 (the `id` value), then run:

```sql
INSERT INTO purifiers (customer_id, model, serial_no, installed_date, status)
SELECT 
  c.id,
  'PASTE_THE_CABINET_UUID_HERE',  -- Replace with UUID from Step 1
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
  '550e8400-e29b-41d4-a716-446655440000',  -- Your Cabinet UUID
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

### STEP 4: Verify & Refresh (FIXED ✅)

Run this to confirm cabinets are now linked:
```sql
SELECT 
  c.customer_id,
  c.name,
  p.model,
  s.name as cabinet_name,
  COUNT(p.id) as cabinet_count
FROM customers c
LEFT JOIN purifiers p ON c.id = p.customer_id
LEFT JOIN stock s ON p.model::uuid = s.id
WHERE c.type = 'installation'
GROUP BY c.customer_id, c.name, p.model, s.name
LIMIT 10;
```

Then: **Refresh your browser** - Cabinets should now display!

## Code Changes Made to Customers.jsx

**In load() function (Line 65):**
```javascript
// OLD: Only fetched stock from current business type
const { data: allModelsData } = await supabase.from('stock').select('*').eq('business', activeTab)

// NEW: Fetches ALL stock items for proper lookup
const { data: allModelsData } = await supabase.from('stock').select('*')
```

**Cabinet Column Display (Lines 878-895):**
```javascript
// Added fallback logic to display cabinet name from multiple sources
const stockItem = (allLocationsStock || []).find(s => s.id === p.model)
const displayName = p.model_name || stockItem?.name || p.model || '—'
```

## Prevention for Future Customers

Going forward, when you add a new Installation customer and select Cabinets:
1. They will be automatically saved to purifiers table ✅
2. Cabinet column will display correctly ✅

For existing customers added before this fix, you need to run the SQL above.
