import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useBusiness } from '../context/BusinessContext'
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
  const [customers, setCustomers] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [intervalInputs, setIntervalInputs] = useState({})
  const [savingPurifierId, setSavingPurifierId] = useState(null)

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
          .select('id,customer_id,name,mobile,area,business_type,status,since,last_service_date')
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
            .select('id,customer_id,model,serial_no,interval_days,status')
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

      if (active) {
        const purifiersByCustomer = new Map()
        purifiers.forEach(purifier => {
          const customerPurifiers = purifiersByCustomer.get(purifier.customer_id) || []
          customerPurifiers.push(purifier)
          purifiersByCustomer.set(purifier.customer_id, customerPurifiers)
        })

        const serviceRows = allCustomers.flatMap(customer => {
          const lastServiceDate = customer.last_service_date
            ? String(customer.last_service_date).slice(0, 10)
            : null
          const baseDate = lastServiceDate || customer.since
          const customerPurifiers = purifiersByCustomer.get(customer.id) || [null]

          return customerPurifiers.map(purifier => {
            const intervalDays = Number(purifier?.interval_days) || 90
            return {
              ...customer,
              purifier,
              lastServiceDate,
              intervalDays,
              dueDate: addDaysToDate(baseDate, intervalDays),
              dueDateSource: lastServiceDate ? 'Last service' : 'Since',
            }
          })
        })

        setCustomers(serviceRows)
        setIntervalInputs(Object.fromEntries(
          purifiers.map(purifier => [purifier.id, String(Number(purifier.interval_days) || 90)])
        ))
        setLoading(false)
      }
    }

    loadCustomers()
    return () => { active = false }
  }, [business])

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
          dueDate: addDaysToDate(row.lastServiceDate || row.since, intervalDays),
        }
      : row))
    setSavingPurifierId(null)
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
          <p className="mt-1 text-sm text-gray-500">Set the interval for each purifier. The due date is calculated from the last service, or the customer’s Since date when no service is recorded.</p>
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

      {error && <p className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">Could not load customers: {error}</p>}
      {loading ? (
        <p className="py-8 text-center text-sm text-gray-500">Loading service dates…</p>
      ) : !error && visibleCustomers.length === 0 ? (
        <p className="rounded-lg bg-white py-8 text-center text-sm text-gray-500">No customers with a valid Since or last service date were found.</p>
      ) : !error ? (
        <div className="overflow-auto rounded-xl border border-gray-100 bg-white">
          <table className="w-full min-w-[720px] text-left text-sm">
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
                    </td>
                    <td className="px-4 py-3 text-gray-600">
                      {customer.dueDateSource}: {fmtD(customer.lastServiceDate || customer.since)}
                    </td>
                    <td className="px-4 py-3">
                      {customer.purifier ? (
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
                        <span className="text-gray-500">90 days (default)</span>
                      )}
                    </td>
                    <td className="px-4 py-3 font-semibold text-gray-800">{fmtD(customer.dueDate)}</td>
                    <td className="px-4 py-3">
                      <span className={`badge ${status === 'overdue' ? 'badge-danger' : status === 'due' ? 'badge-warn' : 'badge-ok'}`}>
                        {status === 'overdue' ? 'Overdue' : status === 'due' ? 'Due today' : 'Upcoming'}
                      </span>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  )
}
