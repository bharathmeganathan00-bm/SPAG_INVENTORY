# Service Call Auto-Generation After Installation - Quick Setup

## What This Does
✅ **Automatically generates service call enquiries 90 days after each purifier installation**
- Service calls appear on the "Service Call Enquiries" page without manual creation
- Works for B2C customers with active purifier installations
- Generates up to 3 service calls per customer (90, 180, 270 days after installation)

## How It Works

### Database Function
The `generate_call_enquiries()` function now:
1. **Checks purifier table** for installations that are ≥ 90 days old
2. **Automatically creates service enquiries** with:
   - Status: `pending` (no call made yet)
   - Due Date: 90 days after installation (respects purifier's `interval_days`)
   - Service Types: general_service, inline_set, membrane
3. **Limits to 3 services per customer** (90, 180, 270 days)

### Auto-Check on Page Load
When the Service Call page loads:
- ✅ Automatically runs the generation function
- ✅ Creates any due service enquiries for customers with 90+ day old installations
- ✅ No manual "Generate" button click needed (but button still available)

## Installation Requirements

### Required Fields in Database:
- `purifiers.installed_date` (date) - Must be set when purifier is installed
- `purifiers.interval_days` (int) - Defaults to 90 days
- `purifiers.status` (text) - Must be 'active'
- `customers.business_type` (text) - Must be 'b2c'
- `customers.status` (text) - Must be 'completed'

### Key Purifier Details:
```javascript
// Example purifier record
{
  customer_id: "customer-uuid",
  installed_date: "2025-01-01",  // Service enquiry appears after 90 days
  interval_days: 90,              // Can be customized (default 90)
  status: "active",               // Must be active
  model: "RO-Pro 2000"
}
```

## How to Use

### 1. When Installing a Purifier
Make sure to set:
- ✅ `installed_date` - The actual installation date
- ✅ `status` - Set to "active"
- ✅ `interval_days` - Set to 90 (or your desired interval)

### 2. Service Call Will Auto-Appear After 90 Days
No action needed! On the next page load after 90 days:
- Service enquiry automatically appears on Service Call page
- Status will be 🔴 **RED** (No Service Call Yet)
- Technician can call and update status

### 3. Manual Generation Still Available
Click **"+ Generate New Enquiries"** button if you want to manually trigger generation anytime.

## Timeline Example

```
Installation Date: Jan 1, 2025
├─ Day 90+ (Apr 1, 2025)  → 1st Service Enquiry auto-appears ✅
├─ Service Completed      → Status changes to 🟢 GREEN
├─ Day 180+ (Jul 1, 2025) → 2nd Service Enquiry auto-appears ✅
├─ Service Completed      → Status changes to 🟢 GREEN
└─ Day 270+ (Oct 1, 2025) → 3rd Service Enquiry auto-appears ✅
```

## Customization

### Change Service Interval
Edit in database or code:
```javascript
// Default: 90 days
// Change purifier.interval_days to customize per customer
// Or edit the function to use a different default
```

### Change Service Types
Edit in migration file:
```sql
service_types text[] := ARRAY['general_service', 'inline_set', 'membrane'];
```

### Change Max Services per Customer
Currently: **3 services per customer**
To change, edit condition in function:
```sql
IF last_completed_service_number < 3 THEN  -- Change 3 to desired number
```

## Testing

### Test the Auto-Generation:
1. Set a purifier's `installed_date` to 91+ days ago
2. Open Service Call page
3. Should see new pending service enquiry auto-generated

### Manual Test (without waiting):
```javascript
// In browser console on Service Call page
await supabase.rpc('generate_call_enquiries')
```

## Troubleshooting

**Service enquiries not appearing?**
- ✅ Check `purifiers.installed_date` is > 90 days ago
- ✅ Check `purifiers.status` = 'active'
- ✅ Check `customers.status` = 'completed'
- ✅ Check `customers.business_type` = 'b2c'
- ✅ Try clicking "Generate New Enquiries" button manually

**Too many enquiries generated?**
- Check for duplicate records (the function uses ON CONFLICT DO NOTHING)
- Existing pending enquiries prevent duplicates

**Services not generating after 180 days?**
- Previous service must be marked as 'service_done'
- Then next enquiry will auto-generate 90 days after completion

## Files Modified

1. **supabase/migrations/auto_generate_enquiries_after_install.sql**
   - Updated `generate_call_enquiries()` function
   - Now checks purifier installation dates

2. **src/pages/ServicesCall.jsx**
   - Updated `loadData()` to auto-call generation function
   - Enquiries auto-generate on page load
