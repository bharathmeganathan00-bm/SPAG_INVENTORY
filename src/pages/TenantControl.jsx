import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { fmtD } from '../lib/utils'

const EMPTY_FORM = {
  tenantName: '',
  managerName: '',
  email: '',
  phone: '',
  password: '',
}

const EMPTY_DRAFT = {
  name: '',
  logo_url: '',
  plan_name: 'Free',
  monthly_price: '0',
  billing_status: 'comped',
  billing_due_date: '',
  last_payment_date: '',
  is_demo: false,
  demo_ends_on: '',
}

function toDraft(tenant) {
  return {
    name: tenant.name || '',
    logo_url: tenant.logo_url || '',
    plan_name: tenant.plan_name || 'Free',
    monthly_price: String(tenant.monthly_price ?? 0),
    billing_status: tenant.billing_status || 'comped',
    billing_due_date: tenant.billing_due_date || '',
    last_payment_date: tenant.last_payment_date || '',
    is_demo: tenant.is_demo || false,
    demo_ends_on: tenant.demo_ends_on || '',
  }
}

function displayBillingStatus(tenant) {
  if (tenant.billing_status === 'unpaid' && tenant.billing_due_date &&
      tenant.billing_due_date < new Date().toISOString().slice(0, 10)) {
    return 'overdue'
  }
  return tenant.billing_status
}

export default function TenantControl() {
  const [tenants, setTenants] = useState([])
  const [drafts, setDrafts] = useState({})
  const [managers, setManagers] = useState({})
  const [form, setForm] = useState(EMPTY_FORM)
  const [loading, setLoading] = useState(true)
  const [creating, setCreating] = useState(false)
  const [savingTenant, setSavingTenant] = useState('')
  const [updatingStatus, setUpdatingStatus] = useState('')
  const [removingManager, setRemovingManager] = useState('')
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')

  const loadTenants = useCallback(async () => {
    setLoading(true)
    setError('')
    const [{ data: tenantRows, error: tenantError }, { data: userRows, error: userError }] = await Promise.all([
      supabase
        .from('tenants')
        .select('id,name,slug,logo_url,status,created_at,plan_name,monthly_price,billing_status,billing_due_date,last_payment_date,is_demo,demo_ends_on')
        .order('created_at', { ascending: false }),
      supabase
        .from('app_users')
        .select('id,tenant_id,name,email,phone,role,status')
        .eq('role', 'manager'),
    ])

    if (tenantError || userError) {
      setError(`Unable to load tenant details: ${tenantError?.message || userError?.message}`)
      setTenants([])
      setManagers({})
    } else {
      const loadedTenants = tenantRows || []
      const managerMap = {}
      for (const user of userRows || []) {
        if (!user.tenant_id || user.status !== 'active') continue
        if (!managerMap[user.tenant_id]) managerMap[user.tenant_id] = []
        managerMap[user.tenant_id].push(user)
      }
      setTenants(loadedTenants)
      setDrafts(Object.fromEntries(loadedTenants.map(tenant => [tenant.id, toDraft(tenant)])))
      setManagers(managerMap)
    }
    setLoading(false)
  }, [])

  useEffect(() => { void loadTenants() }, [loadTenants])

  const setField = field => event => setForm(current => ({ ...current, [field]: event.target.value }))

  function setTenantField(tenantId, field, value) {
    setDrafts(current => ({
      ...current,
      [tenantId]: { ...current[tenantId], [field]: value },
    }))
  }

  async function createTenant(event) {
    event.preventDefault()
    setCreating(true)
    setError('')
    setSuccess('')

    const { data, error: functionError } = await supabase.functions.invoke('create-tenant', {
      body: {
        ...form,
        tenantName: form.tenantName.trim(),
        managerName: form.managerName.trim(),
        email: form.email.trim(),
        phone: form.phone.trim(),
      },
    })

    if (functionError || data?.error) {
      let detail = data?.error || functionError?.message || 'Unknown error'
      if (functionError?.context instanceof Response) {
        try {
          const response = await functionError.context.clone().json()
          if (response?.error) detail = response.error
        } catch {
          detail = `Tenant function returned HTTP ${functionError.context.status}.`
        }
      }
      setError(`Unable to create tenant: ${detail}`)
      setCreating(false)
      return
    }

    setSuccess(`Tenant "${data.tenant.name}" and its first manager were created.`)
    setForm(EMPTY_FORM)
    await loadTenants()
    setCreating(false)
  }

  async function saveTenant(tenant) {
    const draft = drafts[tenant.id]
    if (!draft) return
    setError('')
    setSuccess('')
    setSavingTenant(tenant.id)

    const monthlyPrice = Number(draft.monthly_price)
    if (!Number.isFinite(monthlyPrice) || monthlyPrice < 0) {
      setError('Monthly subscription amount must be zero or more.')
      setSavingTenant('')
      return
    }

    const { error: saveError } = await supabase.rpc('update_tenant_management', {
      p_tenant_id: tenant.id,
      p_name: draft.name.trim(),
      p_logo_url: draft.logo_url.trim() || null,
      p_plan_name: draft.plan_name.trim(),
      p_monthly_price: monthlyPrice,
      p_billing_status: draft.billing_status,
      p_billing_due_date: draft.billing_due_date || null,
      p_last_payment_date: draft.last_payment_date || null,
      p_is_demo: draft.is_demo,
      p_demo_ends_on: draft.is_demo ? draft.demo_ends_on || null : null,
    })

    if (saveError) {
      setError(`Unable to save ${tenant.name}: ${saveError.message}`)
      setSavingTenant('')
      return
    }

    setSuccess(`${draft.name.trim()} tenant settings saved.`)
    await loadTenants()
    setSavingTenant('')
  }

  async function updateTenantStatus(tenant) {
    const nextStatus = tenant.status === 'active' ? 'suspended' : 'active'
    const action = nextStatus === 'suspended' ? 'Freeze' : 'Unfreeze'
    if (!window.confirm(`${action} ${tenant.name}? ${nextStatus === 'suspended' ? 'Tenant users will lose access; their data will be preserved.' : 'Tenant users will regain access if their demo has not expired.'}`)) return

    setError('')
    setSuccess('')
    setUpdatingStatus(tenant.id)
    const { error: updateError } = await supabase.rpc('set_tenant_status', {
      p_tenant_id: tenant.id,
      p_status: nextStatus,
    })

    if (updateError) {
      setError(`Unable to update ${tenant.name}: ${updateError.message}`)
      setUpdatingStatus('')
      return
    }

    setSuccess(`${tenant.name} is now ${nextStatus === 'suspended' ? 'frozen' : 'active'}.`)
    await loadTenants()
    setUpdatingStatus('')
  }

  async function removeTenantManager(tenant, manager) {
    if (!window.confirm(`Remove ${manager.name} from ${tenant.name}? Their login will be disabled, and historical records will be preserved.`)) return

    setError('')
    setSuccess('')
    setRemovingManager(manager.id)

    try {
      const { data, error: functionError } = await supabase.functions.invoke('remove-tenant-manager', {
        body: { managerId: manager.id },
      })

      if (functionError || data?.error) {
        let detail = data?.error || functionError?.message || 'Unknown error'
        if (functionError?.context instanceof Response) {
          try {
            const response = await functionError.context.clone().json()
            if (response?.error) detail = response.error
          } catch {
            detail = `Manager removal function returned HTTP ${functionError.context.status}.`
          }
        }
        setError(`Unable to remove ${manager.name}: ${detail}`)
        return
      }

      setSuccess(`${manager.name} was removed from ${tenant.name}. Historical records were preserved.`)
      await loadTenants()
    } catch (removeError) {
      setError(`Unable to remove ${manager.name}: ${removeError.message || 'An unexpected error occurred.'}`)
    } finally {
      setRemovingManager('')
    }
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <header>
        <h1 className="text-xl font-bold text-gray-800">Agzus Technology Solutions</h1>
        <p className="mt-1 text-sm text-gray-500">Client management · Manage workspace branding, demo access, subscriptions, and account freezes.</p>
      </header>

      {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {success && <p role="status" className="rounded-lg border border-green-200 bg-green-50 p-3 text-sm text-green-700">{success}</p>}

      <form onSubmit={createTenant} className="grid gap-3 rounded-xl border border-gray-100 bg-white p-5 sm:grid-cols-2">
        <h2 className="text-base font-semibold text-gray-800 sm:col-span-2">Add a client and its first manager</h2>
        <label className="text-sm font-medium text-gray-700">
          Client / workspace name
          <input className="input mt-1 w-full" value={form.tenantName} onChange={setField('tenantName')} maxLength={100} required />
        </label>
        <label className="text-sm font-medium text-gray-700">
          Client manager name
          <input className="input mt-1 w-full" value={form.managerName} onChange={setField('managerName')} required />
        </label>
        <label className="text-sm font-medium text-gray-700">
          Manager email
          <input className="input mt-1 w-full" type="email" value={form.email} onChange={setField('email')} autoComplete="email" />
        </label>
        <label className="text-sm font-medium text-gray-700">
          Manager phone
          <input className="input mt-1 w-full" type="tel" value={form.phone} onChange={setField('phone')} placeholder="+91 9384149660" />
        </label>
        <label className="text-sm font-medium text-gray-700 sm:col-span-2">
          Temporary password
          <input className="input mt-1 w-full sm:max-w-md" type="password" value={form.password} onChange={setField('password')} minLength={8} maxLength={128} autoComplete="new-password" required />
          <span className="mt-1 block text-xs font-normal text-gray-500">At least 8 characters. Provide it to the client securely.</span>
        </label>
        <p className="text-xs text-gray-500 sm:col-span-2">Provide an email, phone, or both. After creation, configure the plan, billing status, or a demo period below.</p>
        <div className="flex justify-end sm:col-span-2">
          <button type="submit" className="btn btn-primary" disabled={creating}>
            {creating ? 'Creating…' : 'Create client'}
          </button>
        </div>
      </form>

      <section className="space-y-4">
        <div>
          <h2 className="text-base font-semibold text-gray-800">Client workspaces</h2>
          <p className="mt-1 text-sm text-gray-500">Edits are saved per client. Freezing blocks sign-in and data access but keeps all records for reactivation.</p>
        </div>
        {loading ? <p className="rounded-xl bg-white p-5 text-sm text-gray-500">Loading clients…</p> : tenants.length === 0 ? (
          <p className="rounded-xl bg-white p-5 text-sm text-gray-500">No client tenants found.</p>
        ) : tenants.map(tenant => {
          const draft = drafts[tenant.id] || EMPTY_DRAFT
          const managerList = managers[tenant.id] || []
          const billingStatus = displayBillingStatus(tenant)
          const isFrozen = tenant.status !== 'active'
          const demoExpired = tenant.is_demo && tenant.demo_ends_on < new Date().toISOString().slice(0, 10)

          return (
            <article key={tenant.id} className="space-y-5 rounded-xl border border-gray-100 bg-white p-5">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="flex min-w-0 items-center gap-3">
                  {tenant.logo_url
                    ? <img src={tenant.logo_url} alt="" className="h-12 w-12 rounded-lg border border-gray-100 object-contain p-1" />
                    : <div className="h-12 w-12 rounded-lg bg-gray-100" aria-hidden="true" />}
                  <div className="min-w-0">
                    <h3 className="truncate font-semibold text-gray-800">{tenant.name}</h3>
                    <p className="text-xs text-gray-500">{tenant.slug} · Created {fmtD(tenant.created_at)}</p>
                    <div className="mt-2 space-y-2">
                      {managerList.length ? managerList.map(manager => (
                        <div key={manager.id} className="flex flex-wrap items-center gap-2 text-sm text-gray-600">
                          <span>{[manager.name, manager.email, manager.phone].filter(Boolean).join(' · ')}</span>
                          <button
                            type="button"
                            className="btn btn-sm"
                            disabled={Boolean(removingManager)}
                            onClick={() => removeTenantManager(tenant, manager)}
                          >
                            {removingManager === manager.id ? 'Removing…' : 'Delete manager'}
                          </button>
                        </div>
                      )) : <p className="text-sm text-gray-600">No active client manager found</p>}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span className={`badge ${isFrozen || demoExpired ? 'badge-danger' : 'badge-ok'}`}>
                    {isFrozen ? 'frozen' : demoExpired ? 'demo expired' : 'active'}
                  </span>
                  <button
                    className="btn btn-sm"
                    disabled={updatingStatus === tenant.id}
                    onClick={() => updateTenantStatus(tenant)}
                  >
                    {updatingStatus === tenant.id ? 'Updating…' : isFrozen ? 'Unfreeze' : 'Freeze'}
                  </button>
                </div>
              </div>

              <div className="grid gap-4 border-t border-gray-100 pt-4 sm:grid-cols-2 lg:grid-cols-3">
                <label className="text-sm font-medium text-gray-700">
                  Workspace name
                  <input className="input mt-1 w-full" value={draft.name} maxLength={100} onChange={event => setTenantField(tenant.id, 'name', event.target.value)} />
                </label>
                <label className="text-sm font-medium text-gray-700">
                  Logo URL (HTTPS)
                  <input className="input mt-1 w-full" type="url" placeholder="https://…" value={draft.logo_url} onChange={event => setTenantField(tenant.id, 'logo_url', event.target.value)} />
                </label>
                <label className="text-sm font-medium text-gray-700">
                  Plan
                  <input className="input mt-1 w-full" value={draft.plan_name} maxLength={80} onChange={event => setTenantField(tenant.id, 'plan_name', event.target.value)} />
                </label>
                <label className="text-sm font-medium text-gray-700">
                  Monthly price
                  <input className="input mt-1 w-full" type="number" min="0" step="0.01" value={draft.monthly_price} onChange={event => setTenantField(tenant.id, 'monthly_price', event.target.value)} />
                </label>
                <label className="text-sm font-medium text-gray-700">
                  Billing status
                  <select className="input mt-1 w-full" value={draft.billing_status} onChange={event => setTenantField(tenant.id, 'billing_status', event.target.value)}>
                    <option value="unpaid">Unpaid</option>
                    <option value="paid">Paid</option>
                    <option value="overdue">Overdue</option>
                    <option value="comped">Comped / no charge</option>
                  </select>
                </label>
                <label className="text-sm font-medium text-gray-700">
                  Next billing date
                  <input className="input mt-1 w-full" type="date" value={draft.billing_due_date} onChange={event => setTenantField(tenant.id, 'billing_due_date', event.target.value)} />
                </label>
                <label className="text-sm font-medium text-gray-700">
                  Last payment date
                  <input className="input mt-1 w-full" type="date" value={draft.last_payment_date} onChange={event => setTenantField(tenant.id, 'last_payment_date', event.target.value)} />
                </label>
                <div className="space-y-2 sm:col-span-2 lg:col-span-2">
                  <label className="flex items-center gap-2 text-sm font-medium text-gray-700">
                    <input type="checkbox" checked={draft.is_demo} onChange={event => setTenantField(tenant.id, 'is_demo', event.target.checked)} />
                    Demo workspace (access ends after the expiry date)
                  </label>
                  {draft.is_demo && (
                    <label className="block text-sm font-medium text-gray-700">
                      Demo expiry date
                      <input className="input mt-1 w-full sm:max-w-xs" type="date" value={draft.demo_ends_on} onChange={event => setTenantField(tenant.id, 'demo_ends_on', event.target.value)} required />
                    </label>
                  )}
                  {tenant.is_demo && (
                    <p className="text-xs text-gray-500">
                      {demoExpired ? 'Expired demo tenants are blocked automatically.' : `Demo access is valid through ${fmtD(tenant.demo_ends_on)}.`}
                    </p>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-gray-100 pt-4">
                <p className="text-xs text-gray-500">
                  Subscription: {tenant.plan_name} · ₹{Number(tenant.monthly_price).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} / month · {billingStatus}
                  {tenant.billing_due_date ? ` · Due ${fmtD(tenant.billing_due_date)}` : ''}
                </p>
                <button className="btn btn-primary" disabled={savingTenant === tenant.id} onClick={() => saveTenant(tenant)}>
                  {savingTenant === tenant.id ? 'Saving…' : 'Save client settings'}
                </button>
              </div>
            </article>
          )
        })}
      </section>
    </div>
  )
}
