# Create team user

This Edge Function lets an active admin or manager create an email and/or
phone/password account from the Team accounts page. Supabase Auth stores the
password (minimum 6 characters); the function creates and activates the matching `app_users` profile.
Managers can create admin, manager, technician, and staff accounts. Staff have the same workspace permissions as technicians.

## Database prerequisites

In the same Supabase project as the app, run
`supabase/SPAG_GLOBAL_COMPLETE_SETUP.sql` once in the SQL Editor.
Apply the [Staff role migration](../../migrations/20261230120000_staff_role.sql) before creating staff accounts.

## Deploy

Use the Supabase CLI from the repository root:

```text
supabase login
supabase link --project-ref YOUR_PROJECT_REF
supabase functions deploy create-team-user
supabase functions deploy delete-team-user
```

The Edge Function uses Supabase's `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and
`SUPABASE_SERVICE_ROLE_KEY` environment values. The service-role key must only
be available to the Edge Function; never add it to `.env`, the browser app, or
client-side code. Do not disable JWT verification for this function.

Enable the Phone provider in Supabase Auth before creating phone-only accounts.
Email-only accounts can sign in with their email. Users with both identifiers
can sign in with either one.
