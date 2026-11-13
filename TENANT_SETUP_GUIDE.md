# Tenant rollout guide

This repository now includes tenant-isolated workspaces, client branding, a
platform-owner client control page, and tenant-scoped team-account creation.
The application code is ready, but the live Supabase project must be migrated
and the Edge Functions deployed before tenant accounts can sign in.

## 1. Back up the current Supabase project

Create a database backup before applying the tenant migration. The migration
adds `tenant_id` to every existing public table and assigns current records to
the `h2o-aqua` tenant.

Do not run `supabase/schema.sql` on the existing project: it drops application
tables. Do not run the old project setup/seed scripts again after the tenant
migration.

## 2. Run the tenant migration

In the Supabase Dashboard, open **SQL Editor**, paste the complete contents of
[`supabase/migrations/tenant_platform_foundation.sql`](./supabase/migrations/tenant_platform_foundation.sql),
and run it once. Run the existing auth/profile migrations first if they have not
already been applied. This migration expects the current application tables,
including `app_users`, `app_settings`, `branches`, `customers`, `purifiers`,
`service_calls`, and `call_enquiries`.

The migration keeps the existing data together in `h2o-aqua`; new tenants start
with their own empty workspace, settings, and branches.

After the tenant foundation is in place, run
[`supabase/migrations/job_customer_link.sql`](./supabase/migrations/job_customer_link.sql)
to persist the customer selected when creating a technician job and enable
technician payments to reduce that customer's existing EMI balance. The
technician-payment database function records the balance update and payment
history together, and prevents duplicate collection if job completion is retried.

## 3. Add platform-owner client controls

After the foundation migration, run
[`supabase/migrations/tenant_management_controls.sql`](./supabase/migrations/tenant_management_controls.sql)
in SQL Editor. It adds client plan and billing tracking, demo expiry, owner-managed
branding, and tenant access controls. If the foundation migration was already
applied, run only this new migration; do not rerun the foundation migration.

The owner portal supports manual subscription records; it does not charge
customers or renew subscriptions automatically. A demo remains usable through
its selected expiry date and is blocked on the following day. Freezing a client
blocks sign-in and tenant data access but preserves the client's records.
Reactivating an expired demo does not restore access until its demo period is
extended or demo mode is turned off.

## 4. Add platform-owner settings

Run [`supabase/migrations/platform_owner_settings.sql`](./supabase/migrations/platform_owner_settings.sql)
after the tenant foundation migration. It creates owner-only platform branding
and support-contact settings plus a public-read logo bucket with owner-only
uploads. The **Platform settings** page lets you change the platform name, logo,
support email, and support phone; these do not change any client's branding.

Run [`supabase/migrations/tenant_activity_tracking.sql`](./supabase/migrations/tenant_activity_tracking.sql)
after the tenant foundation and tenant management migrations to enable the
**Tenant activity** page. Signed-in tenant workspaces record a last-seen
heartbeat on entry and every five minutes. The page shows the most recently
active user, active/total users, customer/job/service-call/inventory counts,
record activity, and subscription details. Activity is grouped as active in
the last 7 days, at risk after 7 days, or inactive after 30 days or with no
recorded session. Only platform owners can read these tenant-level summaries.

## 5. Make your account the platform owner

Use the email or phone you already use to sign in to find your profile:

```sql
select id, name, email, phone, role, status, tenant_id
from public.app_users
where lower(coalesce(email, '')) = lower('YOUR_LOGIN_EMAIL');
```

Or, if you sign in with a phone number:

```sql
select id, name, email, phone, role, status, tenant_id
from public.app_users
where phone = 'YOUR_PHONE_WITH_COUNTRY_CODE';
```

After confirming the row is yours, replace `YOUR_AUTH_USER_UUID` below with
that exact `id` and run:

```sql
update public.app_users
set role = 'admin',
    status = 'active',
    tenant_id = (select id from public.tenants where slug = 'h2o-aqua')
where id = 'YOUR_AUTH_USER_UUID';

insert into public.platform_admins (user_id)
values ('YOUR_AUTH_USER_UUID')
on conflict (user_id) do nothing;
```

The platform-owner role is stored in `platform_admins`, not in a client-editable
profile field. The account's `app_users.role` remains `admin` for compatibility
with the existing staff-role constraint; the app displays **Platform Owner**
when the account is in `platform_admins`. Only a profile in that table sees
platform-owner pages. Do not change `app_users.role` to `owner`.

## 6. Deploy the Edge Functions

From the repository folder, link the Supabase CLI to the same project used by
the app, then deploy both functions:

```text
supabase login
supabase link --project-ref YOUR_PROJECT_REF
supabase functions deploy create-team-user
supabase functions deploy create-tenant
supabase functions deploy remove-tenant-manager
```

The functions use Supabase's server-side `SUPABASE_SERVICE_ROLE_KEY`. Never put
that key in `.env`, browser code, or a client-facing document. The
`create-tenant` function creates a tenant and its first manager; the existing
`create-team-user` function lets an active tenant manager or admin create
manager, admin, and technician accounts only inside their tenant.

Email/phone identities are managed by Supabase Auth and must be globally unique
within this Supabase project.

## 7. Use the owner portal

After applying the platform settings and tenant activity migrations and
deploying the frontend, sign in as the platform owner. **Tenant activity** shows
workspace engagement and usage, **Client management** opens tenant configuration,
and **Platform settings** lets you update the Agzus Technology Solutions name,
logo, and support contacts. These platform settings are separate from each
client's workspace settings.

## 8. Create client workspaces and apply branding

Sign out and back in after migration. As platform owner:

1. Open **Client management**.
2. Create a tenant with the client name and first manager's contact and temporary
   password. Share the password securely.
3. Give the client manager the app URL. They can create admins, managers, and
   technicians in **Team accounts**.
4. A tenant admin can open **Settings** to change their workspace name/logo.
5. Manage workspace branding, demo expiry, monthly plan and payment dates,
   freeze/reactivate access, or disable a manager from **Client management**.
   Removing a manager disables their login and preserves their historical records.

Tenant data separation is enforced by Postgres row-level security. The app
header and document title use the signed-in tenant's branding. The unauthenticated
login screen remains platform-branded because no tenant is known until sign-in.

## 9. Verify tenant separation

Create a test tenant and test accounts before onboarding paying clients. Confirm
that a client manager can see its own data and staff, cannot access
`/tenant-control`, and cannot read another tenant's customer/stock/job data.
As platform owner, confirm client contact details and settings load, subscription
fields save, demos expire as expected, and freeze/reactivate blocks and restores
client access without deleting data.

Never use the destructive schema setup on a production database. After rolling
out, review any manually run SQL scripts before applying them: older scripts
may assume globally unique settings keys or disable RLS.
