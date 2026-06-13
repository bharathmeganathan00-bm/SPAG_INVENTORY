# Enquiry System SQL Setup Guide

## ✅ SINGLE SQL FILE - NO ERRORS

**File to use:** `ENQUIRY_SYSTEM_COMPLETE.sql`

---

## 🚀 How to Run

### Step 1: Open Supabase
- Go to your Supabase project
- Click **SQL Editor**

### Step 2: Copy the SQL Code
- Open: `supabase/migrations/ENQUIRY_SYSTEM_COMPLETE.sql`
- Copy ALL the code

### Step 3: Paste and Run
- Paste in Supabase SQL Editor
- Click **"Run"** button

### Step 4: Done! ✓
The system is ready. You'll see:
```
Setup Complete ✓
total_enquiries | pending | completed
```

---

## 📋 What Gets Created

✅ **Columns** - Added to existing table:
- `model` - Product model
- `updated_at` - Auto-update timestamp
- `created_by` - Who created
- `updated_by` - Who updated

✅ **Indexes** (6 total):
- Status filtering
- Date range queries
- Customer lookups
- Composite indexes

✅ **Trigger**:
- Auto-updates `updated_at` on every change

✅ **Analytics Views** (4 views):
- `enquiry_daily_stats` - Daily performance
- `enquiry_monthly_stats` - Monthly performance
- `enquiry_type_stats` - By inquiry type
- `enquiry_status_stats` - Status distribution

---

## 💡 That's It!

One file. No errors. Ready to use.

The React Enquiry page will now work perfectly! ✨
