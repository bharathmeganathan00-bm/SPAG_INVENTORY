# Create team user

This Edge Function lets an active admin or manager create an email and/or
phone/password account from the Team accounts page. Supabase Auth stores the
password (minimum 6 characters); the function creates and activates the matching `app_users` profile.
Managers can create admin, manager, and technician accounts.

## Database prerequisites

In the same Supabase project as the app, run these migrations in SQL Editor:

1. `supabase/migrations/h2o_email_phone_login_compat.sql`
2. `supabase/migrations/allow_duplicate_app_user_phones.sql`

The second migration preserves existing profiles and removes the unique
constraint that prevents reusing a phone already present on a legacy profile.

## Deploy

Use the Supabase CLI from the repository root:

```text
supabase login
supabase link --project-ref YOUR_PROJECT_REF
supabase functions deploy create-team-user
```

The Edge Function uses Supabase's `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and
`SUPABASE_SERVICE_ROLE_KEY` environment values. The service-role key must only
be available to the Edge Function; never add it to `.env`, the browser app, or
client-side code. Do not disable JWT verification for this function.

Enable the Phone provider in Supabase Auth before creating phone-only accounts.
Email-only accounts can sign in with their email. Users with both identifiers
can sign in with either one.
