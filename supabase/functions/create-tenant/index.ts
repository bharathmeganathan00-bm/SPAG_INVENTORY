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

Deno.serve(async request => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (request.method !== 'POST') return jsonResponse({ error: 'Method not allowed.' }, 405)

  const authorization = request.headers.get('Authorization')
  if (!authorization?.startsWith('Bearer ')) {
    return jsonResponse({ error: 'Sign in as the platform owner to create a client.' }, 401)
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    console.error('Missing Supabase Edge Function environment configuration.')
    return jsonResponse({ error: 'Tenant creation is not configured. Contact the project administrator.' }, 500)
  }

  const authClient = createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data: authData, error: authError } = await authClient.auth.getUser(authorization.slice('Bearer '.length))
  if (authError || !authData.user) {
    return jsonResponse({ error: 'Your session is invalid or expired. Sign in again.' }, 401)
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data: platformAdmin, error: platformError } = await adminClient
    .from('platform_admins')
    .select('user_id')
    .eq('user_id', authData.user.id)
    .maybeSingle()

  if (platformError) {
    console.error('Unable to verify platform owner:', platformError.message)
    return jsonResponse({ error: 'Could not verify platform owner permissions.' }, 500)
  }
  if (!platformAdmin) return jsonResponse({ error: 'Only the platform owner can create client tenants.' }, 403)
  const { data: ownerProfile, error: ownerProfileError } = await adminClient
    .from('app_users')
    .select('status')
    .eq('id', authData.user.id)
    .maybeSingle()

  if (ownerProfileError) {
    console.error('Unable to verify platform owner account status:', ownerProfileError.message)
    return jsonResponse({ error: 'Could not verify platform owner account status.' }, 500)
  }
  if (!ownerProfile || ownerProfile.status !== 'active') {
    return jsonResponse({ error: 'Only an active platform owner can create client tenants.' }, 403)
  }

  let input: Record<string, unknown>
  try {
    input = await request.json()
  } catch {
    return jsonResponse({ error: 'Request body must be valid JSON.' }, 400)
  }

  const tenantName = typeof input.tenantName === 'string' ? input.tenantName.trim() : ''
  const adminName = typeof input.adminName === 'string' ? input.adminName.trim() : ''
  const email = typeof input.email === 'string' ? input.email.trim().toLowerCase() : ''
  const phone = typeof input.phone === 'string' && input.phone.trim() ? normalizePhone(input.phone) : ''
  const password = typeof input.password === 'string' ? input.password : ''

  if (!tenantName || tenantName.length > 100) return jsonResponse({ error: 'Enter a client name up to 100 characters.' }, 400)
  if (!adminName || adminName.length > 100) return jsonResponse({ error: 'Enter an administrator name up to 100 characters.' }, 400)
  if (!email && !phone) return jsonResponse({ error: 'Enter the client administrator email, phone, or both.' }, 400)
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return jsonResponse({ error: 'Enter a valid email address.' }, 400)
  }
  if (phone && !/^\+[1-9]\d{7,14}$/.test(phone)) {
    return jsonResponse({ error: 'Enter a valid phone number, including its country code.' }, 400)
  }
  if (password.length < 8 || password.length > 128) {
    return jsonResponse({ error: 'Temporary password must be between 8 and 128 characters.' }, 400)
  }

  const slug = tenantName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 70)
  if (!slug) return jsonResponse({ error: 'Client name must include letters or numbers.' }, 400)

  const { data: tenant, error: tenantError } = await adminClient
    .from('tenants')
    .insert({ name: tenantName, slug, created_by: authData.user.id })
    .select('id, name, slug')
    .single()

  if (tenantError || !tenant) {
    return jsonResponse({ error: tenantError?.message || 'Could not create the client tenant.' }, 400)
  }

  const { error: settingsError } = await adminClient.from('app_settings').insert([
    { tenant_id: tenant.id, key: 'analytics_shared', value: 'false' },
    { tenant_id: tenant.id, key: 'b2c_monthly_target', value: '1500000' },
    { tenant_id: tenant.id, key: 'b2b_monthly_target', value: '3500000' },
    { tenant_id: tenant.id, key: 'attendance_qr_value', value: '' },
  ])
  if (settingsError) {
    console.error('Could not initialize client settings:', settingsError.message)
    const { error: deleteTenantError } = await adminClient.from('tenants').delete().eq('id', tenant.id)
    if (deleteTenantError) console.error('Could not roll back tenant after settings initialization failed:', deleteTenantError.message)
    return jsonResponse({ error: `Could not initialize the client workspace: ${settingsError.message}` }, 500)
  }

  const { error: branchesError } = await adminClient.from('branches').insert([
    { tenant_id: tenant.id, id: 'branch_1', name: 'Main Branch' },
    { tenant_id: tenant.id, id: 'head_office', name: 'Head Office' },
  ])
  if (branchesError) {
    console.error('Could not initialize client branches:', branchesError.message)
    const { error: deleteSettingsError } = await adminClient.from('app_settings').delete().eq('tenant_id', tenant.id)
    if (deleteSettingsError) console.error('Could not roll back client settings:', deleteSettingsError.message)
    const { error: deleteTenantError } = await adminClient.from('tenants').delete().eq('id', tenant.id)
    if (deleteTenantError) console.error('Could not roll back tenant after branch initialization failed:', deleteTenantError.message)
    return jsonResponse({ error: `Could not initialize client branches: ${branchesError.message}` }, 500)
  }

  const newUser: {
    email?: string
    email_confirm?: boolean
    phone?: string
    phone_confirm?: boolean
    password: string
    user_metadata: { name: string }
  } = {
    password,
    user_metadata: { name: adminName },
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
    const { error: deleteSettingsError } = await adminClient.from('app_settings').delete().eq('tenant_id', tenant.id)
    if (deleteSettingsError) console.error('Could not roll back client settings:', deleteSettingsError.message)
    const { error: deleteBranchesError } = await adminClient.from('branches').delete().eq('tenant_id', tenant.id)
    if (deleteBranchesError) console.error('Could not roll back client branches:', deleteBranchesError.message)
    const { error: deleteTenantError } = await adminClient.from('tenants').delete().eq('id', tenant.id)
    if (deleteTenantError) console.error('Could not roll back tenant after Auth user creation failed:', deleteTenantError.message)
    return jsonResponse({ error: createError?.message || 'Supabase did not return the client administrator account.' }, 400)
  }

  const { error: profileError } = await adminClient.from('app_users').upsert({
    id: created.user.id,
    name: adminName,
    phone: phone || null,
    email: email || null,
    role: 'admin',
    area: 'ALL',
    status: 'active',
    tenant_id: tenant.id,
  }, { onConflict: 'id' })

  if (profileError) {
    console.error('Client administrator profile creation failed:', profileError.message)
    const { error: deleteUserError } = await adminClient.auth.admin.deleteUser(created.user.id)
    if (deleteUserError) console.error('Could not roll back client Auth user:', deleteUserError.message)
    const { error: deleteSettingsError } = await adminClient.from('app_settings').delete().eq('tenant_id', tenant.id)
    if (deleteSettingsError) console.error('Could not roll back client settings:', deleteSettingsError.message)
    const { error: deleteBranchesError } = await adminClient.from('branches').delete().eq('tenant_id', tenant.id)
    if (deleteBranchesError) console.error('Could not roll back client branches:', deleteBranchesError.message)
    const { error: deleteTenantError } = await adminClient.from('tenants').delete().eq('id', tenant.id)
    if (deleteTenantError) console.error('Could not roll back tenant after profile creation failed:', deleteTenantError.message)
    return jsonResponse({ error: `Client administrator profile creation failed: ${profileError.message}` }, 500)
  }

  return jsonResponse({
    tenant: { id: tenant.id, name: tenant.name, slug: tenant.slug },
    admin: { id: created.user.id, name: adminName, email: email || null, phone: phone || null },
  }, 201)
})
