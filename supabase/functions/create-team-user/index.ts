import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const jsonResponse = (body: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })

function normalizePhone(phone: string) {
  const value = phone.trim().replace(/[\s()-]/g, '')
  if (value.startsWith('+')) return value
  if (value.startsWith('91') && value.length === 12) return `+${value}`
  if (/^\d{10}$/.test(value)) return `+91${value}`
  return value
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (request.method !== 'POST') return jsonResponse({ error: 'Method not allowed.' }, 405)

  const authorization = request.headers.get('Authorization')
  if (!authorization?.startsWith('Bearer ')) {
    return jsonResponse({ error: 'Sign in again before creating an account.' }, 401)
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    console.error('Missing Supabase Edge Function environment configuration.')
    return jsonResponse({ error: 'User creation is not configured. Contact the project administrator.' }, 500)
  }

  const token = authorization.slice('Bearer '.length)
  const authClient = createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data: authData, error: authError } = await authClient.auth.getUser(token)
  if (authError || !authData.user) {
    return jsonResponse({ error: 'Your session is invalid or expired. Sign in again.' }, 401)
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data: caller, error: callerError } = await adminClient
    .from('app_users')
    .select('role, status, tenant_id')
    .eq('id', authData.user.id)
    .maybeSingle()

  if (callerError) {
    console.error('Unable to verify team-account creator:', callerError.message)
    return jsonResponse({ error: 'Could not verify your account permissions.' }, 500)
  }
  if (!caller || caller.status !== 'active' || !caller.tenant_id || !['admin', 'manager'].includes(caller.role)) {
    return jsonResponse({ error: 'Only an active admin or manager can create team accounts.' }, 403)
  }
  const { data: tenant, error: tenantError } = await adminClient
    .from('tenants')
    .select('status,is_demo,demo_ends_on')
    .eq('id', caller.tenant_id)
    .maybeSingle()
  if (tenantError) {
    console.error('Unable to verify team-account creator tenant:', tenantError.message)
    return jsonResponse({ error: 'Could not verify your client workspace.' }, 500)
  }
  const today = new Date().toISOString().slice(0, 10)
  if (
    !tenant ||
    tenant.status !== 'active' ||
    (tenant.is_demo && (!tenant.demo_ends_on || tenant.demo_ends_on < today))
  ) {
    return jsonResponse({ error: 'Your client workspace is suspended or unavailable.' }, 403)
  }

  let input: Record<string, unknown>
  try {
    input = await request.json()
  } catch {
    return jsonResponse({ error: 'Request body must be valid JSON.' }, 400)
  }

  const name = typeof input.name === 'string' ? input.name.trim() : ''
  const email = typeof input.email === 'string' ? input.email.trim().toLowerCase() : ''
  const phone = typeof input.phone === 'string' && input.phone.trim()
    ? normalizePhone(input.phone)
    : ''
  const password = typeof input.password === 'string' ? input.password : ''
  const role = typeof input.role === 'string' ? input.role : ''
  const area = typeof input.area === 'string' && input.area.trim() ? input.area.trim() : 'ALL'

  if (!name || name.length > 100) return jsonResponse({ error: 'Enter a name up to 100 characters.' }, 400)
  if (!email && !phone) return jsonResponse({ error: 'Enter a phone number, an email address, or both.' }, 400)
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return jsonResponse({ error: 'Enter a valid email address.' }, 400)
  }
  if (phone && !/^\+[1-9]\d{7,14}$/.test(phone)) {
    return jsonResponse({ error: 'Enter a valid phone number, including its country code.' }, 400)
  }
  if (password.length < 6 || password.length > 128) {
    return jsonResponse({ error: 'Password must be between 6 and 128 characters.' }, 400)
  }
  if (!['admin', 'manager', 'technician', 'staff'].includes(role)) {
    return jsonResponse({ error: 'Choose a valid team role.' }, 400)
  }
  if (area.length > 100) return jsonResponse({ error: 'Area must be 100 characters or fewer.' }, 400)

  const newUser: {
    email?: string
    email_confirm?: boolean
    phone?: string
    phone_confirm?: boolean
    password: string
    user_metadata: { name: string }
  } = {
    password,
    user_metadata: { name },
  }
  if (email) {
    newUser.email = email
    newUser.email_confirm = true
  }
  if (phone) {
    newUser.phone = phone
    newUser.phone_confirm = true
  }

  const { data: created, error: createError } = await adminClient.auth.admin.createUser(newUser)
  if (createError || !created.user) {
    return jsonResponse({ error: createError?.message || 'Supabase did not return the created user.' }, 400)
  }

  const profile = {
    id: created.user.id,
    name,
    phone: phone || null,
    email: email || null,
    role,
    area,
    status: 'active',
    tenant_id: caller.tenant_id,
  }
  const { error: profileError } = await adminClient
    .from('app_users')
    .upsert(profile, { onConflict: 'id' })

  if (profileError) {
    console.error('Profile creation failed for new Auth user:', profileError.message)
    const { error: cleanupError } = await adminClient.auth.admin.deleteUser(created.user.id)
    if (cleanupError) {
      console.error('Could not roll back Auth user after profile creation failed:', cleanupError.message)
      return jsonResponse({
        error: `Profile creation failed (${profileError.message}); the Auth user remains and needs administrator cleanup.`,
      }, 500)
    }
    return jsonResponse({ error: `Profile creation failed: ${profileError.message}` }, 500)
  }

  return jsonResponse({ user: { id: created.user.id, name, email: email || null, phone: phone || null, role, area } }, 201)
})
