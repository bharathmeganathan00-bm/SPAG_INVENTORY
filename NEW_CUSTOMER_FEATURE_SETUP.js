// Quick test to verify the database migration works
const setupGuide = `
# NEW CUSTOMER FEATURE - SETUP GUIDE

## What's New?
The Customer Page now includes a complete "New Customer with Product Selection" feature that allows:
✅ Select products from available inventory
✅ Specify quantities for each product
✅ Automatic stock reduction after purchase
✅ Location-based inventory management (Head Office & Branch 1)
✅ Real-time stock availability checking
✅ Purchase history tracking per customer
✅ Advanced search and filtering options
✅ Improved UI for seamless customer creation

## Installation Steps

### 1. Database Migration
Run this SQL migration in Supabase:
- File: supabase/migrations/add_customer_purchases.sql
- Creates customer_purchases table to track product purchases
- Adds tracking columns to stock_movements

Steps:
1. Login to Supabase
2. Go to SQL Editor
3. Copy the SQL from add_customer_purchases.sql
4. Run the entire script
5. Verify the new table is created

### 2. Components Added
✅ ProductSelectionModal.jsx - New modal for product selection with:
  - Real-time stock availability display
  - Category-based filtering
  - Search functionality
  - Shopping cart interface
  - Quantity controls
  - Total price calculation

### 3. Updated Files
✅ Customers.jsx - Enhanced with:
  - Product selection integration
  - Stock reduction logic
  - Purchase history display
  - Advanced filtering/search
  - Improved UI layout

## How to Use

### Creating a New Customer with Products

1. Click "+ Add customer" button
2. Fill in basic customer info:
   - Name
   - Mobile number
   - Area
   - Since date
   - Business type (B2C/B2B)
   - Office/Branch location

3. **NEW FEATURE - Select Products:**
   - Click "📦 Select Products & Quantities" button
   - A modal opens showing available stock
   - Search for products by name or category
   - Select category to filter products
   - Click "Add" to add product to cart
   - Adjust quantity using +/- buttons
   - View real-time total in the cart sidebar
   - Click "Add to Order" to confirm selection

4. Review selected products and quantities

5. Enter payment details:
   - Total Amount (auto-calculated from products if selected)
   - Initial Paid Amount
   - Pending Amount (auto-calculated)

6. Select Branch (Head Office or Branch 1)

7. Click "Save" to create customer

### Stock Management

**Automatic Stock Reduction:**
- When customer is created with products, stock is automatically reduced
- Separate inventory tracked per location (Head Office/Branch 1)
- Stock movements are logged for audit trail

**Real-time Stock Display:**
- Product modal shows current available quantity
- "Out of Stock" button appears when qty = 0
- Low stock items highlighted in red
- Stock counts update immediately after purchase

### Viewing Customer Purchases

In the Customer List:
- **New Column:** "Purchased Products" shows all products bought by each customer
- Each product shows:
  - Product name
  - Quantity purchased
  - Total amount paid
  - Purchase date

### Searching and Filtering

Search Bar:
- Search by customer name
- Search by phone number
- Search by customer ID
- NEW: Search by product name or category

Sort Options:
- By Name
- By Date Joined
- By Mobile
- By Status
- By Pending Amount
- By Last Service
- NEW: By Products Purchased

Filters Available:
- Status (Pending/Completed/Rejected)
- Source (Online/Offline)
- Customer Type (Installation/Service)
- Date Range
- NEW: Product purchase count

## Database Schema

### customer_purchases Table
\`\`\`
id: UUID (primary key)
customer_id: UUID (references customers)
stock_id: UUID (references stock)
stock_name: TEXT
category: TEXT
quantity: INT (number of items purchased)
unit_price: NUMERIC
total_price: NUMERIC (quantity × unit_price)
branch: TEXT (head_office or branch_1)
notes: TEXT
created_at: TIMESTAMP
created_by: UUID
\`\`\`

### Updated stock_movements Table
- Added: customer_id (references customers)
- Added: purchase_id (references customer_purchases)
- Added: branch (for location tracking)
- Type "dispatch" for product sales

## Features & Benefits

### For Inventory Management
✓ Track stock by location
✓ See which products are sold to which customers
✓ Monitor stock levels in real-time
✓ Audit trail of all movements
✓ Prevent overselling with quantity validation

### For Customer Management
✓ Complete purchase history
✓ Know exactly what customers bought
✓ Search customers by products purchased
✓ Sort by purchase activity
✓ Track all transactions

### For Business Reporting
✓ Generate sales reports per location
✓ Identify top-selling products
✓ Track inventory turn-around
✓ Monitor payment pending amounts
✓ Historical data for analysis

## Important Notes

1. **Location Separation:** 
   - Each office/branch has independent stock
   - Products selected match current location
   - Purchases are tagged with location

2. **Stock Validation:**
   - Cannot sell more than available stock
   - Real-time stock checking
   - Prevents "Out of Stock" sales

3. **Payment Integration:**
   - Manual payment entry (not automatic)
   - Total Amount can be auto-calculated from products
   - Or manually entered for services

4. **Audit Trail:**
   - All purchases logged to customer_purchases table
   - Stock movements tracked in stock_movements
   - User and timestamp recorded for all changes

## Troubleshooting

### Products Not Showing in Modal
- Verify stock items exist in your location
- Check branch/location filter
- Ensure stock quantity > 0

### Stock Not Reducing
- Check Supabase permissions
- Verify migration was applied
- Check browser console for errors

### Purchases Not Displaying
- Refresh the page (F5)
- Check customer purchases were created
- Verify correct branch/location selected

## Support Tips

- Always run the migration before using the feature
- Check browser console (F12) for any errors
- Verify Supabase connection is active
- Test with a sample customer first
- Keep backups before running migrations

## Next Steps

After setup:
1. Test creating a customer with products
2. Verify stock is reduced correctly
3. Check purchase history displays
4. Try filtering and searching
5. Verify reports show accurate data

---
Created: May 2026
Feature: New Customer Product Selection & Inventory Management
\`

console.log(setupGuide)
