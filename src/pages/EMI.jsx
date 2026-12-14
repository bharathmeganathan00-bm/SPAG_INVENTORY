import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { fmtM, fmt12, fmtD } from '../lib/utils'
import Modal, { ModalFooter } from '../components/Modal'
import { format, startOfMonth, endOfMonth, getDaysInMonth, getDay, subMonths, addMonths } from 'date-fns'
import { buildInvoiceHTML, ensureInvoiceNo, inrMoney, computeEmiDues, fetchInvoicePayments, buildPaymentBreakdown, resolveCabinetName } from '../lib/invoice'

export default function EMI() {
  const { user } = useAuth()
  const [customers, setCustomers] = useState([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [sortBy, setSortBy] = useState('oldest')
  const [collectedModal, setCollectedModal] = useState(null)
  const [notesModal, setNotesModal] = useState(null)
  const [activeTab, setActiveTab] = useState('pending') // 'pending' or 'history'
  const [historyData, setHistoryData] = useState([])
  const [historySearch, setHistorySearch] = useState('')
  const [monthDate, setMonthDate] = useState(new Date())
  const [selectedDate, setSelectedDate] = useState(null)
  const [billBusy, setBillBusy] = useState(null)

  useEffect(() => {
    loadData()
  }, [])

  async function loadData() {
    setLoading(true)
    
    const [{ data: pendingServiceCalls, error: serviceCallsError }, { data: balanceCustomers, error: customersError }] = await Promise.all([
      supabase
        .from('service_calls')
        .select('id, customer_id, pending_amount, total_amount, received_amount, call_datetime, spares_replaced')
        .gt('pending_amount', 0)
        .order('call_datetime', { ascending: false }),
      supabase
        .from('customers')
        .select('*')
        .eq('business_type', 'b2c')
        .gt('total_amount', 0),
    ])

    if (serviceCallsError || customersError) {
      console.error('Unable to load EMI balances:', serviceCallsError?.message || customersError?.message)
      setCustomers([])
    } else {
      const serviceCalls = pendingServiceCalls || []
      const directBalanceCustomers = balanceCustomers || []
      const customerIds = [...new Set([
        ...serviceCalls.map(call => call.customer_id),
        ...directBalanceCustomers.map(customer => customer.id),
      ])]

      if (customerIds.length === 0) {
        setCustomers([])
      } else {
        const [{ data: customersData, error: customerDetailsError }, { data: allCustomerCalls, error: allCallsError }] = await Promise.all([
          supabase
            .from('customers')
            .select('*')
            .eq('business_type', 'b2c')
            .in('id', customerIds),
          supabase
            .from('service_calls')
            .select('id, customer_id, pending_amount, total_amount, received_amount, call_datetime, spares_replaced')
            .in('customer_id', customerIds)
            .order('call_datetime', { ascending: false }),
        ])

        if (customerDetailsError || allCallsError) {
          console.error('Unable to load EMI customer details:', customerDetailsError?.message || allCallsError?.message)
          setCustomers([])
        } else {
        // Fetch all payment logs for due dates
        const { data: paymentLogs } = await supabase
          .from('update_log')
          .select('*')
          .eq('category', 'payment')
          .order('logged_at', { ascending: true })
        
        // Map payment logs by customer name
        const paymentsByCustomer = {}
        paymentLogs?.forEach(log => {
          const match = log.description.match(/(?:Due (\d+)|Payment) collected \((₹[\d,]+(?:\.\d{1,2})?)\) from (.+?)(?: :: ([^\[]*))?(?: \[([^\]]+)\])?$/)
          if (match) {
            const customerName = match[3]
            if (!paymentsByCustomer[customerName]) {
              paymentsByCustomer[customerName] = []
            }
            paymentsByCustomer[customerName].push({
              due_number: match[1] ? parseInt(match[1]) : null,
              amount: match[2],
              date: log.logged_at
            })
          }
        })

        // Merge customer data with their latest service call amounts
        const customerServiceMap = {}
        serviceCalls.forEach(sc => {
          if (!customerServiceMap[sc.customer_id]) {
            customerServiceMap[sc.customer_id] = {
              totalAmount: 0,
              receivedAmount: 0,
              pendingAmount: 0,
              lastCallDate: sc.call_datetime
            }
          }
          // Use the latest/highest amounts
          customerServiceMap[sc.customer_id].totalAmount = Math.max(
            customerServiceMap[sc.customer_id].totalAmount,
            Number(sc.total_amount) || 0
          )
          customerServiceMap[sc.customer_id].receivedAmount = Math.max(
            customerServiceMap[sc.customer_id].receivedAmount,
            Number(sc.received_amount) || 0
          )
          customerServiceMap[sc.customer_id].pendingAmount = Math.max(
            customerServiceMap[sc.customer_id].pendingAmount,
            Number(sc.pending_amount) || 0
          )
        })

        const serviceCallsByCustomer = {}
        ;(allCustomerCalls || []).forEach(call => {
          if (!serviceCallsByCustomer[call.customer_id]) serviceCallsByCustomer[call.customer_id] = []
          serviceCallsByCustomer[call.customer_id].push(call)
        })

        // Older customer edits may have saved an amount without creating a service-call
        // receivable. Use the customer balance only when no service-call history exists.
        directBalanceCustomers.forEach(customer => {
          if (serviceCallsByCustomer[customer.id]?.length) return
          const totalAmount = Number(customer.total_amount) || 0
          const initialAmount = Number(customer.initial_amount) || 0
          if (totalAmount <= initialAmount) return
          customerServiceMap[customer.id] = {
            totalAmount,
            receivedAmount: initialAmount,
            pendingAmount: totalAmount - initialAmount,
          }
        })

        // Fetch notes for customers
        const { data: notesLogs } = await supabase
          .from('update_log')
          .select('*')
          .eq('category', 'notes')
          .order('logged_at', { ascending: false })
        
        const notesByCustomer = {}
        notesLogs?.forEach(log => {
          const match = log.description.match(/Notes for (.+?): (.*)$/)
          if (match) {
            const customerName = match[1]
            if (!notesByCustomer[customerName]) {
              notesByCustomer[customerName] = match[2] // Get the latest note
            }
          }
        })

        // Merge with customer info
        const enrichedCustomers = customersData
          .filter(c => customerServiceMap[c.id])
          .map(c => {
            const payments = paymentsByCustomer[c.name] || []
            // Find service calls for this customer
            const custServiceCalls = serviceCalls.filter(sc => sc.customer_id === c.id)
            return {
              ...c,
              total_amount: customerServiceMap[c.id].totalAmount,
              received_amount: customerServiceMap[c.id].receivedAmount,
              pending_amount: customerServiceMap[c.id].pendingAmount,
              initial_amount: c.initial_amount || 0, // Keep original initial amount from customer record
              payments: payments,
              service_calls: serviceCallsByCustomer[c.id] || custServiceCalls,
              notes: notesByCustomer[c.name] || ''
            }
          })

        setCustomers(enrichedCustomers)
      }
    }
    }

    // Load EMI history from update_log payment entries (name + mobile + mode embedded in the text)
    const { data: paymentLogs } = await supabase
      .from('update_log')
      .select('*')
      .eq('category', 'payment')
      .order('logged_at', { ascending: false })

    const re = /(?:Due (\d+)|Payment) collected \((₹[\d,]+(?:\.\d{1,2})?)\) from (.+?)(?: :: ([^\[]*))?(?: \[([^\]]+)\])?$/
    setHistoryData((paymentLogs || []).map(log => {
      const m = (log.description || '').match(re)
      return {
        id: log.id,
        logged_at: log.logged_at,
        due_number: m && m[1] ? parseInt(m[1]) : null,
        amount: m ? m[2] : '₹0',
        customer_name: m ? m[3].trim() : 'Unknown',
        customer_mobile: m && m[4] ? m[4].trim() : '',
        mode: m && m[5] ? m[5].trim() : '—',
        by_name: log.by_name || '—',
        by_role: log.by_role || '',
      }
    }).filter(x => x.customer_name && x.customer_name !== 'Unknown'))

    setLoading(false)
  }

  // Calculate due amounts from the ACTUAL received amount, so editing the amount/received
  // in a customer's History (which updates service_calls.received_amount) reflects here.
  // (Shared logic lives in lib/invoice so the bill breakdown matches exactly.)
  const getEMIDues = (customer) => computeEmiDues({
    totalAmount:   customer.total_amount,
    initialAmount: customer.initial_amount,
    received:      customer.received_amount,
  })

  // Calculate next due date and days since first payment
  const getPaymentStatus = (customer) => {
    const payments = customer.payments || []
    if (payments.length === 0) {
      return { 
        firstPaymentDate: null, 
        daysSinceFirstPayment: null, 
        nextDueDate: null,
        daysUntilDue: null
      }
    }

    const firstPayment = payments[0]
    const firstPaymentDate = new Date(firstPayment.date)
    const today = new Date()
    const daysSinceFirstPayment = Math.floor((today - firstPaymentDate) / (1000 * 60 * 60 * 24))
    
    // Assume 30 days between each due payment
    const daysBetweenDues = 30
    const nextDueNum = getEMIDues(customer).details.find(due => due.status !== 'paid')?.number

    if (nextDueNum) {
      const nextDueDate = new Date(firstPaymentDate)
      nextDueDate.setDate(nextDueDate.getDate() + (daysBetweenDues * (nextDueNum - 1)))
      const daysUntilDue = Math.ceil((nextDueDate - today) / (1000 * 60 * 60 * 24))
      
      return {
        firstPaymentDate: format(firstPaymentDate, 'dd MMM yy'),
        daysSinceFirstPayment,
        nextDueDate: format(nextDueDate, 'dd MMM yy'),
        daysUntilDue: daysUntilDue > 0 ? daysUntilDue : 0,
        nextDueNum
      }
    }

    return {
      firstPaymentDate: format(firstPaymentDate, 'dd MMM yy'),
      daysSinceFirstPayment,
      nextDueDate: 'All paid',
      daysUntilDue: 0,
      nextDueNum: null
    }
  }

  // Save notes
  async function saveNotes() {
    if (!notesModal) return
    
    const { customerId, customerName, noteText } = notesModal
    
    // Insert note to update_log
    await supabase.from('update_log').insert({
      by_user_id: user.id,
      by_name: user.name,
      by_role: user.role,
      category: 'notes',
      description: `Notes for ${customerName}: ${noteText}`
    })
    
    setNotesModal(null)
    loadData()
  }

  // Mark due as collected
  async function markDueCollected() {
    if (!collectedModal) return
    
    const { customerId, customerName, dueNumber, dueAmount, mode, date } = collectedModal
    
    // Get the service call for this customer
    const { data: customer, error: customerError } = await supabase
      .from('customers')
      .select('id, name, mobile, branch, total_amount, initial_amount')
      .eq('id', customerId)
      .maybeSingle()

    if (customerError || !customer) {
      alert(`Could not load this customer's balance: ${customerError?.message || 'Customer not found.'}`)
      return
    }

    let { data: serviceCall, error: serviceCallError } = await supabase
      .from('service_calls')
      .select('id, received_amount, total_amount')
      .eq('customer_id', customerId)
      .gt('pending_amount', 0)
      .order('call_datetime', { ascending: false })
      .limit(1)
      .maybeSingle()
    
    if (serviceCallError) {
      alert(`Could not load the service balance: ${serviceCallError.message}`)
      return
    }
    if (!serviceCall) {
      const { data: createdCall, error: createError } = await supabase
        .from('service_calls')
        .insert({
          customer_id: customerId,
          call_datetime: new Date().toISOString(),
          total_amount: Number(customer.total_amount) || 0,
          received_amount: Number(customer.initial_amount) || 0,
          pending_amount: Math.max(0, (Number(customer.total_amount) || 0) - (Number(customer.initial_amount) || 0)),
          status: 'pending',
          payment_mode: 'CASH',
          spares_replaced: 'Customer balance',
          branch: customer.branch || 'branch_1',
        })
        .select('id, received_amount, total_amount')
        .single()

      if (createError || !createdCall) {
        alert(`Could not create the service balance: ${createError?.message || 'No balance record was returned.'}`)
        return
      }
      serviceCall = createdCall
    }
    
    const amt = Number(collectedModal.amount) || Number(dueAmount) || 0
    const newReceivedAmount = Number(serviceCall.received_amount || 0) + amt
    const newPendingAmount = Number(serviceCall.total_amount) - newReceivedAmount
    
    const { error: paymentError } = await supabase.from('service_calls').update({
      received_amount: newReceivedAmount,
      pending_amount: Math.max(0, newPendingAmount),
      status: newPendingAmount <= 0 ? 'complete' : 'pending',
      completed_at: newPendingAmount <= 0 ? new Date().toISOString() : null,
      completed_by_name: newPendingAmount <= 0 ? user.name : null,
    }).eq('id', serviceCall.id)
    if (paymentError) {
      alert(`Could not update the service balance: ${paymentError.message}`)
      return
    }
    
    // Store the selected calendar date at midnight IST so it displays unchanged on the bill.
    const istToday = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
    const loggedAt = new Date(`${date || istToday}T00:00:00+05:30`).toISOString()

    const custMobile = customers.find(c => c.id === customerId)?.mobile || ''
    const { error: logError } = await supabase.from('update_log').insert({
      by_user_id: user.id, by_name: user.name, by_role: user.role,
      category: 'payment',
      description: `Due ${dueNumber} collected (${fmtM(amt)}) from ${customerName} :: ${custMobile} [${mode || 'CASH'}]`,
      logged_at: loggedAt
    })
    if (logError) {
      alert(`Payment was saved, but its history could not be recorded: ${logError.message}`)
    }

    setCollectedModal(null)
    loadData()
  }

  // Download an EMI bill using the shared SPAGGLOBAL INVENTORY template, with an
  // EMI breakdown showing Initial Paid, each Due (paid / remaining) and the
  // Balance still to pay. Custom partial payments are reflected automatically.
  async function downloadBill(customer) {
    if (billBusy) return
    setBillBusy(customer.id)
    try {
      const emi   = getEMIDues(customer)
      const total = Number(emi.totalAmount) || 0
      if (total <= 0) { alert('This customer has no amount to bill.'); return }
      const pending = Number(emi.pendingAmount) || 0

      // Bill shows ONLY the cabinet/model name + the full rate (no spares, no qty)
      const cabinetName = resolveCabinetName(customer)
      const items = [{ name: cabinetName, qty: 1, unit: total, amount: total }]

      // Dated payment breakdown: Initial Paid (purchase date), each Due paid with its
      // date, dues still to pay, and the balance remaining. Custom amounts included.
      const purchaseDate = (customer.service_calls || []).map(s => s.call_datetime).filter(Boolean).sort()[0] || null
      const payments  = await fetchInvoicePayments(supabase, customer)
      const breakdown = buildPaymentBreakdown({ initialAmount: emi.initialAmount, purchaseDate, payments, pending, dueSchedule: emi.details })

      // Same permanent invoice number as the customer bill
      const { invNo, invDate, saved } = await ensureInvoiceNo(supabase, customer)
      if (!customer.invoice_no) {
        if (saved) {
          customer.invoice_no = invNo; customer.invoice_date = invDate
          setCustomers(prev => prev.map(x => x.id === customer.id ? { ...x, invoice_no: invNo, invoice_date: invDate } : x))
        } else {
          alert('⚠ The invoice number could not be saved — run the "customers invoice columns" SQL once so each bill keeps a permanent number.\n\nShowing a preview bill for now.')
        }
      }

      const dateStr = new Date((invDate || new Date().toISOString().split('T')[0]) + 'T00:00:00')
        .toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })
      const html = buildInvoiceHTML({
        invNo, dateStr,
        isPaid:     pending <= 0,
        custName:   customer.name || '',
        custAddr:   [customer.address, customer.area].filter(Boolean).join(', '),
        custMobile: customer.mobile || '',
        custGst:    customer.gst_number || '',
        items, total, received: Math.max(0, total - pending), pending,
        breakdown,
      })
      const w = window.open('', '_blank')
      if (!w) { alert('Please allow pop-ups for this site to download the bill.'); return }
      w.document.write(html); w.document.close()
    } catch (error) {
      alert(`Could not generate EMI invoice: ${error.message}`)
    } finally {
      setBillBusy(null)
    }
  }

  // Filter and sort
  const filtered = customers
    .filter(c => 
      (c.name && c.name.toLowerCase().includes(search.toLowerCase())) ||
      (c.mobile && c.mobile.includes(search))
    )
    .sort((a, b) => {
      if (sortBy === 'oldest') {
        const oldest = c => { const ds = (c.service_calls||[]).map(s=>new Date(s.call_datetime).getTime()).filter(Boolean); return ds.length ? Math.min(...ds) : Infinity }
        return oldest(a) - oldest(b) // longest-pending (oldest) first
      }
      if (sortBy === 'name') return a.name.localeCompare(b.name)
      if (sortBy === 'pending') {
        const aEmi = getEMIDues(a)
        const bEmi = getEMIDues(b)
        return bEmi.pendingAmount - aEmi.pendingAmount
      }
      return 0
    })

  const istTodayStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())

  if (loading) return <div className="text-center py-8">Loading...</div>

  return (
    <div className="p-2 sm:p-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 sm:gap-4 mb-4">
        <h1 className="page-title mb-0 text-2xl sm:text-3xl">EMI Management</h1>
        <div className="flex gap-1 bg-gray-100 p-1 rounded-lg">
          <button
            onClick={() => setActiveTab('pending')}
            className={`px-3 sm:px-4 py-2 rounded-md font-medium text-xs sm:text-sm transition ${
              activeTab === 'pending'
                ? 'bg-brand text-white'
                : 'text-gray-600 hover:bg-gray-200'
            }`}
          >
            Pending
          </button>
          <button
            onClick={() => setActiveTab('history')}
            className={`px-3 sm:px-4 py-2 rounded-md font-medium text-xs sm:text-sm transition ${
              activeTab === 'history'
                ? 'bg-brand text-white'
                : 'text-gray-600 hover:bg-gray-200'
            }`}
          >
            History
          </button>
        </div>
      </div>

      {/* Search and Filter */}
      <div className="card mb-4 flex flex-col md:flex-row gap-3 items-stretch md:items-center">
        <input
          type="text"
          placeholder="Search customer name or mobile..."
          className="input flex-1"
          value={activeTab === 'pending' ? search : historySearch}
          onChange={e => activeTab === 'pending' ? setSearch(e.target.value) : setHistorySearch(e.target.value)}
        />
        {activeTab === 'pending' && (
          <select 
            className="input" 
            value={sortBy}
            onChange={e => setSortBy(e.target.value)}
          >
            <option value="oldest">Longest Pending First</option>
            <option value="name">Sort by Name</option>
            <option value="pending">Sort by Pending Amount</option>
          </select>
        )}
      </div>

      {activeTab === 'pending' ? (
        <>
          {/* Pending EMI Tab */}

      {/* Summary Stats */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-3 mb-4">
        <div className="card bg-blue-50 border-l-4 border-blue-500">
          <div className="text-xs text-gray-600">Total Pending Customers</div>
          <div className="text-2xl font-bold text-blue-600">{filtered.length}</div>
        </div>
        <div className="card bg-green-50 border-l-4 border-green-500">
          <div className="text-xs text-gray-600">Total Amount</div>
          <div className="text-2xl font-bold text-green-600">
            {fmtM(filtered.reduce((a, c) => a + (Number(c.total_amount) || 0), 0))}
          </div>
        </div>
        <div className="card bg-orange-50 border-l-4 border-orange-500">
          <div className="text-xs text-gray-600">Total Initial Paid</div>
          <div className="text-2xl font-bold text-orange-600">
            {fmtM(filtered.reduce((a, c) => a + (Number(c.initial_amount) || 0), 0))}
          </div>
        </div>
        <div className="card bg-red-50 border-l-4 border-red-500">
          <div className="text-xs text-gray-600">Total Pending</div>
          <div className="text-2xl font-bold text-red-600">
            {fmtM(filtered.reduce((a, c) => {
              const emi = getEMIDues(c)
              return a + emi.pendingAmount
            }, 0))}
          </div>
        </div>
      </div>

      {/* EMI Table */}
      <div className="card overflow-auto">
        {filtered.length === 0 ? (
          <div className="text-center py-8 text-gray-400">
            {search ? 'No customers match your search' : 'No pending customers yet'}
          </div>
        ) : (
          <table className="w-full text-xs min-w-max">
            <thead>
              <tr className="border-b border-gray-200 bg-gray-50">
                <th className="th">Customer Name</th>
                <th className="th">Mobile</th>
                <th className="th">Area</th>
                <th className="th">Total Amount</th>
                <th className="th">Initial Paid</th>
                <th className="th">Pending</th>
                <th className="th">Purchase Date</th>
                <th className="th">Due 1 (₹)</th>
                <th className="th">Due 2 (₹)</th>
                <th className="th">Status</th>
                <th className="th">Notes</th>
                <th className="th">Bill</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map(customer => {
                const emi = getEMIDues(customer)
                const paymentStatus = getPaymentStatus(customer)
                
                // Determine the most critical timeline to show
                let timelineDisplay = ''
                let timelineColor = ''
                
                if (paymentStatus.firstPaymentDate === null) {
                  // No payment yet - show purchase date with days ago
                  const firstServiceCall = customer.service_calls?.[0]
                  if (firstServiceCall) {
                    const callDate = new Date(firstServiceCall.call_datetime)
                    const today = new Date()
                    const daysAgo = Math.floor((today - callDate) / (1000 * 60 * 60 * 24))
                    const purchaseDate = format(callDate, 'dd MMM yy')
                    timelineDisplay = `${purchaseDate} ${daysAgo}d ago`
                    timelineColor = 'text-blue-600'
                  }
                } else if (emi.unpaidCount === 0) {
                  timelineDisplay = '✓ All Paid'
                  timelineColor = 'text-green-600 font-bold'
                } else {
                  // Show purchase date with days ago
                  const firstServiceCall = customer.service_calls?.[0]
                  if (firstServiceCall) {
                    const callDate = new Date(firstServiceCall.call_datetime)
                    const today = new Date()
                    const daysAgo = Math.floor((today - callDate) / (1000 * 60 * 60 * 24))
                    const purchaseDate = format(callDate, 'dd MMM yy')
                    timelineDisplay = `${purchaseDate} ${daysAgo}d ago`
                    timelineColor = 'text-blue-600'
                  }
                }
                
                return (
                  <tr key={customer.id} className="border-b border-gray-100 hover:bg-blue-50 transition">
                    <td className="td font-medium text-gray-800">{customer.name}</td>
                    <td className="td">{customer.mobile}</td>
                    <td className="td">{customer.area}</td>
                    <td className="td font-semibold text-blue-600">{fmtM(emi.totalAmount)}</td>
                    <td className="td text-green-600 font-semibold">{fmtM(emi.initialAmount)}</td>
                    <td className="td text-red-600 font-bold">{fmtM(emi.pendingAmount)}</td>
                    <td className={`td font-medium ${timelineColor}`}>{timelineDisplay}</td>
                    <td className={`td font-semibold ${1 > emi.installments ? 'bg-gray-50 text-gray-300' : emi.due1 ? 'bg-orange-50 cursor-pointer hover:bg-orange-100' : 'bg-green-100 text-green-600'}`} onClick={() => emi.due1 && setCollectedModal({customerId: customer.id, customerName: customer.name, mobile: customer.mobile, dueNumber: 1, dueAmount: emi.due1, amount: emi.due1})}>{1 > emi.installments ? '—' : emi.due1 ? fmtM(emi.due1) : '✓'}</td>
                    <td className={`td font-semibold ${2 > emi.installments ? 'bg-gray-50 text-gray-300' : emi.due2 ? 'bg-yellow-50 cursor-pointer hover:bg-yellow-100' : 'bg-green-100 text-green-600'}`} onClick={() => emi.due2 && setCollectedModal({customerId: customer.id, customerName: customer.name, mobile: customer.mobile, dueNumber: 2, dueAmount: emi.due2, amount: emi.due2})}>{2 > emi.installments ? '—' : emi.due2 ? fmtM(emi.due2) : '✓'}</td>
                    <td className="td">
                      <span className={`badge ${emi.unpaidCount === 0 ? 'badge-success' : 'badge-warn'} text-xs`}>{emi.unpaidCount === 0 ? 'Complete' : `${emi.unpaidCount} Pending`}</span>
                    </td>
                    <td className="td cursor-pointer hover:bg-blue-50 text-xs text-blue-600 font-medium" onClick={() => setNotesModal({customerId: customer.id, customerName: customer.name, noteText: customer.notes || ''})}>
                      {customer.notes ? <span className="line-clamp-1">{customer.notes}</span> : <span className="text-gray-400 italic">Add notes...</span>}
                    </td>
                    <td className="td">
                      <button className="text-xs text-indigo-600 hover:underline whitespace-nowrap disabled:opacity-50" disabled={billBusy===customer.id} onClick={() => downloadBill(customer)}>
                        {billBusy===customer.id ? '…' : '🧾 Bill'}
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </div>

      {/* Mobile View */}
      <div className="md:hidden space-y-3">
        {filtered.length === 0 ? (
          <div className="card text-center py-8 text-gray-400">
            {search ? 'No customers match your search' : 'No pending customers yet'}
          </div>
        ) : (
          filtered.map(customer => {
            const emi = getEMIDues(customer)
            const paymentStatus = getPaymentStatus(customer)
            return (
              <div key={customer.id} className="card border-l-4 border-orange-400">
                <div className="mb-3 pb-3 border-b">
                  <div className="font-bold text-gray-900">{customer.name}</div>
                  <div className="text-xs text-gray-600 mt-1">📞 {customer.mobile} · 📍 {customer.area}</div>
                </div>
                
                <div className="grid grid-cols-2 gap-3 mb-3">
                  <div className="bg-blue-50 p-2 rounded">
                    <div className="text-xs text-gray-600">Total</div>
                    <div className="font-bold text-blue-600">{fmtM(emi.totalAmount)}</div>
                  </div>
                  <div className="bg-green-50 p-2 rounded">
                    <div className="text-xs text-gray-600">Initial Paid</div>
                    <div className="font-bold text-green-600">{fmtM(emi.initialAmount)}</div>
                  </div>
                  <div className="bg-red-50 p-2 rounded col-span-2">
                    <div className="text-xs text-gray-600">Pending ({emi.unpaidCount} dues)</div>
                    <div className="font-bold text-red-600">{fmtM(emi.pendingAmount)}</div>
                  </div>
                </div>

                {/* Payment Status */}
                <div className="bg-gray-50 p-3 rounded mb-3">
                  <div className="text-xs font-bold text-gray-700 mb-2">Purchase Date</div>
                  {(() => {
                    let timelineDisplay = ''
                    let timelineColor = ''
                    
                    if (paymentStatus.firstPaymentDate === null) {
                      const firstServiceCall = customer.service_calls?.[0]
                      if (firstServiceCall) {
                        const callDate = new Date(firstServiceCall.call_datetime)
                        const today = new Date()
                        const daysAgo = Math.floor((today - callDate) / (1000 * 60 * 60 * 24))
                        const purchaseDate = format(callDate, 'dd MMM yy')
                        timelineDisplay = `${purchaseDate} (${daysAgo}d ago)`
                        timelineColor = 'text-blue-600'
                      }
                    } else if (emi.unpaidCount === 0) {
                      timelineDisplay = '✓ All Paid'
                      timelineColor = 'text-green-600 font-bold'
                    } else {
                      const firstServiceCall = customer.service_calls?.[0]
                      if (firstServiceCall) {
                        const callDate = new Date(firstServiceCall.call_datetime)
                        const today = new Date()
                        const daysAgo = Math.floor((today - callDate) / (1000 * 60 * 60 * 24))
                        const purchaseDate = format(callDate, 'dd MMM yy')
                        timelineDisplay = `${purchaseDate} (${daysAgo}d ago)`
                        timelineColor = 'text-blue-600'
                      }
                    }
                    
                    return <div className={`text-sm font-bold ${timelineColor}`}>{timelineDisplay}</div>
                  })()}
                </div>

                <div className="bg-gray-50 p-3 rounded">
                  <div className="text-xs font-bold text-gray-700 mb-2">EMI Installments {emi.unpaidCount === 0 ? '(All Paid ✓)' : `(${emi.unpaidCount} Pending)`}</div>
                  <div className="space-y-2">
                    {1 <= emi.installments && (emi.due1 ? (
                      <div className="flex justify-between items-center text-sm">
                        <span className="text-gray-600">Due 1:</span>
                        <span className="font-bold bg-orange-100 text-orange-700 px-2 py-1 rounded cursor-pointer hover:bg-orange-200" onClick={() => setCollectedModal({customerId: customer.id, customerName: customer.name, mobile: customer.mobile, dueNumber: 1, dueAmount: emi.due1, amount: emi.due1})}>{fmtM(emi.due1)}</span>
                      </div>
                    ) : (
                      <div className="flex justify-between items-center text-sm">
                        <span className="text-gray-600">Due 1:</span>
                        <span className="font-bold bg-green-100 text-green-700 px-2 py-1 rounded">✓ Paid</span>
                      </div>
                    ))}
                    {2 <= emi.installments && (emi.due2 ? (
                      <div className="flex justify-between items-center text-sm">
                        <span className="text-gray-600">Due 2:</span>
                        <span className="font-bold bg-yellow-100 text-yellow-700 px-2 py-1 rounded cursor-pointer hover:bg-yellow-200" onClick={() => setCollectedModal({customerId: customer.id, customerName: customer.name, mobile: customer.mobile, dueNumber: 2, dueAmount: emi.due2, amount: emi.due2})}>{fmtM(emi.due2)}</span>
                      </div>
                    ) : (
                      <div className="flex justify-between items-center text-sm">
                        <span className="text-gray-600">Due 2:</span>
                        <span className="font-bold bg-green-100 text-green-700 px-2 py-1 rounded">✓ Paid</span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="bg-gray-50 p-3 rounded cursor-pointer hover:bg-blue-50" onClick={() => setNotesModal({customerId: customer.id, customerName: customer.name, noteText: customer.notes || ''})}>
                  <div className="text-xs font-bold text-gray-700 mb-2">Notes</div>
                  <div className="text-xs text-blue-600 font-medium">{customer.notes ? <span>{customer.notes}</span> : <span className="text-gray-400 italic">Add notes...</span>}</div>
                </div>

                <button className="w-full mt-3 text-sm bg-indigo-50 text-indigo-700 border border-indigo-200 rounded px-3 py-2 hover:bg-indigo-100 font-medium disabled:opacity-50" disabled={billBusy===customer.id} onClick={() => downloadBill(customer)}>
                  {billBusy===customer.id ? 'Generating…' : '🧾 Download Bill'}
                </button>
              </div>
            )
          })
        )}
      </div>
        </>
      ) : (
        <>
          {/* EMI History Tab */}
          <div className="space-y-4">
            {(() => {
              const year  = monthDate.getFullYear()
              const month = monthDate.getMonth()
              const daysInMonth    = getDaysInMonth(monthDate)
              const firstDayOfWeek = getDay(startOfMonth(monthDate))
              const todayStr       = format(new Date(),'yyyy-MM-dd')
              const DAYS = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat']
              const MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec']

              // Group history by date
              const byDate = {}
              historyData.forEach(h => {
                const d = (h.logged_at || '').split('T')[0]
                if (!d) return
                if(!byDate[d]) byDate[d] = []
                byDate[d].push(h)
              })

              const selectedDateData = (selectedDate && byDate[selectedDate]) || []

              return (
                <>
                  {/* Calendar */}
                  <div className="card">
                    <div className="flex items-center justify-between mb-3">
                      <h3 className="text-sm font-medium">Collection Calendar</h3>
                      <div className="flex gap-2">
                        <button className="btn btn-sm" onClick={()=>{setMonthDate(m=>subMonths(m,1));setSelectedDate(null)}}>← Prev</button>
                        <span className="font-medium text-sm min-w-[100px] text-center">{MONTHS[month]} {year}</span>
                        <button className="btn btn-sm" onClick={()=>{setMonthDate(m=>addMonths(m,1));setSelectedDate(null)}}>Next →</button>
                      </div>
                    </div>

                    <div className="grid grid-cols-7 gap-1 mb-1">
                      {DAYS.map(d=><div key={d} className="text-center text-xs text-gray-400 font-medium py-1">{d}</div>)}
                    </div>

                    <div className="grid grid-cols-7 gap-1 mb-4">
                      {Array.from({length:firstDayOfWeek}).map((_,i)=><div key={`e${i}`}/>)}
                      {Array.from({length:daysInMonth}).map((_,i)=>{
                        const day     = i+1
                        const dateStr = `${year}-${String(month+1).padStart(2,'0')}-${String(day).padStart(2,'0')}`
                        const hasData = !!byDate[dateStr]
                        const isToday = dateStr===todayStr
                        const isSel   = dateStr===selectedDate
                        const count   = hasData ? byDate[dateStr].length : 0
                        return (
                          <button key={day} onClick={()=>{setSelectedDate(isSel?null:dateStr)}}
                            className={`relative p-2 rounded-lg text-center text-xs transition-all ${
                              isSel    ? 'bg-purple-600 text-white font-medium' :
                              hasData  ? 'bg-purple-50 text-purple-700 font-medium hover:bg-purple-100 border border-purple-200' :
                              isToday  ? 'border border-purple-500 text-gray-600 hover:bg-gray-50' :
                              'text-gray-400 hover:bg-gray-50'
                            }`}>
                            <div>{day}</div>
                            {hasData && <div className="text-center mt-0.5" style={{fontSize:'9px',color:isSel?'rgba(255,255,255,0.8)':'#7c3aed'}}>{count}</div>}
                          </button>
                        )
                      })}
                    </div>
                  </div>

                  {/* Selected Date Details */}
                  {selectedDate && selectedDateData.length > 0 && (
                    <div className="card">
                      <div className="text-sm font-medium mb-3 pb-2 border-b">
                        Collections on {selectedDate} <span className="text-gray-400 font-normal text-xs">({selectedDateData.length} total)</span>
                      </div>
                      <div className="space-y-2">
                        {selectedDateData.map((item, idx) => (
                          <div key={idx} className="flex gap-3 py-2 border-b border-gray-50 last:border-0">
                            <div className="w-2 h-2 rounded-full flex-shrink-0 mt-1.5 bg-purple-600"/>
                            <div className="flex-1">
                              <div className="text-xs font-medium">{item.customer_name} - Due {item.due_number} collected</div>
                              <div className="text-xs text-gray-600 mt-0.5">{item.amount} by {item.by_name} ({item.by_role})</div>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              )
            })()}

            {/* History Stats */}
            {(() => {
              const allTimeTotal = historyData.reduce((sum, item) => {
                const amountStr = item.amount.replace('₹', '').replace(',', '')
                return sum + (Number(amountStr) || 0)
              }, 0)
              const currentMonth = new Date().toISOString().slice(0, 7)
              const monthlyData = historyData.filter(item => item.logged_at.startsWith(currentMonth))
              const monthlyTotal = monthlyData.reduce((sum, item) => {
                const amountStr = item.amount.replace('₹', '').replace(',', '')
                return sum + (Number(amountStr) || 0)
              }, 0)

              return (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mb-4">
                  <div className="card bg-purple-50 border-l-4 border-purple-500">
                    <div className="text-xs text-gray-600">Total Collections (All Time)</div>
                    <div className="text-2xl font-bold text-purple-600">{fmtM(allTimeTotal)}</div>
                  </div>
                  <div className="card bg-blue-50 border-l-4 border-blue-500">
                    <div className="text-xs text-gray-600">This Month Collections</div>
                    <div className="text-2xl font-bold text-blue-600">{fmtM(monthlyTotal)}</div>
                  </div>
                  <div className="card bg-green-50 border-l-4 border-green-500">
                    <div className="text-xs text-gray-600">Total Transactions</div>
                    <div className="text-2xl font-bold text-green-600">{historyData.length}</div>
                  </div>
                </div>
              )
            })()}

            {/* History Table */}
            <div className="card overflow-auto">
              {(() => {
                const filtered = historyData.filter(item =>
                  item.customer_name.toLowerCase().includes(historySearch.toLowerCase()) ||
                  item.customer_mobile.includes(historySearch)
                )
                return (
                  <>
                    {filtered.length === 0 ? (
                      <div className="text-center py-8 text-gray-400">
                        {historySearch ? 'No history matches your search' : 'No collection history yet'}
                      </div>
                    ) : (
                      <table className="w-full text-xs min-w-max">
                        <thead>
                          <tr className="border-b border-gray-200 bg-gray-50">
                            <th className="th">Date & Time</th>
                            <th className="th">Customer Name</th>
                            <th className="th">Mobile</th>
                            <th className="th">Due #</th>
                            <th className="th">Amount</th>
                            <th className="th">Mode</th>
                            <th className="th">Collected By</th>
                            <th className="th">Role</th>
                          </tr>
                        </thead>
                        <tbody>
                          {filtered.map((item, idx) => (
                            <tr key={idx} className="border-b border-gray-100 hover:bg-purple-50 transition">
                              <td className="td text-gray-500">{fmt12(item.logged_at)}</td>
                              <td className="td font-medium">{item.customer_name}</td>
                              <td className="td">{item.customer_mobile || '—'}</td>
                              <td className="td text-center bg-orange-50 font-semibold">
                                <span className="badge bg-orange-100 text-orange-700">{item.due_number ? `Due ${item.due_number}` : 'Payment'}</span>
                              </td>
                              <td className="td font-bold text-green-600">{item.amount}</td>
                              <td className="td"><span className="badge bg-gray-100 text-gray-600">{item.mode || '—'}</span></td>
                              <td className="td">{item.by_name}</td>
                              <td className="td"><span className={`badge role-${item.by_role}`}>{item.by_role}</span></td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </>
                )
              })()}
            </div>
          </div>
        </>
      )}

      {/* Collected Modal */}
      {collectedModal && (
        <Modal title="Mark Payment Collected" onClose={() => setCollectedModal(null)} size="sm">
          <div className="space-y-4">
            <div className="bg-blue-50 border border-blue-200 rounded-lg p-3">
              <div className="text-xs text-gray-600">Customer</div>
              <div className="text-sm font-bold text-blue-600">{collectedModal.customerName}</div>
            </div>
            
            <div className="grid grid-cols-2 gap-3">
              <div className="bg-orange-50 border border-orange-200 rounded-lg p-3 text-center">
                <div className="text-xs text-gray-600">Due Number</div>
                <div className="text-lg font-bold text-orange-600">Due {collectedModal.dueNumber}</div>
              </div>
              <div className="bg-green-50 border border-green-200 rounded-lg p-3">
                <div className="text-xs text-gray-600 text-center mb-1">Amount (₹)</div>
                <input
                  type="number"
                  min="0"
                  className="input w-full text-center text-lg font-bold text-green-700"
                  value={collectedModal.amount ?? collectedModal.dueAmount}
                  onChange={e => setCollectedModal({ ...collectedModal, amount: e.target.value })}
                />
              </div>
            </div>
            <p className="text-xs text-gray-500 -mt-1">Suggested due: {fmtM(collectedModal.dueAmount)} — edit the amount to record exactly what they paid (e.g. ₹5,000 / ₹3,700).</p>

            <div>
              <label className="text-xs font-medium text-gray-700 block mb-1">Payment Date</label>
              <input
                type="date"
                className="input w-full"
                value={collectedModal.date || istTodayStr}
                max={istTodayStr}
                onChange={e => setCollectedModal({ ...collectedModal, date: e.target.value })}
              />
            </div>

            <div>
              <label className="text-xs font-medium text-gray-700 block mb-1">Mode of Payment</label>
              <select className="input w-full" value={collectedModal.mode || 'CASH'} onChange={e => setCollectedModal({ ...collectedModal, mode: e.target.value })}>
                <option value="CASH">Cash</option>
                <option value="UPI">UPI</option>
                <option value="CARD">Card</option>
                <option value="BANK">Bank Transfer</option>
                <option value="CHEQUE">Cheque</option>
              </select>
            </div>

            <div className="bg-gray-50 rounded-lg p-3 text-xs text-gray-600">
              ✓ This payment will be saved to EMI history with the date, time and mode of payment.
            </div>
          </div>
          
          <ModalFooter>
            <button className="btn" onClick={() => setCollectedModal(null)}>Cancel</button>
            <button className="btn-primary rounded-lg px-4 py-1.5 text-sm" onClick={markDueCollected}>✓ Collected</button>
          </ModalFooter>
        </Modal>
      )}

      {/* Notes Modal */}
      {notesModal && (
        <Modal title="Edit Customer Notes" onClose={() => setNotesModal(null)} size="sm">
          <div className="space-y-4">
            <div className="bg-blue-50 border border-blue-200 rounded-lg p-3">
              <div className="text-xs text-gray-600">Customer</div>
              <div className="text-sm font-bold text-blue-600">{notesModal.customerName}</div>
            </div>
            
            <div>
              <label className="text-xs font-medium text-gray-700 block mb-2">Notes</label>
              <textarea
                className="w-full border border-gray-300 rounded-lg p-3 text-sm focus:border-brand focus:outline-none"
                rows="4"
                placeholder="Add notes about this customer..."
                value={notesModal.noteText}
                onChange={e => setNotesModal({...notesModal, noteText: e.target.value})}
              />
            </div>

            <div className="bg-gray-50 rounded-lg p-3 text-xs text-gray-600">
              ✓ Notes will be saved and visible in all screens.
            </div>
          </div>
          
          <ModalFooter>
            <button className="btn" onClick={() => setNotesModal(null)}>Cancel</button>
            <button className="btn-primary rounded-lg px-4 py-1.5 text-sm" onClick={saveNotes}>✓ Save Notes</button>
          </ModalFooter>
        </Modal>
      )}
    </div>
  )
}
