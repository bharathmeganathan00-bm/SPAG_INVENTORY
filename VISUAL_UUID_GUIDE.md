# Cabinet UUID Copy-Paste Visual Guide

## What You Did Wrong

```javascript
INSERT INTO purifiers (...) 
SELECT c.id, 'PASTE_UUID_HERE', ...  // ❌ Literal text, not a UUID!
```

PostgreSQL error:
```
ERROR: invalid input syntax for type uuid: "PASTE_UUID_HERE"
```

---

## What You Need To Do

### 1️⃣ Get the UUID

**Run Query:**
```sql
SELECT id, name FROM stock WHERE category = 'Cabinet' LIMIT 1;
```

**Supabase Result Panel Shows:**
```
┌────────────────────────────────────┬──────────────────┐
│ id                                 │ name             │
├────────────────────────────────────┼──────────────────┤
│ 550e8400-e29b-41d4-a716-446655440 │ Standard Cabinet │
└────────────────────────────────────┴──────────────────┘
```

---

### 2️⃣ Copy the ID

Click on the UUID value and copy it:
```
Click here to copy: ┌─ 550e8400-e29b-41d4-a716-446655440000
                    │
                    └─ Copied to clipboard!
```

**Clipboard now contains:** `550e8400-e29b-41d4-a716-446655440000`

---

### 3️⃣ Paste Into The Template

**Template:**
```sql
INSERT INTO purifiers (customer_id, model, serial_no, installed_date, status)
SELECT 
  c.id,
  'XXX_PASTE_HERE_XXX',  ← Replace this entire thing with your UUID
  'SN-' || c.customer_id || '-' || c.name,
  c.since::date,
  'active'
FROM customers c
WHERE c.type = 'installation';
```

**After Pasting:**
```sql
INSERT INTO purifiers (customer_id, model, serial_no, installed_date, status)
SELECT 
  c.id,
  '550e8400-e29b-41d4-a716-446655440000',  ← Pasted UUID
  'SN-' || c.customer_id || '-' || c.name,
  c.since::date,
  'active'
FROM customers c
WHERE c.type = 'installation';
```

---

### 4️⃣ Run The Query

Click "Run" button → ✅ Success!

---

## Visual Step-by-Step

```
Step 1: Query Results
┌──────────────────────────────┐
│ id: 550e8400-e29b-41d4-a7... │  ← Copy this
│ name: Standard Cabinet       │
└──────────────────────────────┘
              ↓
Step 2: Clipboard
┌──────────────────────────────┐
│ 550e8400-e29b-41d4-a716-446 │  ← Copied
└──────────────────────────────┘
              ↓
Step 3: Paste Into Query
┌────────────────────────────────────────────┐
│ INSERT INTO purifiers (...) SELECT c.id,   │
│ '550e8400-e29b-41d4-a716-446655440000', ← │  Pasted!
│ ...                                        │
└────────────────────────────────────────────┘
              ↓
Step 4: Run
┌────────────────────┐
│ ✅ Query executed  │
└────────────────────┘
```

---

## Files To Use

| When | File |
|------|------|
| First time, detailed | **STEP_BY_STEP_FIX.sql** |
| Quick version | **ULTRA_SIMPLE_FIX.sql** |
| Need explanation | **HOW_TO_COPY_PASTE_UUID.md** |

---

## Critical Notes

✅ **MUST HAVE:**
- UUID copied correctly (no typos)
- Wrapped in single quotes: `'550e8400...'`
- No extra spaces before/after

❌ **WILL FAIL:**
- `PASTE_UUID_HERE` (literal text)
- `550e8400...` (missing quotes)
- `' 550e8400... '` (extra spaces)

---

## TL;DR

1. Run: `SELECT id FROM stock WHERE category = 'Cabinet' LIMIT 1;`
2. Copy the result
3. Paste it into query replacing the placeholder
4. Run: `INSERT INTO purifiers ... SELECT ... WHERE ...`
5. Verify: Cabinets should display ✅

Use **ULTRA_SIMPLE_FIX.sql** - it has the template ready! 📄
