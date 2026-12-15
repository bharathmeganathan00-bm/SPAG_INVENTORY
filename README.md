# SPAGGLOBAL

Vendor, sales, service-stock, customer, job, attendance, EMI, and team-account management application.

## Supabase database setup

For a new, empty Supabase project, run [supabase/SPAG_GLOBAL_COMPLETE_SETUP.sql](supabase/SPAG_GLOBAL_COMPLETE_SETUP.sql) in the SQL Editor, then run these migrations in order:

1. [Vendor and sales](supabase/migrations/20261214200000_vendor_sales.sql)
2. [Vendor purchase payment tracking](supabase/migrations/20261214201500_vendor_purchase_payments.sql)
3. [Vendor payment history and management](supabase/migrations/20261214203000_vendor_management_and_payments.sql)
4. [Customer sale EMI payments](supabase/migrations/20261214220000_customer_sale_emi.sql)

For an existing installation, run only unapplied migrations, in order, in the Supabase SQL Editor. The third migration adds an immutable vendor payment transaction ledger, weekly/custom installment schedules, cheque status and reversal history, and safe vendor archival/deletion. It backfills payment transactions from existing fully paid schedules without changing existing sales or stock records. The fourth migration adds customer-side sale payment plans, EMI schedules, payment/refund ledger entries, and manager-only atomic RPCs. Existing sales remain marked as untracked rather than being assumed paid. Cancelling a sale restores stock and records reversals for customer payments; the refund itself must still be returned to the customer by staff. Archived vendors and their products remain available for historical reporting but cannot receive new stock or be sold.

These migrations add tenant-scoped tables/functions and preserve existing stock, customer, sale, and purchase history. Review and back up the target Supabase database before applying migrations. Do not run the complete setup script against a database containing application data. No additional environment variables or frontend deployment configuration are required; deploy the updated frontend after applying the unapplied migrations.

## Local development

```powershell
npm install
npm run dev
```

Create `.env` with the Supabase project's URL and publishable key (no new environment variables are required):

```text
VITE_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=YOUR_PUBLISHABLE_KEY
```

## Supabase Edge Functions

Deploy the account-management functions after linking the CLI to the same Supabase project:

```powershell
npx supabase login
npx supabase link --project-ref YOUR_PROJECT_REF
npx supabase functions deploy create-team-user
npx supabase functions deploy delete-team-user
npx supabase functions deploy create-tenant
npx supabase functions deploy remove-tenant-manager
```
