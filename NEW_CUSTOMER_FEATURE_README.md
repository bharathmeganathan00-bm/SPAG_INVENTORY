# 🆕 New Customer Feature with Product Selection

## Overview
This enhancement adds a powerful product selection and inventory management system to the Customer creation workflow. Now you can:

- ✅ Create customers with multiple products in one step
- ✅ Select products from real-time available stock
- ✅ Automatically reduce inventory after purchase
- ✅ Maintain separate inventory for Head Office and Branch 1
- ✅ Track complete purchase history per customer
- ✅ Search and filter customers by products purchased
- ✅ Validate stock before confirming orders
- ✅ Generate sales reports with purchase details

---

## Quick Start

### 1️⃣ Apply Database Migration

Before using this feature, you **MUST** run the database migration:

```bash
# In Supabase SQL Editor, run:
# supabase/migrations/add_customer_purchases.sql
```

This creates the `customer_purchases` table needed to track all product sales.

### 2️⃣ Create a Customer with Products

1. Go to **Customers** page
2. Select your **Office/Branch** (Head Office or Branch 1)
3. Click **"+ Add customer"**
4. Fill in customer details:
   - Name
   - Mobile number
   - Area
   - Since date
   - Source (Online/Offline)
   - Business Type (B2C/B2B)

5. **🆕 NEW:** Click **"📦 Select Products & Quantities"**

### 3️⃣ Select Products from Inventory

The **Product Selection Modal** shows:

**Left Side - Available Products:**
- Search bar to find products
- Category filter buttons
- Stock availability for each product
- "Add" button or quantity selector

**Right Side - Shopping Cart:**
- Selected items with quantities
- Unit price and total per item
- Quantity adjustment controls
- Cart total amount
- "Add to Order" button

### 4️⃣ Review & Save

After selecting products:
1. Total amount **auto-fills** from product selection
2. Enter payment details:
   - Initial paid amount
   - Pending amount (auto-calculated)
3. Select office/branch
4. Click **"Save"** to create customer

**Automatic Actions:**
- ✓ Customer record created
- ✓ Purchase records created
- ✓ Stock quantities reduced
- ✓ Stock movements logged
- ✓ Service call created with details

---

## Feature Details

### 📊 Product Selection Modal

```
┌─────────────────────────────────────────────────┐
│  SELECT PRODUCTS │  Available Products (24)     │
├─────────────────────────────────────────────────┤
│                 │                               │
│  Search:        │ ┌─ Product 1 ─────────────┐  │
│  [_________]    │ │ Category: General        │  │
│                 │ │ Stock: 15                │  │
│  Categories:    │ │ Price: ₹2,500            │  │
│  [All] [Stock]  │ │ [  Add  ]                │  │
│  [Spare] [Etc]  │ └──────────────────────────┘  │
│                 │                               │
│                 │ ┌─ Product 2 ─────────────┐  │
│                 │ │ Category: Stock          │  │
│                 │ │ Stock: 8                 │  │
│                 │ │ Price: ₹3,200            │  │
│                 │ │ [- 2 +]  ₹6,400          │  │
│                 │ └──────────────────────────┘  │
│                 │                               │
├─────────────────┼───────────────────────────────┤
│                 │ SHOPPING CART (2 items)      │
│                 │                               │
│                 │ Product 1 ..................  │
│                 │ Qty: [- 2 +]   ₹5,000        │
│                 │                               │
│                 │ Product 2 ..................  │
│                 │ Qty: [- 2 +]   ₹6,400        │
│                 │                               │
│                 │ ────────────────────────────  │
│                 │ Total: ₹11,400                │
│                 │                               │
│                 │ [Cancel]  [Add to Order (2)]  │
└─────────────────┴───────────────────────────────┘
```

### 💰 Automatic Calculations

**When Products Selected:**
```javascript
Total Amount = Sum of all (Quantity × Unit Price)
Pending Amount = Total Amount - Initial Paid Amount
```

**Example:**
```
Product 1: 2 × ₹1,000 = ₹2,000
Product 2: 1 × ₹3,000 = ₹3,000
─────────────────────────────
Total Amount: ₹5,000
Initial Paid: ₹2,000
Pending:      ₹3,000 ✓
```

### 📦 Stock Management

**Real-time Stock Checking:**
- ✓ Shows available quantity in modal
- ✓ Prevents selecting more than available
- ✓ "Out of Stock" buttons disabled
- ✓ Stock updates immediately after purchase

**Automatic Stock Reduction:**
```
Before Purchase:
- Product A: 50 units
- Product B: 30 units

Customer Purchase:
- Product A: 5 units
- Product B: 3 units

After Purchase:
- Product A: 45 units (50 - 5)
- Product B: 27 units (30 - 3)
```

**Location-based Separation:**
```
Head Office Stock:      Branch 1 Stock:
- Product A: 50        - Product A: 25
- Product B: 30        - Product B: 15
```

Each location has independent inventory management.

---

## Customer List View

### Table Columns (New)

| Column | Description |
|--------|-------------|
| Customer ID | Auto-generated ID |
| Name | Customer name |
| Since | Date customer added |
| Mobile | Contact number |
| Area | Service area |
| Address | Full address |
| Type | Installation/Service |
| **Purchased Products** | 🆕 Products bought by customer |
| Components/Services | Service details |
| Source | Online/Offline |
| Last Service | Last service date |
| Follow-up | Service follow-up status |
| Pending ₹ | Pending payment amount |
| Status | Customer status |
| Actions | Edit/Delete/View |

### Purchased Products Column

Shows all products purchased by customer:
```
Product Name
Qty: 2
₹1,500
12 Apr 23
```

Each product includes:
- Product name
- Quantity purchased
- Total amount paid
- Purchase date

---

## Search & Filter

### Search Functionality

**Find customers by:**
```
Customer Name:     "Raj Kumar"
Phone Number:      "9876543210"
Customer ID:       "CUST001"
Product Name:      "Membrane"
Product Category:  "Stock"
```

### Advanced Filtering

**By Status:**
- All
- Pending
- Completed
- Rejected

**By Source:**
- All
- Online
- Offline

**By Customer Type:**
- All
- Installation
- Service

**By Date Range:**
- From date: [picker]
- To date: [picker]

### Sorting Options

**Sort by:**
- Name (A→Z)
- Date Joined (Recent/Old)
- Mobile
- Status
- Pending Amount
- Last Service
- **🆕 Products Purchased** (Most/Least products)

**Order:**
- ↑ Ascending
- ↓ Descending

---

## Real-time Updates

### Stock Display Updates

When you create a customer with products:

1. **Before:** "Stock: 50"
2. **Customer Purchase:** 5 units of this product
3. **After:** "Stock: 45" ✓ Instantly updated

### Customer List Updates

1. New customer appears in list
2. Purchased products visible in table
3. Total amount reflects product selection
4. Purchase date recorded automatically

### Inventory Audit Trail

Every sale is logged with:
```json
{
  "stock_movements": {
    "type": "dispatch",
    "stock_id": "uuid",
    "qty_change": -5,
    "qty_before": 50,
    "qty_after": 45,
    "note": "Sold to customer John Doe",
    "customer_id": "customer_uuid",
    "purchase_id": "purchase_uuid",
    "by_name": "Admin User",
    "by_role": "admin",
    "branch": "head_office"
  }
}
```

---

## Validation & Error Handling

### Stock Validation

✓ **Prevents:**
- Selling more than available stock
- Negative stock quantities
- Invalid product selections

✓ **Alerts:**
- "Available stock: 10" (if trying to buy 15)
- "Product is out of stock"
- "Name and Mobile are required"

### Payment Validation

✓ **Checks:**
- Pending Amount = Total - Initial (auto-calculated)
- Negative amounts prevented
- Payment mode recorded
- Status updated based on pending amount

---

## Database Changes

### New Table: customer_purchases

```sql
CREATE TABLE customer_purchases (
  id UUID PRIMARY KEY,
  customer_id UUID,              -- References customers table
  stock_id UUID,                 -- References stock table
  stock_name TEXT,               -- Product name (snapshot)
  category TEXT,                 -- Product category
  quantity INT,                  -- Quantity purchased
  unit_price NUMERIC(10,2),      -- Price per unit
  total_price NUMERIC(10,2),     -- quantity × unit_price
  branch TEXT,                   -- Location (head_office/branch_1)
  notes TEXT,                    -- Additional notes
  created_at TIMESTAMP,          -- Purchase date/time
  created_by UUID                -- User who created
);
```

### Updated: stock_movements

```sql
ALTER TABLE stock_movements ADD COLUMN (
  customer_id UUID,              -- Links to customer
  purchase_id UUID,              -- Links to customer_purchase
  branch TEXT                    -- Location tracking
);
```

---

## Usage Examples

### Example 1: New B2C Customer Installation

```
Customer: Raj Kumar
Mobile: 9876543210
Area: Bangalore
Type: B2C
Office: Branch 1

Products Selected:
- RO Unit (Cabinet): 1 × ₹15,000 = ₹15,000
- Membrane: 2 × ₹2,500 = ₹5,000
- Pump: 1 × ₹3,000 = ₹3,000

Total: ₹23,000
Initial Paid: ₹10,000
Pending: ₹13,000

Stock Updated (Branch 1):
- RO Unit: 20 → 19
- Membrane: 45 → 43
- Pump: 30 → 29
```

### Example 2: Search by Product

```
Search: "Membrane"
Results:
- Customer 1: Bought 2 Membranes on 12 Apr
- Customer 2: Bought 1 Membrane on 10 Apr
- Customer 3: Bought 3 Membranes on 08 Apr
```

### Example 3: Inventory Tracking

```
Head Office:
- Product A: 50 units
- Sold to 5 customers: 8 units
- Current: 42 units

Branch 1:
- Product A: 30 units
- Sold to 3 customers: 5 units
- Current: 25 units
```

---

## Tips & Best Practices

### ✓ DO:
- ✅ Check stock before creating customers
- ✅ Use correct branch/office location
- ✅ Enter accurate quantities
- ✅ Review total amount before saving
- ✅ Log audit trail for compliance

### ✗ DON'T:
- ❌ Oversell from limited stock
- ❌ Create orders with 0 products
- ❌ Mix branches in single order
- ❌ Delete customer with purchases
- ❌ Manually edit stock after purchase

---

## FAQs

**Q: Can I edit products after customer is created?**
A: Currently, you can view purchase history. For corrections, delete and recreate or contact admin.

**Q: What happens if stock runs out?**
A: Product shows "Out of Stock" button and cannot be selected. Increase stock first.

**Q: Are purchases tracked per location?**
A: Yes, each location (Head Office/Branch 1) has independent inventory.

**Q: Can I undo a purchase?**
A: Purchases are permanent for audit. Contact admin for corrections.

**Q: Is there a report for sales by location?**
A: View customer list, sort by "Products Purchased", filter by location.

**Q: How do I see stock movement history?**
A: Go to Stock page → View movements for detailed audit trail.

---

## Support & Troubleshooting

### Issue: Products not showing in modal

**Solution:**
1. Refresh page (F5)
2. Check if stock exists in current location
3. Ensure stock quantity > 0
4. Switch location and back

### Issue: Stock not reducing after purchase

**Solution:**
1. Check browser console for errors
2. Verify migration was applied
3. Check Supabase permissions
4. Refresh page and verify

### Issue: Customer not saved

**Solution:**
1. Ensure Name and Mobile are filled
2. Check for validation errors
3. Try again or contact admin
4. Check browser console for details

---

## Version Info

- **Feature**: New Customer Product Selection & Inventory Management
- **Release**: May 2026
- **Status**: ✅ Production Ready
- **Components**: 2 new files, 1 migration, 3 updated files

---

**Last Updated:** May 2026
**Maintained By:** Development Team
