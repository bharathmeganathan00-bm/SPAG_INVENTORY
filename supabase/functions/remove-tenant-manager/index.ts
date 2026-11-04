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

Deno.serve(async request => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (request.method !== 'POST') return jsonResponse({ error: 'Method not allowed.' }, 405)

  const authorization = request.headers.get('Authorization')
  if (!authorization?.startsWith('Bearer ')) {
    return jsonResponse({ error: 'Sign in as the platform owner to remove a manager.' }, 401)
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    console.error('Missing Supabase Edge Function environment configuration.')
    return jsonResponse({ error: 'Manager removal is not configured. Contact the project administrator.' }, 500)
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
  if (!platformAdmin) return jsonResponse({ error: 'Only the platform owner can remove tenant managers.' }, 403)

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
    return jsonResponse({ error: 'Only an active platform owner can remove tenant managers.' }, 403)
  }

  let input: Record<string, unknown>
  try {
    input = await request.json()
  } catch {
    return jsonResponse({ error: 'Request body must be valid JSON.' }, 400)
  }

  const managerId = typeof input.managerId === 'string' ? input.managerId : ''
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(managerId)) {
    return jsonResponse({ error: 'Choose a valid tenant manager.' }, 400)
  }

  const { data: manager, error: managerError } = await adminClient
    .from('app_users')
    .select('id, name, role, status, tenant_id')
    .eq('id', managerId)
    .maybeSingle()

  if (managerError) {
    console.error('Unable to load tenant manager for removal:', managerError.message)
    return jsonResponse({ error: 'Could not verify the selected tenant manager.' }, 500)
  }
  if (!manager || manager.role !== 'manager' || manager.status !== 'active' || !manager.tenant_id) {
    return jsonResponse({ error: 'The selected active tenant manager was not found.' }, 404)
  }

  const { error: banError } = await adminClient.auth.admin.updateUserById(manager.id, {
    ban_duration: '876000h',
  })
  if (banError) {
    console.error('Unable to disable tenant manager login:', banError.message)
    return jsonResponse({ error: `Could not disable the manager login: ${banError.message}` }, 500)
  }

  const { data: updatedProfile, error: profileError } = await adminClient
    .from('app_users')
    .update({ status: 'inactive' })
    .eq('id', manager.id)
    .eq('role', 'manager')
    .eq('status', 'active')
    .select('id')
    .maybeSingle()

  if (profileError || !updatedProfile) {
    const profileFailure = profileError?.message || 'The manager profile was no longer active.'
    console.error('Unable to deactivate tenant manager profile:', profileFailure)
    const { error: unbanError } = await adminClient.auth.admin.updateUserById(manager.id, {
      ban_duration: 'none',
    })
    if (unbanError) console.error('Could not restore tenant manager login after profile update failed:', unbanError.message)
    return jsonResponse({ error: `Could not remove ${manager.name}: ${profileFailure}` }, 500)
  }

  return jsonResponse({ manager: { id: manager.id, name: manager.name, tenantId: manager.tenant_id } })
})
