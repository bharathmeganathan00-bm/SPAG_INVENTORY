-- Delete all test/demo vendor and sales data from the linked database.
-- This excludes unrelated stock, customer, service, attendance, and account data.

begin;

delete from public.vendor_cheque_status_history;
delete from public.vendor_purchase_payment_transactions;
delete from public.vendor_cheques;
delete from public.vendor_purchase_payments;
delete from public.customer_sale_payment_transactions;
delete from public.customer_sale_payment_schedules;
delete from public.sale_items;
delete from public.sales;
delete from public.vendor_stock_movements;
delete from public.vendor_products;
delete from public.vendors;

commit;
