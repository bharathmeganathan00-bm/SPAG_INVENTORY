import { useCallback, useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import Modal, { ModalFooter } from '../components/Modal'
import { useAuth } from '../context/AuthContext'
import { useBusiness } from '../context/BusinessContext'
import { supabase } from '../lib/supabase'
import { fmtD } from '../lib/utils'
import {
  AMC_VISIT_COUNT, fetchWarrantyHistory, fetchWarrantyProducts, getServiceToday, getWarrantyStatus, WARRANTY_VISIT_COUNT,
} from '../lib/warranty'

const statusClass = {
  'Choose service plan': 'badge-warn',
  'AMC active': 'badge-ok',
  'AMC complete': 'badge-gray',
  'Normal service': 'badge-gray',
}

function StatusBadge({ product }) {
  const status = getWarrantyStatus(product)
  return <span className={`badge ${statusClass[status] || 'badge-blue'}`}>{status}</span>
}

function planActionLabel(product, canManage) {
  if (product.plan_type === 'amc') return 'View AMC'
  if (product.plan_type === 'normal') return 'View normal service'
  return canManage ? 'Choose plan' : 'View details'
}

function ProductDetails({ product, canManage, onClose, onChange }) {
  const [history, setHistory] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [actionError, setActionError] = useState('')
  const [saving, setSaving] = useState(false)
  const [complaint, setComplaint] = useState('')
  const [completion, setCompletion] = useState(null)
  const completedWarranty = Math.min(product.service_count, WARRANTY_VISIT_COUNT)
  const today = getServiceToday()
  const canChoosePlan = canManage && completedWarranty === WARRANTY_VISIT_COUNT && product.plan_type !== 'amc'
  const nextAmcVisit = history?.visits.find(visit => !visit.completed_on)
  const lastAmcDate = history?.visits.reduce(
    (latest, visit) => visit.completed_on > latest ? visit.completed_on : latest, ''
  )

  useEffect(() => {
    let active = true
    setHistory(null)
    setLoadError('')
    fetchWarrantyHistory(product).then(result => {
      if (active) setHistory(result)
    }).catch(error => {
      if (active) setLoadError(error.message)
    })
    return () => { active = false }
  }, [product])

  async function save(name, params, reset) {
    if (saving) return
    setActionError('')
    setSaving(true)
    try {
      const { error } = await supabase.rpc(name, params)
      if (error) throw error
      reset?.()
      await onChange()
    } catch (error) {
      setActionError(error.message)
    } finally {
      setSaving(false)
    }
  }

  function savePlan(planType) {
    return save('set_warranty_service_plan', {
      p_source: product.source,
      p_unit_id: product.unit_id,
      p_plan_type: planType,
    })
  }

  function saveComplaint(event) {
    event.preventDefault()
    const notes = complaint.trim()
    if (!notes) return setActionError('Enter a complaint or issue.')
    return save('add_warranty_complaint', {
      p_plan_id: product.plan_id, p_notes: notes,
    }, () => setComplaint(''))
  }

  function completeVisit(event) {
    event.preventDefault()
    if (!completion) return
    return save('complete_warranty_amc_visit', {
      p_visit_id: completion.id,
      p_service_date: completion.date,
      p_notes: completion.notes,
    }, () => setCompletion(null))
  }

  return (
    <Modal title={product.product_name} size="xl" onClose={() => { if (!saving) onClose() }}>
      <div className="space-y-5">
        <section className="rounded-lg border border-gray-100 bg-gray-50 p-3 text-sm">
          <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
            <div>
              <div className="font-semibold">{product.customer_name}</div>
              <div className="text-xs text-gray-600">
                {[product.customer_number, product.customer_mobile, product.area].filter(Boolean).join(' · ')}
              </div>
            </div>
            <StatusBadge product={product} />
          </div>
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div><dt className="text-xs text-gray-500">{product.source === 'sale' ? 'Purchased' : 'Installed'}</dt><dd>{fmtD(product.start_date)}</dd></div>
            <div><dt className="text-xs text-gray-500">{product.source === 'sale' ? 'Unit / Sale' : 'Serial number'}</dt>
              <dd>{[product.serial_number, product.sale_id?.slice(0, 8).toUpperCase()].filter(Boolean).join(' · ') || '—'}</dd>
            </div>
            <div><dt className="text-xs text-gray-500">Category</dt><dd>{product.category || '—'}</dd></div>
            <div><dt className="text-xs text-gray-500">Brand</dt><dd>{product.brand || '—'}</dd></div>
          </dl>
        </section>

        {loadError && <p role="alert" className="text-sm text-red-700">Could not load service history: {loadError}</p>}
        {actionError && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{actionError}</p>}
        {!history && !loadError && <p className="text-sm text-gray-500">Loading service history…</p>}
        {history && (
          <section>
            <div className="mb-2 flex items-center justify-between gap-2">
              <h3 className="font-semibold">Warranty services</h3>
              <span className="text-xs text-gray-600">{completedWarranty} of {WARRANTY_VISIT_COUNT} complete</span>
            </div>
            <ol className="divide-y divide-gray-100 rounded-lg border border-gray-100">
              {Array.from({ length: WARRANTY_VISIT_COUNT }, (_, index) => {
                const number = index + 1
                const visit = history.warranty.find(row => row.visit_number === number)
                const completed = number <= completedWarranty
                const date = visit?.service_date || (number === product.service_count ? product.last_service_date : null)
                const nextDue = number === completedWarranty + 1 ? product.next_due_date : null
                return (
                  <li key={number} className="flex items-start justify-between gap-2 p-3 text-sm">
                    <div>
                      <div>Service {number}</div>
                      {visit?.notes && <p className="mt-1 whitespace-pre-wrap break-words text-xs text-gray-600">{visit.notes}</p>}
                    </div>
                    <span className={`shrink-0 ${completed ? 'text-green-700' : 'text-gray-500'}`}>
                      {completed ? (date ? `Completed ${fmtD(date)}` : 'Completed · date unavailable')
                        : nextDue ? `Due ${fmtD(nextDue)}` : 'Pending'}
                    </span>
                  </li>
                )
              })}
            </ol>
          </section>
        )}

        {canChoosePlan && (
          <section className="space-y-3 rounded-lg border border-teal-100 bg-teal-50 p-3">
            <h3 className="font-semibold">{product.plan_type === 'normal' ? 'Switch to AMC' : 'Choose a service plan'}</h3>
            <p className="text-xs text-gray-600">
              AMC schedules four visits, one every three months from acceptance.
              {!product.plan_type && ' Normal service lets you log complaints and issues as they arise.'}
            </p>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn-primary disabled:opacity-50" disabled={saving} onClick={() => void savePlan('amc')}>
                Accept AMC
              </button>
              {!product.plan_type && (
                <button type="button" className="btn disabled:opacity-50" disabled={saving} onClick={() => void savePlan('normal')}>
                  No AMC · Normal service
                </button>
              )}
            </div>
          </section>
        )}
        {!canManage && getWarrantyStatus(product) === 'Choose service plan' && (
          <p className="text-sm text-gray-600">A manager or admin can record the customer’s plan choice.</p>
        )}

        {product.plan_type === 'amc' && history && (
          <section>
            <h3 className="mb-1 font-semibold">AMC visits</h3>
            <p className="mb-2 text-xs text-gray-600">Accepted {fmtD(product.decided_on)} · {product.amc_completed} of {AMC_VISIT_COUNT} complete</p>
            <ol className="divide-y divide-gray-100 rounded-lg border border-gray-100">
              {history.visits.map(visit => (
                <li key={visit.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
                  <div>
                    <div>Service {visit.visit_number} · Due {fmtD(visit.due_date)}</div>
                    {visit.notes && <p className="mt-1 whitespace-pre-wrap break-words text-xs text-gray-600">{visit.notes}</p>}
                  </div>
                  {visit.completed_on ? <span className="text-xs text-green-700">Completed {fmtD(visit.completed_on)}</span>
                    : nextAmcVisit?.id === visit.id && visit.due_date <= today ? (
                      <button type="button" className="btn btn-sm" disabled={saving} onClick={() => setCompletion({ id: visit.id, date: today, minDate: [visit.due_date, lastAmcDate].sort().at(-1), notes: '' })}>
                        Mark complete
                      </button>
                    ) : <span className="text-xs text-gray-500">Scheduled</span>}
                </li>
              ))}
            </ol>
            {completion && (
              <form onSubmit={completeVisit} className="mt-3 space-y-3 rounded-lg bg-gray-50 p-3">
                <label className="block">
                  <span className="label">AMC service date</span>
                  <input required type="date" className="input" min={completion.minDate} max={today} value={completion.date}
                    onChange={event => setCompletion(form => ({ ...form, date: event.target.value }))} />
                </label>
                <label className="block">
                  <span className="label">Service notes</span>
                  <textarea className="input" value={completion.notes} onChange={event => setCompletion(form => ({ ...form, notes: event.target.value }))} />
                </label>
                <div className="flex gap-2">
                  <button type="submit" className="btn-primary" disabled={saving}>Save completion</button>
                  <button type="button" className="btn" disabled={saving} onClick={() => setCompletion(null)}>Cancel</button>
                </div>
              </form>
            )}
          </section>
        )}

        {(product.plan_type === 'normal' || history?.complaints.length > 0) && (
          <section>
            <h3 className="mb-2 font-semibold">Complaints and issues</h3>
            {product.plan_type === 'normal' && <form onSubmit={saveComplaint} className="mb-3 space-y-2">
              <label className="block">
                <span className="label">Describe the complaint or issue</span>
                <textarea required maxLength={2000} rows={3} className="input" value={complaint} onChange={event => setComplaint(event.target.value)} />
              </label>
              <button type="submit" className="btn-primary disabled:opacity-50" disabled={saving || !complaint.trim()}>Add complaint</button>
            </form>}
            {history?.complaints.length ? (
              <ul className="divide-y divide-gray-100 rounded-lg border border-gray-100">
                {history.complaints.map(item => (
                  <li key={item.id} className="p-3 text-sm">
                    <p className="mb-1 text-xs text-gray-500">{fmtD(item.created_at)}</p>
                    <p className="whitespace-pre-wrap break-words">{item.notes}</p>
                  </li>
                ))}
              </ul>
            ) : history && <p className="text-sm text-gray-500">No complaints recorded.</p>}
          </section>
        )}

        <ModalFooter>
          <button type="button" className="btn" disabled={saving} onClick={onClose}>Close</button>
        </ModalFooter>
      </div>
    </Modal>
  )
}

export default function Warranty() {
  const { business } = useBusiness()
  const { user } = useAuth()
  const [products, setProducts] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [params, setParams] = useSearchParams()
  const selected = products.find(product => product.source === params.get('source') && product.unit_id === params.get('unit'))
  const canManage = ['admin', 'manager'].includes(user.role)

  useEffect(() => {
    let active = true
    setLoading(true)
    setProducts([])
    setError('')
    fetchWarrantyProducts(business).then(rows => {
      if (active) setProducts(rows)
    }).catch(loadError => {
      if (active) setError(loadError.message)
    }).finally(() => {
      if (active) setLoading(false)
    })
    return () => { active = false }
  }, [business, user.tenant_id])

  const refreshProducts = useCallback(async () => {
    const rows = await fetchWarrantyProducts(business)
    setProducts(rows)
  }, [business])

  const searchTerm = search.trim().toLowerCase()
  const visible = products.filter(product => (
    product.service_count >= WARRANTY_VISIT_COUNT
    && (!statusFilter || getWarrantyStatus(product) === statusFilter)
    && [product.customer_name, product.customer_number, product.customer_mobile, product.product_name,
      product.brand, product.serial_number, product.sale_id].filter(Boolean).join(' ').toLowerCase().includes(searchTerm)
  )).sort((a, b) => Number(Boolean(a.plan_type)) - Number(Boolean(b.plan_type))
    || (a.next_due_date || '9999-12-31').localeCompare(b.next_due_date || '9999-12-31')
    || a.customer_name.localeCompare(b.customer_name))

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="page-title mb-1">Warranty</h1>
          <p className="text-sm text-gray-600">Products appear here after three completed warranty services.</p>
        </div>
        <Link className="btn btn-sm" to="/next-service">Next Service</Link>
      </div>
      <div className="flex flex-col gap-2 sm:flex-row">
        <input type="search" aria-label="Search warranty products" className="input sm:max-w-md" placeholder="Search customer, mobile, product, or serial…" value={search} onChange={event => setSearch(event.target.value)} />
        <select aria-label="Service plan status" className="input sm:w-52" value={statusFilter} onChange={event => setStatusFilter(event.target.value)}>
          <option value="">All service plans</option>
          {Object.keys(statusClass).map(status => <option value={status} key={status}>{status}</option>)}
        </select>
      </div>
      {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {loading ? <p className="p-4 text-sm text-gray-500">Loading warranty products…</p>
        : !error && (visible.length ? (
          <div className="overflow-x-auto rounded-xl border border-gray-100 bg-white">
            <table className="w-full min-w-[700px] text-sm">
              <thead><tr className="bg-gray-50 text-left">
                <th scope="col" className="th">Customer</th><th scope="col" className="th">Product</th>
                <th scope="col" className="th">Warranty services</th><th scope="col" className="th">Plan</th>
                <th scope="col" className="th">Next service</th><th scope="col" className="th">Actions</th>
              </tr></thead>
              <tbody>{visible.map(product => (
                <tr key={`${product.source}-${product.unit_id}`} className="border-t border-gray-100">
                  <td className="td"><div className="font-medium">{product.customer_name}</div><div className="text-xs text-gray-500">{product.customer_mobile}</div></td>
                  <td className="td"><div>{product.product_name}</div><div className="text-xs text-gray-500">{[product.brand, product.serial_number].filter(Boolean).join(' · ')}</div></td>
                  <td className="td">{Math.min(product.service_count, WARRANTY_VISIT_COUNT)} of {WARRANTY_VISIT_COUNT}</td>
                  <td className="td"><StatusBadge product={product} /></td>
                  <td className="td">{fmtD(product.next_due_date)}</td>
                  <td className="td">
                    <button type="button" className="btn btn-sm" onClick={() => setParams({ source: product.source, unit: product.unit_id }, { replace: true })}>
                      {planActionLabel(product, canManage)}
                    </button>
                  </td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        ) : <p className="rounded-lg bg-white p-5 text-center text-sm text-gray-500">No products with three completed services match this view.</p>)}

      {selected && <ProductDetails key={`${selected.source}-${selected.unit_id}`} product={selected} canManage={canManage}
        onClose={() => setParams({}, { replace: true })} onChange={refreshProducts} />}
    </div>
  )
}
