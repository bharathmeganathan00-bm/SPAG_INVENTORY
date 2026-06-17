# Service Call Enquiry - Data & UI Management Guide

## What Was Fixed & Improved

### 🔧 Database Function Improvements

#### Before (Issues):
- Created **3 enquiries per customer** (one for each service type)
- Aggressive duplicate prevention blocked legitimate next services
- Complex logic with unnecessary variables
- Multiple loops checking same data

#### After (Fixed):
✅ **Creates ONE enquiry per service cycle** (not 3)
✅ Proper sequencing: 1st → 2nd → 3rd services
✅ Validates due date before creating enquiry
✅ Prevents duplicates intelligently (only checks uncalled pending)
✅ Auto-assigns random service type for variety
✅ Clear service progression tracking

### 📊 Data Flow - How It Works Now

```
Installation Date (Jan 1)
    ↓
    Day 90 Pass? → YES
    ├─ Check: Any pending uncalled enquiry? → NO
    ├─ Create 1 enquiry (status: pending)
    ↓
User Makes Call → Updates call_status
    ↓
Service Marked Complete (service_done)
    └─ Updates customer.last_service_date
    ↓
    Day 180 Pass? → YES
    ├─ Check: Any pending uncalled enquiry? → NO
    ├─ Create 1 enquiry (status: pending)
    ↓
(Cycle repeats up to 3 services)
```

### 🎨 UI Improvements

#### 1. **Auto-Generated Indicator Column**
```
Status                 Source
🔴 No Service Call Yet  🤖 Auto     ← Auto-generated from installation
🟡 Confirmed            Manual      ← Manually created
🟢 Completed            🤖 Auto     ← Auto-generated follow-up
```

Benefits:
- Technicians know which enquiries are automatic
- Easy to identify manual vs. automatic entries
- Helps track system-generated workflow

#### 2. **Better Service Completion Logic**
Now the completeService() function:
- ✅ Validates service amount is not zero
- ✅ Updates enquiry status to `service_done`
- ✅ Links service_call to call_enquiry
- ✅ Updates customer.last_service_date (triggers next auto-generation)
- ✅ Logs detailed action with amount
- ✅ Catches errors gracefully

#### 3. **Data Consistency**
- Service type auto-assigned for variety (general_service, inline_set, or membrane)
- inquiry_type always set to 'service_call' for auto-generated entries
- Notes field contains generation reason
- call_status properly transitions: pending → called_* → confirmed → service_done

## Database Fields Used

### call_enquiries table

| Field | Purpose | Auto-Gen Value |
|-------|---------|---|
| customer_id | Link to customer | Populated |
| customer_name | Display | From customer.name |
| customer_mobile | For calling | From customer.mobile |
| customer_area | Filter/display | From customer.area |
| phone | Contact number | From customer.mobile |
| inquiry_type | Type of inquiry | **'service_call'** |
| service_type | Type of service | Random: general_service, inline_set, or membrane |
| due_date | When service due | installation_date + 90 days |
| call_status | Current status | **'pending'** initially |
| notes | Why created | "Auto-generated from installation date" |
| created_at | Record created | NOW() |
| updated_at | Last updated | NOW() |

### customers table

| Field | Purpose | Updated By |
|-------|---------|---|
| last_service_date | For next cycle | completeService() |

### purifiers table (Required for auto-generation)

| Field | Purpose | Required |
|-------|---------|---|
| customer_id | Link to customer | ✅ Yes |
| installed_date | Start of 90-day timer | ✅ Yes |
| interval_days | Days between services | Optional (default 90) |
| status | Must be 'active' | ✅ Yes |

## How the System Prevents Duplicates

### Smart Duplicate Prevention:
```sql
SELECT EXISTS(
  SELECT 1 FROM public.call_enquiries
  WHERE customer_id = v_customer.customer_id
  AND call_status = 'pending'          -- Only active pending
  AND last_called_at IS NULL            -- Not yet called
)
INTO v_pending_exists;

IF NOT v_pending_exists THEN
  -- Only create if truly no pending work
  INSERT INTO call_enquiries ...
END IF;
```

**This means:**
- ✅ If customer has called about pending enquiry → No new enquiry created
- ✅ If customer skipped a service → Allows next service to be created
- ✅ If service was completed → Next service creates on schedule
- ✅ If enquiry is old but not called → Won't create duplicate

## Service Completion Flow - Complete

### When Service is Marked Complete:

1. **Create service_call record**
   - Links to customer_id
   - Includes amount, spares, notes
   - Status: 'complete'

2. **Update call_enquiry**
   - call_status → 'service_done'
   - service_call_id → Link to new record
   - updated_at → NOW()

3. **Update customer**
   - last_service_date → Today's service date
   - *This triggers next auto-generation in 90 days*

4. **Log action**
   - Records completion with amount

5. **Reload data**
   - UI refreshes to show updated state
   - Next enquiry will appear automatically after 90 days

## Testing the New System

### Test Case 1: First Service Auto-Generation
```
1. Create purifier with installed_date = 91 days ago
2. Open Service Call page
3. Expected: New 🤖 Auto enquiry appears (RED status)
```

### Test Case 2: Service Completion → Next Service
```
1. Open Service Call enquiry (RED)
2. Click "Call" → Record as "called_no_answer"
3. Click "Confirm" → Set future date
4. Click "Complete Service" → Enter amount, spares
5. Save → Enquiry becomes 🟢 COMPLETED
6. Wait 90 days OR set test data older
7. Expected: New 🤖 Auto enquiry appears for 2nd service
```

### Test Case 3: No Duplicate Creation
```
1. Create enquiry in UI manually
2. Open Service Call page (triggers auto-gen)
3. Wait for 2nd page reload
4. Expected: Only 1 enquiry shown (no duplicates)
5. Check different timestamps/sources to verify single entry
```

### Test Case 4: Skip Service → Next Service Still Creates
```
1. Have pending enquiry (🤖 Auto, RED)
2. Click "Skip" → Status becomes "skipped"
3. Mark customer "doesn't want service"
4. Return 90 days later
5. Expected: New enquiry created (allows re-engagement)
```

## Monitoring Auto-Generation

### View Auto-Generated Enquiries:
- **In UI**: Filter by "Source" column = 🤖 Auto
- **In Database**:
```sql
SELECT customer_name, due_date, call_status, inquiry_type
FROM call_enquiries
WHERE inquiry_type = 'service_call'
AND call_status IN ('pending', 'called_no_answer', 'called_callback')
ORDER BY due_date DESC;
```

### Troubleshooting Auto-Generation

**Problem: No enquiries appearing after 90 days**

Check:
1. ✅ `purifiers.installed_date` is >= 90 days old
2. ✅ `purifiers.status` = 'active'
3. ✅ `customers.status` = 'completed'
4. ✅ `customers.business_type` = 'b2c'
5. ✅ Open Service Call page (triggers generation)

**Problem: Multiple enquiries for same customer**

Fix:
1. Check for non-called pending enquiries:
```sql
SELECT id, customer_id, call_status, last_called_at
FROM call_enquiries
WHERE customer_id = 'CUSTOMER_UUID'
AND call_status = 'pending'
AND last_called_at IS NULL;
```
2. Delete duplicates (keep earliest)
3. Re-run generation

**Problem: Enquiry not creating after service completion**

Check:
1. ✅ Previous enquiry has `call_status` = 'service_done'
2. ✅ `customers.last_service_date` was updated
3. ✅ Enough time passed (90+ days from completion)

## Files Updated

1. **supabase/migrations/auto_generate_enquiries_after_install.sql**
   - Simplified `generate_call_enquiries()` function
   - Creates one enquiry per cycle
   - Better duplicate prevention

2. **src/pages/ServicesCall.jsx**
   - Updated `loadData()` - auto-runs generation
   - Updated `completeService()` - proper status tracking & customer update
   - Updated table UI - added "Source" column with 🤖 Auto/Manual indicator
   - Better error handling & validation

## Best Practices

✅ **DO:**
- Always set `installed_date` when installing purifier
- Set `purifiers.status` = 'active' for tracked units
- Let auto-generation run on page load
- Complete service with actual amount (triggers next auto-gen)
- Use filter to view only auto-generated (🤖 Auto)

❌ **DON'T:**
- Manually create enquiry if auto-gen will handle it (causes duplicates)
- Skip setting `installed_date`
- Delete perfectly good enquiries
- Create multiple enquiries for same customer/date
- Leave service_amount as zero

## Recap: What Changed

| Aspect | Before | After |
|--------|--------|-------|
| Enquiries per customer | 3 at once | 1 per cycle |
| Duplicate prevention | Aggressive/blocks valid | Intelligent/allows progression |
| Service progression | Unclear | Clear: 1st → 2nd → 3rd |
| Completion tracking | Limited | Full: enquiry → service → next auto-gen |
| UI Indicator | None | 🤖 Auto vs Manual |
| Error handling | Basic | Comprehensive with validation |
| Customer update | Not done | Automatic (triggers next cycle) |

