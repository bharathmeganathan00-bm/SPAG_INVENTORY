import { useCallback, useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import { fmt12, fmtD } from '../lib/utils'

const DAY = 24 * 60 * 60 * 1000

function activityState(lastSeenAt) {
  if (!lastSeenAt) return 'inactive'
  const age = Date.now() - new Date(lastSeenAt).getTime()
  if (age <= 7 * DAY) return 'active'
  if (age <= 30 * DAY) return 'at-risk'
  return 'inactive'
}

function relativeTime(value) {
  if (!value) return 'Never'
  const minutes = Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 60000))
  if (minutes < 1) return 'Just now'
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h ago`
  const days = Math.floor(hours / 24)
  if (days < 30) return `${days}d ago`
  return fmtD(value)
}

const activityLabels = {
  active: 'Active · 7 days',
  'at-risk': 'At risk · 8–30 days',
  inactive: 'Inactive · 30+ days',
}

const activityStyles = {
  active: 'bg-green-50 text-green-700',
  'at-risk': 'bg-amber-50 text-amber-700',
  inactive: 'bg-gray-100 text-gray-600',
}

function formatPrice(value) {
  return `₹${Number(value || 0).toLocaleString('en-IN', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })}/mo`
}

export default function TenantActivity() {
  const [tenants, setTenants] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState('all')
  const [expandedTenant, setExpandedTenant] = useState('')

  const loadActivity = useCallback(async () => {
    setLoading(true)
    setError('')
    const { data, error: loadError } = await supabase.rpc('get_platform_tenant_activity')
    if (loadError) {
      setTenants([])
      setError(`Unable to load tenant activity: ${loadError.message}`)
    } else {
      setTenants(data || [])
    }
    setLoading(false)
  }, [])

  useEffect(() => { void loadActivity() }, [loadActivity])

  const filteredTenants = useMemo(() => {
    const normalizedSearch = search.trim().toLowerCase()
    return tenants.filter(tenant => {
      const state = activityState(tenant.last_seen_at)
      const matchesFilter = filter === 'all' || filter === state
      const matchesSearch = !normalizedSearch || [tenant.name, tenant.slug, tenant.last_seen_user_name]
        .some(value => value?.toLowerCase().includes(normalizedSearch))
      return matchesFilter && matchesSearch
    })
  }, [tenants, search, filter])

  const totals = useMemo(() => ({
    all: tenants.length,
    active: tenants.filter(tenant => activityState(tenant.last_seen_at) === 'active').length,
    'at-risk': tenants.filter(tenant => activityState(tenant.last_seen_at) === 'at-risk').length,
    inactive: tenants.filter(tenant => activityState(tenant.last_seen_at) === 'inactive').length,
  }), [tenants])

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-gray-800">Tenant activity</h1>
          <p className="mt-1 text-sm text-gray-500">
            Workspace engagement, account health, and platform usage across all clients.
          </p>
        </div>
        <button type="button" className="btn" onClick={() => void loadActivity()} disabled={loading}>
          {loading ? 'Refreshing…' : 'Refresh'}
        </button>
      </header>

      {error && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          <p>{error}</p>
          <p className="mt-1 text-xs">Verify the tenant activity tracking migration and Supabase access, then refresh this page.</p>
        </div>
      )}

      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-label="Tenant activity summary">
        {[
          { key: 'all', label: 'Total tenants', color: 'text-slate-800' },
          { key: 'active', label: 'Active this week', color: 'text-green-700' },
          { key: 'at-risk', label: 'At risk', color: 'text-amber-700' },
          { key: 'inactive', label: 'Inactive', color: 'text-gray-600' },
        ].map(card => (
          <article key={card.key} className="rounded-xl border border-gray-100 bg-white p-4">
            <p className="text-xs font-medium uppercase tracking-wide text-gray-500">{card.label}</p>
            <p className={`mt-2 text-2xl font-bold ${card.color}`}>{totals[card.key]}</p>
          </article>
        ))}
      </section>

      <section className="overflow-hidden rounded-xl border border-gray-100 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-100 p-4">
          <div>
            <h2 className="font-semibold text-gray-800">Workspace usage</h2>
            <p className="mt-1 text-xs text-gray-500">Activity is based on signed-in workspace users; inactive means no heartbeat in 30+ days.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <input
              className="input w-full sm:w-56"
              type="search"
              placeholder="Search workspaces…"
              aria-label="Search workspaces"
              value={search}
              onChange={event => setSearch(event.target.value)}
            />
            <select className="input w-auto" aria-label="Filter by activity" value={filter} onChange={event => setFilter(event.target.value)}>
              <option value="all">All activity</option>
              <option value="active">Active this week</option>
              <option value="at-risk">At risk</option>
              <option value="inactive">Inactive</option>
            </select>
          </div>
        </div>

        {loading ? (
          <p className="p-5 text-sm text-gray-500">Loading tenant activity…</p>
        ) : filteredTenants.length === 0 ? (
          <p className="p-5 text-sm text-gray-500">{tenants.length ? 'No tenants match these filters.' : 'No tenants found.'}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-[1080px] w-full border-collapse text-left">
              <thead>
                <tr>
                  <th className="th">Workspace</th>
                  <th className="th">Recent activity</th>
                  <th className="th">Users</th>
                  <th className="th">Customers</th>
                  <th className="th">Jobs</th>
                  <th className="th">Service calls</th>
                  <th className="th">Inventory</th>
                  <th className="th">Plan</th>
                  <th className="th">Details</th>
                </tr>
              </thead>
              <tbody>
                {filteredTenants.map(tenant => {
                  const state = activityState(tenant.last_seen_at)
                  const expanded = expandedTenant === tenant.tenant_id
                  const isSuspended = tenant.status !== 'active'
                  return (
                    <TenantRow
                      key={tenant.tenant_id}
                      tenant={tenant}
                      state={state}
                      expanded={expanded}
                      isSuspended={isSuspended}
                      onToggle={() => setExpandedTenant(expanded ? '' : tenant.tenant_id)}
                    />
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  )
}

function TenantRow({ tenant, state, expanded, isSuspended, onToggle }) {
  return (
    <>
      <tr className="hover:bg-gray-50">
        <td className="td">
          <div className="font-semibold text-gray-800">{tenant.name}</div>
          <div className="mt-1 text-xs text-gray-500">{tenant.slug}</div>
          <span className={`mt-1 inline-block badge ${isSuspended ? 'badge-danger' : 'badge-ok'}`}>
            {isSuspended ? 'Suspended' : 'Active account'}
          </span>
        </td>
        <td className="td">
          <span className={`badge ${activityStyles[state]}`}>{activityLabels[state]}</span>
          <div className="mt-1 font-medium text-gray-700">{relativeTime(tenant.last_seen_at)}</div>
          <div className="mt-1 text-xs text-gray-500">
            {tenant.last_seen_at ? `${fmt12(tenant.last_seen_at)} · ` : ''}
            {tenant.last_seen_user_name ? `${tenant.last_seen_user_name} · ${tenant.last_seen_user_role}` : 'No recorded session'}
          </div>
        </td>
        <td className="td">
          <span className="font-semibold text-gray-800">{tenant.active_user_count}</span>
          <span className="text-gray-500"> / {tenant.total_user_count}</span>
          <div className="text-xs text-gray-500">active / total</div>
        </td>
        <td className="td">{tenant.customer_count}</td>
        <td className="td">{tenant.job_count}</td>
        <td className="td">{tenant.service_call_count}</td>
        <td className="td">{tenant.stock_count}</td>
        <td className="td">
          <div className="font-medium text-gray-700">{tenant.plan_name}</div>
          <div className="mt-1 text-xs text-gray-500">{formatPrice(tenant.monthly_price)}</div>
        </td>
        <td className="td">
          <button type="button" className="btn btn-sm" aria-expanded={expanded} onClick={onToggle}>
            {expanded ? 'Hide' : 'View'}
          </button>
        </td>
      </tr>
      {expanded && (
        <tr className="bg-gray-50">
          <td className="td" colSpan={9}>
            <div className="grid gap-3 py-1 text-xs sm:grid-cols-2 lg:grid-cols-4">
              <Detail label="Created" value={fmtD(tenant.created_at)} />
              <Detail label="Billing status" value={tenant.billing_status} />
              <Detail label="Next billing date" value={fmtD(tenant.billing_due_date)} />
              <Detail label="Last payment" value={fmtD(tenant.last_payment_date)} />
              <Detail label="Last record activity" value={relativeTime(tenant.last_data_activity)} />
              <Detail label="Demo workspace" value={tenant.is_demo ? `Yes · ends ${fmtD(tenant.demo_ends_on)}` : 'No'} />
              <Detail label="Account status" value={isSuspended ? 'Suspended' : 'Active'} />
              <Detail label="Last user role" value={tenant.last_seen_user_role || '—'} />
            </div>
          </td>
        </tr>
      )}
    </>
  )
}

function Detail({ label, value }) {
  return (
    <div>
      <span className="text-gray-500">{label}: </span>
      <span className="font-medium capitalize text-gray-700">{value || '—'}</span>
    </div>
  )
}
