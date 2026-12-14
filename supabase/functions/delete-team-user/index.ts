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
    return jsonResponse({ error: 'Sign in again before deleting an account.' }, 401)
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    console.error('Missing Supabase Edge Function environment configuration.')
    return jsonResponse({ error: 'Account deletion is not configured. Contact the project administrator.' }, 500)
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
  const { data: caller, error: callerError } = await adminClient
    .from('app_users')
    .select('role,status,tenant_id')
    .eq('id', authData.user.id)
    .maybeSingle()

  if (callerError) {
    console.error('Unable to verify team-account deleter:', callerError.message)
    return jsonResponse({ error: 'Could not verify your account permissions.' }, 500)
  }
  if (!caller || caller.status !== 'active' || !caller.tenant_id || !['admin', 'manager'].includes(caller.role)) {
    return jsonResponse({ error: 'Only an active admin or manager can delete team accounts.' }, 403)
  }

  let input: Record<string, unknown>
  try {
    input = await request.json()
  } catch {
    return jsonResponse({ error: 'Request body must be valid JSON.' }, 400)
  }

  const targetUserId = typeof input.targetUserId === 'string' ? input.targetUserId : ''
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(targetUserId)) {
    return jsonResponse({ error: 'Choose a valid team account.' }, 400)
  }
  if (targetUserId === authData.user.id) {
    return jsonResponse({ error: 'You cannot delete your own account.' }, 400)
  }

  const { data: target, error: targetError } = await adminClient
    .from('app_users')
    .select('id,name,role,status,tenant_id')
    .eq('id', targetUserId)
    .maybeSingle()

  if (targetError) {
    console.error('Unable to load team account for deletion:', targetError.message)
    return jsonResponse({ error: 'Could not verify the selected team account.' }, 500)
  }
  if (!target || target.tenant_id !== caller.tenant_id) {
    return jsonResponse({ error: 'The selected team account was not found in your workspace.' }, 404)
  }
  if (caller.role !== 'admin' && target.role === 'admin') {
    return jsonResponse({ error: 'Only an admin can delete another admin account.' }, 403)
  }

  if (target.role === 'admin' && target.status === 'active') {
    const { count, error: adminsError } = await adminClient
      .from('app_users')
      .select('id', { count: 'exact', head: true })
      .eq('tenant_id', caller.tenant_id)
      .eq('role', 'admin')
      .eq('status', 'active')

    if (adminsError) {
      console.error('Unable to check remaining workspace admins:', adminsError.message)
      return jsonResponse({ error: 'Could not verify whether another admin can manage this workspace.' }, 500)
    }
    if ((count || 0) <= 1) {
      return jsonResponse({ error: 'The last active admin cannot be deleted. Add another active admin first.' }, 400)
    }
  }

  const { error: deleteError } = await adminClient.auth.admin.deleteUser(target.id)
  if (deleteError) {
    console.error('Unable to delete team account:', deleteError.message)
    return jsonResponse({ error: `Could not delete ${target.name}: ${deleteError.message}` }, 500)
  }

  return jsonResponse({ user: { id: target.id, name: target.name } })
})
