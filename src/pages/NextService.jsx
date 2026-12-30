import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useBusiness } from '../context/BusinessContext'
import { useAuth } from '../context/AuthContext'
import { fmtD, logAction } from '../lib/utils'
import {
  AMC_VISIT_COUNT, fetchServiceRows, fetchWarrantyProducts, getServiceToday, WARRANTY_VISIT_COUNT, warrantyProductPath,
} from '../lib/warranty'

const addDaysToDate = (value, days) => {
  if (!value) return null
  const date = String(value).slice(0, 10)
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date)
  if (!match) return null

  const due = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + days))
  return due.toISOString().slice(0, 10)
}

const getDueStatus = (dueDate, today) => {
  if (dueDate < today) return 'overdue'
  if (dueDate === today) return 'due'
  return 'upcoming'
}

export default function NextService() {
  const { business } = useBusiness()
  const { user } = useAuth()
  const [customers, setCustomers] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [intervalInputs, setIntervalInputs] = useState({})
  const [savingPurifierId, setSavingPurifierId] = useState(null)
  const [completionModal, setCompletionModal] = useState(null)
  const [savingService, setSavingService] = useState(false)
  const [refreshKey, setRefreshKey] = useState(0)

  useEffect(() => {
    let active = true

    async function loadCustomers() {
      setLoading(true)
      setError('')
      try {
        const [allCustomers, products] = await Promise.all([
          fetchServiceRows(supabase.from('customers')
            .select('id,customer_id,name,mobile,area,business_type,type,since,last_service_date')
            .eq('business_type', business).eq('status', 'completed').order('id')),
          fetchWarrantyProducts(business),
        ])
        if (!active) return

        const productCustomerIds = new Set(products.map(product => product.customer_id))
        const fallbackRows = allCustomers
          .filter(customer => customer.type !== 'sale' && !productCustomerIds.has(customer.id))
          .map(customer => {
            const lastServiceDate = customer.last_service_date?.slice(0, 10)
            const baseDate = lastServiceDate || customer.since
            return {
              ...customer,
              lastServiceDate,
              baseDate,
              intervalDays: 90,
              dueDate: addDaysToDate(baseDate, 90),
              dueDateSource: lastServiceDate ? 'Last service' : 'Since',
            }
          })

        const productRows = products
          .filter(product => product.plan_type !== 'normal' && (product.plan_type !== 'amc' || product.next_amc_visit_id))
          .map(product => ({
            id: `${product.source}-${product.unit_id}`,
            customer_id: product.customer_number,
            name: product.customer_name,
            mobile: product.customer_mobile,
            area: product.area,
            warrantyProduct: product,
            purifier: {
              id: product.source === 'installed' ? product.unit_id : null,
              model: product.product_name,
              serial_no: product.serial_number,
            },
            lastServiceDate: product.last_service_date,
            baseDate: product.base_date,
            intervalDays: product.interval_days,
            dueDate: product.next_due_date,
            dueDateSource: product.last_service_date ? 'Last service' : product.source === 'sale' ? 'Purchase' : 'Installed',
          }))

        setCustomers([...fallbackRows, ...productRows])
        setIntervalInputs(Object.fromEntries(products.filter(product => product.source === 'installed')
          .map(product => [product.unit_id, String(product.interval_days)])))
      } catch (loadError) {
        if (active) setError(loadError.message)
      } finally {
        if (active) setLoading(false)
      }
    }

    void loadCustomers()
    return () => { active = false }
  }, [business, user.tenant_id, refreshKey])

  async function saveInterval(purifierId) {
    const intervalDays = Number(intervalInputs[purifierId])
    if (!Number.isInteger(intervalDays) || intervalDays < 1) {
      setError('Service interval must be a whole number greater than zero.')
      return
    }

    setError('')
    setSavingPurifierId(purifierId)
    const { error: updateError } = await supabase
      .from('purifiers')
      .update({ interval_days: intervalDays })
      .eq('id', purifierId)

    if (updateError) {
      setError(`Could not save service interval: ${updateError.message}`)
      setSavingPurifierId(null)
      return
    }

    setRefreshKey(key => key + 1)
    setSavingPurifierId(null)
  }

  async function markServiceComplete() {
    if (!completionModal || savingService) return
    const { row, serviceDate, notes } = completionModal
    const product = row.warrantyProduct
    if (!serviceDate || serviceDate < row.dueDate || serviceDate > getServiceToday()) {
      setError('Choose a service date from the due date through today.')
      return
    }

    setError('')
    setSavingService(true)
    try {
      const service = { p_service_date: serviceDate, p_notes: notes.trim() }
      let response
      if (product.plan_type === 'amc') {
        response = await supabase.rpc('complete_warranty_amc_visit', {
          ...service, p_visit_id: product.next_amc_visit_id,
        })
      } else if (product.source === 'sale') {
        response = await supabase.rpc('complete_sale_purifier_service', {
          ...service, p_schedule_id: product.unit_id,
        })
      } else {
        response = await supabase.rpc('complete_installed_warranty_service', {
          ...service, p_unit_id: product.unit_id, p_visit_number: product.service_count + 1,
        })
      }
      if (response.error) throw response.error

      if (product.source === 'installed' && product.plan_type !== 'amc') {
        await logAction(user, 'customer', `Marked service complete for ${product.product_name} (${product.serial_number}) for ${row.name}`)
      }
      setCompletionModal(null)
      setRefreshKey(key => key + 1)
    } catch (completionError) {
      setError(`Could not complete service: ${completionError.message}`)
    } finally {
      setSavingService(false)
    }
  }

  const today = getServiceToday()
  const visibleCustomers = useMemo(() => {
    const term = search.trim().toLowerCase()
    return customers
      .filter(customer => customer.dueDate || customer.warrantyProduct?.service_count >= WARRANTY_VISIT_COUNT)
      .filter(customer => !term || [
        customer.name,
        customer.customer_id,
        customer.mobile,
        customer.area,
        customer.purifier?.model,
        customer.purifier?.serial_no,
      ].some(value => String(value || '').toLowerCase().includes(term)))
      .sort((a, b) => (a.dueDate || '9999-12-31').localeCompare(b.dueDate || '9999-12-31')
        || a.name.localeCompare(b.name)
        || String(a.purifier?.serial_no || '').localeCompare(String(b.purifier?.serial_no || '')))
  }, [customers, search])

  const dueCount = customers.filter(customer => customer.dueDate && customer.dueDate <= today).length

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-gray-800">Next Service</h1>
          <p className="mt-1 text-sm text-gray-500">Track the first three warranty services and upcoming AMC visits.</p>
        </div>
        <div className="flex items-center gap-3 text-sm text-gray-600">
          <Link to="/warranty" className="btn btn-sm">Warranty &amp; AMC</Link>
          <span className="font-semibold text-amber-700">{dueCount}</span> due or overdue
        </div>
      </div>

      <input
        className="input w-full sm:max-w-sm"
        type="search"
        placeholder="Search name, customer ID, mobile, or area"
        value={search}
        onChange={event => setSearch(event.target.value)}
      />

      {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {loading ? (
        <p className="py-8 text-center text-sm text-gray-500">Loading service dates…</p>
      ) : !error && visibleCustomers.length === 0 ? (
        <p className="rounded-lg bg-white py-8 text-center text-sm text-gray-500">No customers with a valid Since or last service date were found.</p>
      ) : !error ? (
        <div className="overflow-auto rounded-xl border border-gray-100 bg-white">
          <table className="w-full min-w-[980px] text-left text-sm">
            <thead className="bg-gray-50 text-xs uppercase text-gray-500">
              <tr>
                <th className="px-4 py-3">Customer</th>
                <th className="px-4 py-3">Purifier</th>
                <th className="px-4 py-3">Mobile</th>
                <th className="px-4 py-3">Last service</th>
                <th className="px-4 py-3">Due date calculated from</th>
                <th className="px-4 py-3">Interval</th>
                <th className="px-4 py-3">Next service due</th>
                <th className="px-4 py-3">Reminder</th>
                <th className="px-4 py-3">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {visibleCustomers.map(customer => {
                const product = customer.warrantyProduct
                const isAmc = product?.plan_type === 'amc'
                const waitingForPlan = product && !product.plan_type && product.service_count >= WARRANTY_VISIT_COUNT
                const status = customer.dueDate ? getDueStatus(customer.dueDate, today) : null
                return (
                  <tr key={`${customer.id}-${customer.purifier?.id || 'default'}`} className="hover:bg-gray-50">
                    <td className="px-4 py-3">
                      <div className="font-medium text-gray-800">{customer.name}</div>
                      <div className="text-xs text-gray-500">{customer.customer_id || customer.area || '—'}</div>
                    </td>
                    <td className="px-4 py-3 text-gray-600">
                      {customer.purifier
                        ? <>{customer.purifier.model || 'Purifier'}<div className="text-xs text-gray-500">{customer.purifier.serial_no || ''}</div></>
                        : 'No active purifier (90-day default)'}
                    </td>
                    <td className="px-4 py-3 text-gray-600">{customer.mobile || '—'}</td>
                    <td className="px-4 py-3 text-gray-600">
                      {isAmc ? `${product.amc_completed} of ${AMC_VISIT_COUNT} AMC visits complete` : (
                        <>
                          {customer.lastServiceDate ? fmtD(customer.lastServiceDate) : 'No service recorded'}
                          {product && <div className="text-xs text-gray-500">{Math.min(product.service_count, WARRANTY_VISIT_COUNT)} of {WARRANTY_VISIT_COUNT} warranty visits complete</div>}
                        </>
                      )}
                    </td>
                    <td className="px-4 py-3 text-gray-600">
                      {isAmc ? <>AMC accepted: {fmtD(product.decided_on)}</>
                        : <>{customer.dueDateSource}: {fmtD(customer.baseDate)}</>}
                    </td>
                    <td className="px-4 py-3">
                      {waitingForPlan ? <span className="text-gray-500">—</span> : isAmc ? (
                        <span className="text-gray-500">3 months (AMC)</span>
                      ) : product?.source === 'sale' ? (
                        <span className="text-gray-500">60 days (fixed)</span>
                      ) : customer.purifier?.id ? (
                        <div className="flex items-center gap-2">
                          <input
                            className="input w-20"
                            type="number"
                            min="1"
                            step="1"
                            aria-label={`Service interval for ${customer.name}`}
                            value={intervalInputs[customer.purifier.id] ?? customer.intervalDays}
                            onChange={event => setIntervalInputs(inputs => ({
                              ...inputs,
                              [customer.purifier.id]: event.target.value,
                            }))}
                          />
                          <button
                            className="btn btn-sm"
                            disabled={savingPurifierId === customer.purifier.id}
                            onClick={() => saveInterval(customer.purifier.id)}
                          >
                            {savingPurifierId === customer.purifier.id ? 'Saving…' : 'Save'}
                          </button>
                        </div>
                      ) : (
                        <span className="text-gray-500">{customer.intervalDays} days</span>
                      )}
                    </td>
                    <td className="px-4 py-3 font-semibold text-gray-800">{fmtD(customer.dueDate)}</td>
                    <td className="px-4 py-3">
                      {waitingForPlan ? <span className="badge badge-warn">Warranty complete</span> : (
                        <span className={`badge ${status === 'overdue' ? 'badge-danger' : status === 'due' ? 'badge-warn' : 'badge-ok'}`}>
                          {status === 'overdue' ? 'Overdue' : status === 'due' ? 'Due today' : 'Upcoming'}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {waitingForPlan ? (
                        <Link to={warrantyProductPath(product)} className="btn btn-sm">View warranty</Link>
                      ) : product ? (
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            className="btn btn-sm"
                            disabled={savingService || !status || status === 'upcoming'}
                            onClick={() => setCompletionModal({
                              row: customer,
                              serviceDate: getServiceToday(),
                              notes: '',
                            })}
                          >
                            Mark complete
                          </button>
                          <Link to={warrantyProductPath(product)} className="text-xs text-brand hover:underline">Warranty details</Link>
                        </div>
                      ) : <span className="text-gray-400">—</span>}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      ) : null}

      {completionModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-md rounded-xl bg-white p-5 shadow-xl">
            <h2 className="text-lg font-semibold text-gray-800">
              Complete {completionModal.row.warrantyProduct.plan_type === 'amc' ? 'AMC' : 'warranty'} service
            </h2>
            <p className="mt-1 text-sm text-gray-600">
              {completionModal.row.name} · {completionModal.row.purifier?.model || 'Purifier'}
            </p>
            <div className="mt-4 space-y-3">
              <div>
                <label className="label">Service date</label>
                <input
                  type="date"
                  max={getServiceToday()}
                  min={completionModal.row.dueDate}
                  className="input"
                  value={completionModal.serviceDate}
                  onChange={event => setCompletionModal(modal => ({ ...modal, serviceDate: event.target.value }))}
                />
              </div>
              <div>
                <label className="label">Notes (optional)</label>
                <textarea
                  className="input min-h-20"
                  value={completionModal.notes}
                  onChange={event => setCompletionModal(modal => ({ ...modal, notes: event.target.value }))}
                />
              </div>
              {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" className="btn" disabled={savingService} onClick={() => { setCompletionModal(null); setError('') }}>Cancel</button>
              <button type="button" className="btn-primary rounded-lg px-4 py-2 text-sm" disabled={savingService} onClick={() => void markServiceComplete()}>
                {savingService ? 'Saving…' : 'Confirm service complete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
