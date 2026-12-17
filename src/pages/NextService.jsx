import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useBusiness } from '../context/BusinessContext'
import { useAuth } from '../context/AuthContext'
import { fmtD } from '../lib/utils'

const addDaysToDate = (value, days) => {
  if (!value) return null
  const date = String(value).slice(0, 10)
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date)
  if (!match) return null

  const due = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + days))
  return due.toISOString().slice(0, 10)
}

const getToday = () => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date())
  const year = parts.find(part => part.type === 'year')?.value
  const month = parts.find(part => part.type === 'month')?.value
  const day = parts.find(part => part.type === 'day')?.value
  return `${year}-${month}-${day}`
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
      const allCustomers = []
      const pageSize = 1000

      for (let from = 0; ; from += pageSize) {
        const { data, error: queryError } = await supabase
          .from('customers')
          .select('id,customer_id,name,mobile,area,business_type,status,source,type,since,last_service_date')
          .eq('business_type', business)
          .eq('status', 'completed')
          .order('name')
          .range(from, from + pageSize - 1)

        if (queryError) {
          if (active) {
            setError(queryError.message)
            setLoading(false)
          }
          return
        }

        allCustomers.push(...(data || []))
        if (!data || data.length < pageSize) break
      }

      const purifiers = []
      for (let customerIndex = 0; customerIndex < allCustomers.length; customerIndex += 200) {
        const customerIds = allCustomers.slice(customerIndex, customerIndex + 200).map(customer => customer.id)
        for (let from = 0; ; from += pageSize) {
          const { data, error: purifierError } = await supabase
            .from('purifiers')
            .select('id,customer_id,model,serial_no,installed_date,last_service_date,interval_days,total_services,done_count,status')
            .in('customer_id', customerIds)
            .eq('status', 'active')
            .range(from, from + pageSize - 1)

          if (purifierError) {
            if (active) {
              setError(purifierError.message)
              setLoading(false)
            }
            return
          }

          purifiers.push(...(data || []))
          if (!data || data.length < pageSize) break
        }
      }

      const saleServiceSchedules = []
      for (let from = 0; ; from += pageSize) {
        const { data, error: schedulesError } = await supabase
          .from('sale_purifier_service_schedules')
          .select('id,sale_id,customer_id,customer_name,customer_mobile,business_type,unit_number,product_name,purchase_date,interval_days,last_service_date,service_count')
          .eq('business_type', business)
          .eq('status', 'active')
          .order('purchase_date')
          .range(from, from + pageSize - 1)

        if (schedulesError) {
          if (active) {
            setError(schedulesError.message)
            setLoading(false)
          }
          return
        }

        saleServiceSchedules.push(...(data || []))
        if (!data || data.length < pageSize) break
      }

      if (active) {
        const customerById = new Map(allCustomers.map(customer => [customer.id, customer]))
        const purifiersByCustomer = new Map()
        purifiers.forEach(purifier => {
          const customerPurifiers = purifiersByCustomer.get(purifier.customer_id) || []
          customerPurifiers.push(purifier)
          purifiersByCustomer.set(purifier.customer_id, customerPurifiers)
        })
        const saleServiceCustomerIds = new Set(saleServiceSchedules.map(schedule => schedule.customer_id))

        const serviceRows = allCustomers.flatMap(customer => {
          const hasSaleService = saleServiceCustomerIds.has(customer.id)
          const isVendorSaleCustomer = customer.type === 'sale'
          const customerPurifiers = purifiersByCustomer.get(customer.id) || (hasSaleService || isVendorSaleCustomer ? [] : [null])

          return customerPurifiers.map(purifier => {
            const intervalDays = Number(purifier?.interval_days) || 90
            const lastServiceDate = purifier?.last_service_date
              ? String(purifier.last_service_date).slice(0, 10)
              : customer.last_service_date
                ? String(customer.last_service_date).slice(0, 10)
                : null
            const baseDate = lastServiceDate || purifier?.installed_date || customer.since
            return {
              ...customer,
              serviceSource: 'customer',
              purifier,
              lastServiceDate,
              baseDate,
              intervalDays,
              dueDate: addDaysToDate(baseDate, intervalDays),
              dueDateSource: lastServiceDate ? 'Last service' : purifier?.installed_date ? 'Installed' : 'Since',
            }
          })
        })
        const saleServiceRows = saleServiceSchedules.map(schedule => {
          const matchingCustomer = customerById.get(schedule.customer_id)
          const lastServiceDate = schedule.last_service_date
            ? String(schedule.last_service_date).slice(0, 10)
            : null
          const baseDate = lastServiceDate || schedule.purchase_date
          return {
            id: `sale-service-${schedule.id}`,
            customer_id: matchingCustomer?.customer_id || '',
            name: schedule.customer_name,
            mobile: schedule.customer_mobile,
            area: matchingCustomer?.area || '',
            business_type: schedule.business_type,
            serviceSource: 'sale',
            serviceSchedule: schedule,
            purifier: {
              model: schedule.product_name,
              serial_no: `Unit ${schedule.unit_number}`,
            },
            lastServiceDate,
            baseDate,
            intervalDays: Number(schedule.interval_days) || 60,
            serviceCount: Number(schedule.service_count) || 0,
            dueDate: addDaysToDate(baseDate, Number(schedule.interval_days) || 60),
            dueDateSource: lastServiceDate ? 'Last service' : 'Purchase',
            since: schedule.purchase_date,
          }
        })

        setCustomers([...serviceRows, ...saleServiceRows])
        setIntervalInputs(Object.fromEntries(
          purifiers.map(purifier => [purifier.id, String(Number(purifier.interval_days) || 90)])
        ))
        setLoading(false)
      }
    }

    loadCustomers()
    return () => { active = false }
  }, [business, refreshKey])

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

    setCustomers(rows => rows.map(row => row.purifier?.id === purifierId
      ? {
          ...row,
          intervalDays,
          dueDate: addDaysToDate(row.baseDate || row.lastServiceDate || row.since, intervalDays),
        }
      : row))
    setSavingPurifierId(null)
  }

  async function markServiceComplete() {
    if (!completionModal || savingService) return
    const { row, serviceDate, notes } = completionModal
    if (!serviceDate || serviceDate > getToday()) {
      setError('Service date must be today or earlier.')
      return
    }

    setError('')
    setSavingService(true)
    try {
      if (row.serviceSchedule) {
        const { error: completionError } = await supabase.rpc('complete_sale_purifier_service', {
          p_schedule_id: row.serviceSchedule.id,
          p_service_date: serviceDate,
          p_notes: notes.trim(),
        })
        if (completionError) {
          setError(`Could not complete purifier service: ${completionError.message}`)
          return
        }
      } else {
        const purifier = row.purifier
        const nextDoneCount = Math.min(
          Number(purifier.total_services) || Number(purifier.done_count) + 1,
          (Number(purifier.done_count) || 0) + 1
        )
        const { error: updateError } = await supabase
          .from('purifiers')
          .update({ done_count: nextDoneCount, last_service_date: serviceDate })
          .eq('id', purifier.id)

        if (updateError) {
          setError(`Could not update purifier service date: ${updateError.message}`)
          return
        }

        const { error: logError } = await supabase.from('update_log').insert({
          by_user_id: user.id,
          by_name: user.name,
          by_role: user.role,
          category: 'customer',
          description: `Marked service complete for ${purifier.model} (${purifier.serial_no}) for ${row.name}`,
          logged_at: new Date(`${serviceDate}T12:00:00`).toISOString(),
        })
        if (logError) window.alert(`Service was marked complete, but the activity log could not be saved: ${logError.message}`)
      }

      setCompletionModal(null)
      setRefreshKey(key => key + 1)
    } catch (completionError) {
      setError(`Could not complete purifier service: ${completionError.message}`)
    } finally {
      setSavingService(false)
    }
  }

  const today = getToday()
  const visibleCustomers = useMemo(() => {
    const term = search.trim().toLowerCase()
    return customers
      .filter(customer => customer.dueDate)
      .filter(customer => !term || [
        customer.name,
        customer.customer_id,
        customer.mobile,
        customer.area,
        customer.purifier?.model,
        customer.purifier?.serial_no,
      ].some(value => String(value || '').toLowerCase().includes(term)))
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate)
        || a.name.localeCompare(b.name)
        || String(a.purifier?.serial_no || '').localeCompare(String(b.purifier?.serial_no || '')))
  }, [customers, search])

  const dueCount = customers.filter(customer => customer.dueDate && customer.dueDate <= today).length

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-gray-800">Next Service</h1>
          <p className="mt-1 text-sm text-gray-500">Purifiers sold from Sales are due 60 days after purchase. Completing a service automatically schedules the next one 60 days later.</p>
        </div>
        <div className="text-sm text-gray-600">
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
                const status = getDueStatus(customer.dueDate, today)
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
                      {customer.lastServiceDate ? fmtD(customer.lastServiceDate) : 'No service recorded'}
                      {customer.serviceSource === 'sale' && <div className="text-xs text-gray-500">{customer.serviceCount ? `Completed ${customer.serviceCount}` : 'No service completed yet'}</div>}
                    </td>
                    <td className="px-4 py-3 text-gray-600">
                      {customer.dueDateSource}: {fmtD(customer.baseDate || customer.lastServiceDate || customer.since)}
                    </td>
                    <td className="px-4 py-3">
                      {customer.serviceSchedule ? (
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
                      <span className={`badge ${status === 'overdue' ? 'badge-danger' : status === 'due' ? 'badge-warn' : 'badge-ok'}`}>
                        {status === 'overdue' ? 'Overdue' : status === 'due' ? 'Due today' : 'Upcoming'}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      {customer.serviceSchedule || customer.purifier?.id ? (
                        <button
                          type="button"
                          className="btn btn-sm"
                          disabled={savingService || status === 'upcoming'}
                          onClick={() => setCompletionModal({
                            row: customer,
                            serviceDate: getToday(),
                            notes: '',
                          })}
                        >
                          Mark complete
                        </button>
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
            <h2 className="text-lg font-semibold text-gray-800">Complete purifier service</h2>
            <p className="mt-1 text-sm text-gray-600">
              {completionModal.row.name} · {completionModal.row.purifier?.model || 'Purifier'}
            </p>
            <div className="mt-4 space-y-3">
              <div>
                <label className="label">Service date</label>
                <input
                  type="date"
                  max={getToday()}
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
              {completionModal.row.serviceSchedule && (
                <p className="rounded-lg bg-blue-50 p-3 text-xs text-blue-800">
                  The next service will be scheduled 60 days after this service date.
                </p>
              )}
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" className="btn" disabled={savingService} onClick={() => setCompletionModal(null)}>Cancel</button>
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
