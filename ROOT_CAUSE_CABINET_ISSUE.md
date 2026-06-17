# Cabinet Issue - Root Cause & Complete Solution

## The Problem

You got this error: **"invalid input syntax for type uuid: 'CR-500'"**

This means: **Your `purifiers.model` column contains PRODUCT CODES (like "CR-500"), NOT UUIDs**

When we tried to cast it to UUID with `::uuid`, PostgreSQL failed because "CR-500" is not a valid UUID format.

## What's Actually Stored

Instead of storing cabinet stock item UUIDs, your system stored:
- Product codes (like "CR-500", "Installation Cabinet", etc.)
- Sometimes stock item IDs as text

This is **NOT the intended data structure**, but it's what exists.

## Solution - 3 Steps

### Step 1: Understand Your Data

Run this in Supabase SQL Editor to see what's actually stored:

```sql
SELECT DISTINCT p.model, COUNT(*) as count
FROM purifiers p
GROUP BY p.model
ORDER BY count DESC;
```

This will show you values like:
- "CR-500"
- "Installation Cabinet"
- UUIDs (if some are stored correctly)

### Step 2: Check Cabinet Availability

See what Cabinet options you have in stock:

```sql
SELECT id, name FROM stock WHERE category = 'Cabinet';
```

### Step 3: Match & Fix Data

Once you know:
1. What product codes are in purifiers.model
2. What Cabinet stock items you have

Run the matching query:

```sql
SELECT 
  p.model as current_value,
  s.id as correct_stock_id,
  s.name as cabinet_name,
  COUNT(p.id) as affected_customers
FROM purifiers p
LEFT JOIN stock s ON p.model = s.name
WHERE s.category = 'Cabinet'
GROUP BY p.model, s.id, s.name;
```

### Step 4: Update to Correct UUIDs (Optional)

If you want to fix the data structure to store UUIDs:

```sql
UPDATE purifiers p
SET model = s.id::text
FROM stock s
WHERE s.category = 'Cabinet'
  AND p.model = s.name;
```

## Important Notes

✅ **For NEW customers**: Cabinets are now saved correctly to purifiers table

❌ **For EXISTING customers**: Data needs to be reviewed and potentially fixed

## Next Steps

1. Run: **UNDERSTAND_CABINET_DATA.sql** - See all diagnostic queries
2. Or run: **DIAGNOSE_CABINET_ISSUE.sql** - Now fixed to handle both formats
3. Refresh browser after running queries

The Cabinet column should display once the data is properly linked!
