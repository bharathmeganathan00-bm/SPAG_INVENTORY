# Service Call Testing Guide - Sample Data

## Quick Start (5 Minutes)

### Step 1: Insert Test Data
1. Open Supabase SQL Editor
2. Copy-paste the content from: `supabase/migrations/test_data_service_calls.sql`
3. Click **Run** (or press Ctrl+Enter)
4. ✅ Should see 5 test customers created

### Step 2: Verify Data Was Created
```sql
-- Check if test customers exist
SELECT c.id, c.name, c.mobile, c.area, p.installed_date, 
       CURRENT_DATE - p.installed_date::date as days_old
FROM customers c
LEFT JOIN purifiers p ON p.customer_id = c.id
WHERE c.mobile LIKE '9000%'
ORDER BY c.name;
```

Expected output:
```
Customer 1  | 9000000001 | 30 days old    | No service call
Customer 2  | 9000000002 | 90 days old    | 1 pending
Customer 3  | 9000000003 | 120 days old   | 1 pending (OVERDUE)
Customer 4  | 9000000004 | 200 days old   | 1 pending (2nd service)
Customer 5  | 9000000005 | 270 days old   | 1 pending (3rd service)
```

### Step 3: Test the UI
1. Go to **Service Calls** page
2. You should see: **5 customers with pending services**
3. Click **"View Services →"** on each customer

---

## What To Expect

### Customer 1: "Test Customer 1 - Recent Install"
- **Mobile**: 9000000001
- **Area**: Test Area A
- **Pending**: 0 services
- **Status**: ❌ NOT showing on Service Call page (installed only 30 days ago)
- **Test**: This customer should NOT appear until day 90

### Customer 2: "Test Customer 2 - 90 Days"
- **Mobile**: 9000000002
- **Area**: Test Area B
- **Pending**: 1 service
- **Status**: ✅ Showing (🔴 RED - No Service Call Yet)
- **Test**: This is the threshold - service due TODAY
- **Action**: Click "📞 Call" → Record call result

### Customer 3: "Test Customer 3 - 120 Days"
- **Mobile**: 9000000003
- **Area**: Test Area C
- **Pending**: 1 service
- **Status**: ✅ Showing (🔴 RED - OVERDUE by 30 days)
- **Test**: Verify overdue status appears in service details
- **Action**: Click "View Services" → Should see "OVERDUE" warning

### Customer 4: "Test Customer 4 - With History"
- **Mobile**: 9000000004
- **Area**: Test Area D
- **Pending**: 1 service (2nd service)
- **History**: 1st service completed 30 days ago
- **Status**: ✅ Showing (🔴 RED - 2nd service pending)
- **Test**: Verify system created 2nd service automatically after 1st completed
- **Action**: Click "📞 Call" → Complete → Auto-generates 3rd service

### Customer 5: "Test Customer 5 - Multiple Services"
- **Mobile**: 9000000005
- **Area**: Test Area E
- **Pending**: 1 service (3rd service)
- **History**: 1st completed 120 days ago, 2nd completed 60 days ago
- **Status**: ✅ Showing (🔴 RED - 3rd service pending)
- **Test**: Verify system allows up to 3 services per customer
- **Action**: Complete this service to test the full 3-service cycle

---

## Testing Scenarios

### Scenario 1: Record a Call
**Customer**: Customer 2  
**Steps**:
1. Click "View Services" on Customer 2
2. Click "📞 Call" button
3. Select "📵 No answer / Not reachable"
4. Add note: "Customer not available, will try tomorrow"
5. Click "Save"
6. Expected: Status changes to 🟠 ORANGE "Follow Up Needed"

### Scenario 2: Confirm Service
**Customer**: Customer 2 (after calling)  
**Steps**:
1. Click "View Services" on Customer 2
2. Click "📞 Retry" button
3. Select "✓ Service confirmed"
4. Click "Save"
5. Click "✓ Confirm" button
6. Select date: 2-3 days from now
7. Expected: Status changes to 🟡 YELLOW "Confirmed"

### Scenario 3: Complete Service
**Customer**: Customer 3  
**Steps**:
1. Click "View Services" on Customer 3
2. (First) Click "📞 Call" → Select "✓ Service confirmed"
3. Click "✓ Confirm" → Set date
4. Click "View Services" again
5. Click "✓ Complete" button
6. Fill in:
   - Service Date: Today
   - Total Amount: 1500
   - Received: 1500
   - Spares: 250 SPUN Filter
7. Click "Complete Service"
8. Expected: ✅ Status becomes 🟢 GREEN "Completed"
9. After 90 days: 2nd service auto-generates

### Scenario 4: Skip Service
**Customer**: Customer 4  
**Steps**:
1. Click "View Services" on Customer 4
2. Click "Skip" button
3. Confirm skip
4. Expected: Service marked as skipped, customer disappears from list
5. After 90 days: Next service can be created (allows re-engagement)

---

## Testing Checklist

✅ **Data Verification**
- [ ] 5 test customers visible on Service Calls page
- [ ] Only customers 2, 3, 4, 5 showing (customer 1 not yet due)
- [ ] Pending count shows "1 service" for each

✅ **First Service Auto-Generation**
- [ ] Customer 2 has pending enquiry (90+ days old installation)
- [ ] Customer 3 has pending enquiry (120 days old, overdue)
- [ ] Enquiry shows service type and due date

✅ **Multiple Service Support**
- [ ] Customer 4 shows 2nd service (1st was completed)
- [ ] Customer 5 shows 3rd service (1st & 2nd completed)
- [ ] System prevents 4+ services per customer

✅ **Call Status Flow**
- [ ] Record call changes status to 🟠 ORANGE
- [ ] Confirm service changes status to 🟡 YELLOW
- [ ] Complete service changes status to 🟢 GREEN

✅ **Service Completion**
- [ ] Completing service creates record in service_calls table
- [ ] Updates customer's last_service_date
- [ ] Amount tracking works (total vs received vs pending)

✅ **UI Responsiveness**
- [ ] Desktop view shows table correctly
- [ ] Mobile view shows cards with badges
- [ ] Search filters customers by name/mobile
- [ ] Pagination works (if many customers)

---

## Cleanup Test Data

### Delete All Test Data
```sql
-- Remove test enquiries
DELETE FROM call_enquiries 
WHERE customer_id IN (
  SELECT id FROM customers WHERE mobile LIKE '9000%'
);

-- Remove test purifiers
DELETE FROM purifiers 
WHERE customer_id IN (
  SELECT id FROM customers WHERE mobile LIKE '9000%'
);

-- Remove test customers
DELETE FROM customers 
WHERE mobile LIKE '9000%';
```

### Delete Specific Customer
```sql
-- Example: Delete Customer 2
DELETE FROM call_enquiries WHERE customer_id = '00000002-0000-0000-0000-000000000002';
DELETE FROM purifiers WHERE customer_id = '00000002-0000-0000-0000-000000000002';
DELETE FROM customers WHERE id = '00000002-0000-0000-0000-000000000002';
```

---

## Troubleshooting

### Services not showing on Service Call page?
1. ✅ Refresh page
2. ✅ Check Supabase that customers exist: `SELECT * FROM customers WHERE mobile LIKE '9000%'`
3. ✅ Check purifiers exist: `SELECT * FROM purifiers WHERE customer_id IN (...)`
4. ✅ Check that `purifiers.status = 'active'`
5. ✅ Check that `customers.status = 'completed'` and `business_type = 'b2c'`

### Service shows but past 90 days mark?
- Enquiry should auto-generate when page loads
- Try refreshing the Service Calls page (triggers auto-generation)
- Check browser console for any JavaScript errors

### Mobile view not showing?
- Service Call page is responsive
- Use browser DevTools (F12) to test mobile view
- Or open on actual mobile device

### Can't find test customers?
- Search for mobile numbers: `9000000001`, `9000000002`, etc.
- Or search by name: `Test Customer`
- Make sure you're on **Service Calls** page, not another page

---

## Test Data Summary Table

| Customer | Mobile | Days Old | Installed Date | Status | Expected Pending | Test Focus |
|----------|--------|----------|-----------------|--------|------------------|-----------|
| 1 | 9000000001 | 30 | 30 days ago | Hidden | 0 | Threshold testing |
| 2 | 9000000002 | 90 | 90 days ago | Visible | 1 | 1st service auto-gen |
| 3 | 9000000003 | 120 | 120 days ago | Visible | 1 | Overdue service |
| 4 | 9000000004 | 200 | 200 days ago | Visible | 1 | 2nd service sequence |
| 5 | 9000000005 | 270 | 270 days ago | Visible | 1 | 3rd service sequence |

---

## Next Steps After Testing

1. ✅ Verify all scenarios work
2. ✅ Test on both desktop and mobile
3. ✅ Try completing a service and confirm next one generates
4. ✅ Check logs in service_calls table
5. ✅ Review customer.last_service_date updates
6. ✅ Delete test data when done
7. ✅ Ready for production!
