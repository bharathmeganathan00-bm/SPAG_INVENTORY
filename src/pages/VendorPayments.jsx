import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { fmt12 } from '../lib/utils'
import Modal, { ModalFooter } from '../components/Modal'
import Toast from '../components/Toast'

const money = value => `₹${Number(value || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const todayDate = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10)
const requestKey = () => globalThis.crypto?.randomUUID?.()
  || 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, character => {
    const random = Math.random() * 16 | 0
    return (character === 'x' ? random : (random & 0x3 | 0x8)).toString(16)
  })

function paymentStatus(purchase) {
  if (!purchase.tracked) return 'Historical · untracked'
  if (purchase.balance <= 0.005) return 'Paid'
  if (purchase.paid > 0) return 'Partially paid'
  if (purchase.cheques.some(cheque => cheque.status === 'pending')) return 'Cheque pending'
  return 'Pending'
}

export default function VendorPayments() {
  const { vendorId } = useParams()
  const navigate = useNavigate()
  const { user } = useAuth()
  const [vendors, setVendors] = useState([])
  const [products, setProducts] = useState([])
  const [movements, setMovements] = useState([])
  const [schedules, setSchedules] = useState([])
  const [transactions, setTransactions] = useState([])
  const [cheques, setCheques] = useState([])
  const [chequeHistory, setChequeHistory] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [toast, setToast] = useState(null)
  const [paymentModal, setPaymentModal] = useState(null)
  const [paymentForm, setPaymentForm] = useState({ amount: '', payment_method: 'cash', payment_date: todayDate(), reference: '', notes: '' })
  const [savingPayment, setSavingPayment] = useState(false)
  const paymentRequestKey = useRef(null)
  const paymentSubmitting = useRef(false)
  const [filters, setFilters] = useState({ vendor: 'all', from: '', to: '', method: 'all', status: 'all' })
  const canManage = ['admin', 'manager'].includes(user?.role)

  async function load() {
    setLoading(true)
    setError('')
    const responses = await Promise.all([
      supabase.from('vendors').select('*').order('name'),
      supabase.from('vendor_products').select('*').order('name'),
      supabase.from('vendor_stock_movements').select('*').eq('movement_type', 'purchase').order('created_at', { ascending: false }),
      supabase.from('vendor_purchase_payments').select('*').order('due_date', { ascending: true }),
      supabase.from('vendor_purchase_payment_transactions').select('*').order('payment_date', { ascending: false }),
      supabase.from('vendor_cheques').select('*').order('cheque_date', { ascending: false }),
      supabase.from('vendor_cheque_status_history').select('*').order('changed_at', { ascending: false }),
    ])
    const failed = responses.find(response => response.error)
    if (failed) {
      setError(failed.error.message)
      setVendors([])
      setProducts([])
      setMovements([])
      setSchedules([])
      setTransactions([])
      setCheques([])
      setChequeHistory([])
    } else {
      setVendors(responses[0].data || [])
      setProducts(responses[1].data || [])
      setMovements(responses[2].data || [])
      setSchedules(responses[3].data || [])
      setTransactions(responses[4].data || [])
      setCheques(responses[5].data || [])
      setChequeHistory(responses[6].data || [])
    }
    setLoading(false)
  }

  useEffect(() => { void load() }, [])

  const vendorMap = useMemo(() => new Map(vendors.map(vendor => [vendor.id, vendor])), [vendors])
  const productMap = useMemo(() => new Map(products.map(product => [product.id, product])), [products])
  const purchases = useMemo(() => movements.map(movement => {
    const purchaseSchedules = schedules.filter(schedule => schedule.purchase_movement_id === movement.id)
    const purchaseTransactions = transactions.filter(transaction => transaction.purchase_movement_id === movement.id)
    const purchaseCheques = cheques.filter(cheque => cheque.purchase_movement_id === movement.id)
    const paid = purchaseTransactions.reduce((sum, transaction) => sum + (transaction.transaction_type === 'reversal' ? -1 : 1) * Number(transaction.amount), 0)
    const tracked = movement.purchase_total != null || purchaseSchedules.length > 0
    const total = Number(movement.purchase_total ?? (movement.quantity_change * movement.unit_purchase_price) ?? 0)
    const balance = tracked ? Math.max(0, Math.round((total - paid) * 100) / 100) : 0
    const dueDates = [
      ...purchaseSchedules.filter(schedule => Number(schedule.amount) > Number(schedule.paid_amount) && schedule.due_date).map(schedule => schedule.due_date),
      ...purchaseCheques.filter(cheque => cheque.status === 'pending').map(cheque => cheque.cheque_date),
    ].sort()
    return {
      ...movement,
      tracked,
      vendor: vendorMap.get(movement.vendor_id),
      product: productMap.get(movement.product_id),
      schedules: purchaseSchedules,
      transactions: purchaseTransactions,
      cheques: purchaseCheques,
      total,
      paid: Math.max(0, Math.round(paid * 100) / 100),
      balance,
      nextDueDate: dueDates[0] || '',
    }
  }), [movements, schedules, transactions, cheques, vendorMap, productMap])

  const filteredPurchases = useMemo(() => purchases.filter(purchase => {
    const status = paymentStatus(purchase)
    const methods = [
      ...purchase.transactions.map(transaction => transaction.payment_method),
      ...purchase.cheques.map(() => 'cheque'),
    ]
    const date = purchase.created_at?.slice(0, 10) || ''
    return (vendorId ? purchase.vendor_id === vendorId : filters.vendor === 'all' || purchase.vendor_id === filters.vendor)
      && (!filters.from || date >= filters.from)
      && (!filters.to || date <= filters.to)
      && (filters.method === 'all' || methods.includes(filters.method) || (filters.method === 'emi' && purchase.payment_plan === 'emi'))
      && (filters.status === 'all' || status === filters.status)
  }), [purchases, filters, vendorId])

  const summary = useMemo(() => {
    const rows = (vendorId ? purchases.filter(row => row.vendor_id === vendorId) : purchases).filter(row => row.tracked)
    const total = rows.reduce((sum, row) => sum + row.total, 0)
    const paid = rows.reduce((sum, row) => sum + row.paid, 0)
    const today = todayDate()
    const purchaseMap = new Map(rows.map(row => [row.id, row]))
    const duePayments = schedules.flatMap(schedule => {
      const purchase = purchaseMap.get(schedule.purchase_movement_id)
      const remaining = Math.max(0, Number(schedule.amount) - Number(schedule.paid_amount))
      return purchase && schedule.due_date && remaining > 0 ? [{ due_date: schedule.due_date, remaining }] : []
    })
    const upcoming = duePayments.filter(payment => payment.due_date >= today)
    const overdue = duePayments.filter(payment => payment.due_date < today)
    return { total, paid, balance: Math.max(0, total - paid), upcoming, overdue }
  }, [purchases, schedules, vendorId])

  const selectedVendor = vendorId ? vendorMap.get(vendorId) : null
  const vendorProducts = products.filter(product => product.vendor_id === vendorId)
  const vendorPurchases = purchases.filter(purchase => purchase.vendor_id === vendorId)
  const vendorTransactions = transactions.filter(transaction => vendorPurchases.some(purchase => purchase.id === transaction.purchase_movement_id))
  const vendorScheduleRows = schedules.filter(schedule => vendorPurchases.some(purchase => purchase.id === schedule.purchase_movement_id))
  const vendorCheques = cheques.filter(cheque => vendorPurchases.some(purchase => purchase.id === cheque.purchase_movement_id))

  function openPayment(schedule) {
    const purchase = purchases.find(row => row.id === schedule.purchase_movement_id)
    const pendingChequeTotal = purchase?.cheques
      .filter(cheque => cheque.status === 'pending')
      .reduce((sum, cheque) => sum + Number(cheque.cheque_amount), 0) || 0
    const purchaseAvailable = Math.max(0, purchase.balance - pendingChequeTotal)
    const scheduleAvailable = Math.max(0, Number(schedule.amount) - Number(schedule.paid_amount))
    const maxAmount = Math.min(purchaseAvailable, scheduleAvailable)
    setPaymentModal({ schedule, purchase, maxAmount })
    setPaymentForm({ amount: maxAmount.toFixed(2), payment_method: 'cash', payment_date: todayDate(), reference: '', notes: '' })
    paymentRequestKey.current = requestKey()
  }

  async function recordPayment(event) {
    event.preventDefault()
    if (paymentSubmitting.current) return
    const amount = Number(paymentForm.amount)
    if (!paymentModal || !Number.isFinite(amount) || amount <= 0 || amount > paymentModal.maxAmount) {
      return setToast({ message: 'Enter an amount within the outstanding balance available for this purchase.', type: 'warning' })
    }
    paymentSubmitting.current = true
    setSavingPayment(true)
    let paymentError
    try {
      const response = await supabase.rpc('record_vendor_purchase_payment', {
        p_purchase_movement_id: paymentModal.purchase.id,
        p_payment_schedule_id: paymentModal.schedule.id,
        p_amount: amount,
        p_payment_method: paymentForm.payment_method,
        p_payment_date: paymentForm.payment_date,
        p_reference: paymentForm.reference.trim(),
        p_notes: paymentForm.notes.trim(),
        p_idempotency_key: paymentRequestKey.current,
      })
      paymentError = response.error
    } catch (requestError) {
      paymentError = requestError
    } finally {
      paymentSubmitting.current = false
      setSavingPayment(false)
    }
    if (paymentError) return setToast({ message: `Could not record payment: ${paymentError.message}`, type: 'error' })
    paymentRequestKey.current = null
    setPaymentModal(null)
    setToast({ message: 'Payment recorded and balance recalculated.' })
    await load()
  }

  async function changeChequeStatus(cheque, status) {
    const explanation = status === 'bounced'
      ? 'Mark this cheque as bounced? If it was cleared, the payment will be reversed and the outstanding balance restored.'
      : status === 'cancelled'
        ? 'Cancel this pending cheque? The amount will remain outstanding.'
        : status === 'pending'
          ? 'Return this bounced cheque to pending status?'
          : 'Mark this cheque as cleared? Only cleared cheques count as paid.'
    if (!window.confirm(explanation)) return
    const { error: chequeError } = await supabase.rpc('update_vendor_cheque_status', {
      p_cheque_id: cheque.id,
      p_new_status: status,
      p_status_date: todayDate(),
      p_note: '',
      p_request_key: requestKey(),
    })
    if (chequeError) return setToast({ message: `Could not update cheque: ${chequeError.message}`, type: 'error' })
    setToast({ message: `Cheque marked ${status}.` })
    await load()
  }

  if (loading) return <div className="bg-white rounded-xl p-10 text-center text-sm text-gray-500">Loading vendor payment records…</div>
  if (error) return <div role="alert" className="rounded-lg bg-red-50 p-4 text-sm text-red-700">{error}</div>
  if (vendorId && !selectedVendor) return <div className="rounded-xl bg-white p-8 text-center text-sm text-gray-500">Vendor not found or unavailable.</div>

  const isVendorProfile = Boolean(vendorId)
  const displayedPurchases = filteredPurchases
  const purchaseForSchedule = schedule => purchases.find(purchase => purchase.id === schedule.purchase_movement_id)
  const paymentActions = (schedule) => {
    const purchase = purchaseForSchedule(schedule)
    const cheque = purchase?.cheques.find(row => row.payment_schedule_id === schedule.id)
    const available = purchase ? Math.max(0, purchase.balance - purchase.cheques
      .filter(row => row.status === 'pending').reduce((sum, row) => sum + Number(row.cheque_amount), 0)) : 0
    const canRecord = schedule.payment_status !== 'paid' && Number(schedule.amount) > Number(schedule.paid_amount) && available > 0
    return <div className="flex flex-wrap gap-1">
      {canManage && canRecord && <button className="btn btn-sm" onClick={() => openPayment(schedule)}>Record payment</button>}
      {canManage && cheque?.status === 'pending' && <>
        <button className="btn btn-sm text-green-700" onClick={() => void changeChequeStatus(cheque, 'cleared')}>Clear cheque</button>
        <button className="btn btn-sm text-red-600" onClick={() => void changeChequeStatus(cheque, 'bounced')}>Bounce</button>
        <button className="btn btn-sm" onClick={() => void changeChequeStatus(cheque, 'cancelled')}>Cancel cheque</button>
      </>}
      {canManage && cheque?.status === 'cleared' && <button className="btn btn-sm text-red-600" onClick={() => void changeChequeStatus(cheque, 'bounced')}>Mark bounced</button>}
      {canManage && cheque?.status === 'bounced' && <button className="btn btn-sm" onClick={() => void changeChequeStatus(cheque, 'pending')}>Return to pending</button>}
    </div>
  }

  return (
    <div>
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
        <div>
          <h1 className="page-title mb-1">{isVendorProfile ? selectedVendor.name : 'Vendor payments'}</h1>
          <p className="text-sm text-gray-500">{isVendorProfile ? 'Vendor profile, purchases, balances, schedules, and payment history.' : 'Purchase payments, installment schedules, and cheque status across vendors.'}</p>
        </div>
        <button className="btn" onClick={() => navigate(isVendorProfile ? '/vendors' : '/vendors')}>Back to vendors</button>
      </div>

      {isVendorProfile && <section className="bg-white border border-gray-100 rounded-xl p-4 mb-5">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-sm">
          <div><span className="text-gray-500">Contact</span><p className="font-medium">{selectedVendor.contact_number || '—'}</p></div>
          <div><span className="text-gray-500">Address</span><p className="font-medium">{selectedVendor.address || '—'}</p></div>
          <div><span className="text-gray-500">Status</span><p className="font-medium capitalize">{selectedVendor.status || 'active'}</p></div>
        </div>
        {selectedVendor.notes && <p className="mt-3 text-sm text-gray-600">{selectedVendor.notes}</p>}
      </section>}

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-3 mb-5">
        {[
          ['Total Vendor Purchases', money(summary.total)],
          ['Total Amount Paid', money(summary.paid)],
          ['Outstanding Balance', money(summary.balance)],
          ['Upcoming Payments', `${summary.upcoming.length} · ${money(summary.upcoming.reduce((sum, payment) => sum + payment.remaining, 0))}`],
          ['Overdue Payments', `${summary.overdue.length} · ${money(summary.overdue.reduce((sum, payment) => sum + payment.remaining, 0))}`],
        ].map(([label, value]) => <div key={label} className="bg-white border border-gray-100 rounded-xl p-4">
          <p className="text-xs text-gray-500">{label}</p><p className="mt-1 text-lg font-semibold text-slate-800">{value}</p>
        </div>)}
      </div>

      {!isVendorProfile && <div className="grid grid-cols-1 sm:grid-cols-5 gap-2 mb-4">
        <select className="input text-sm" value={filters.vendor} onChange={event => setFilters({ ...filters, vendor: event.target.value })}>
          <option value="all">All vendors</option>{vendors.map(vendor => <option key={vendor.id} value={vendor.id}>{vendor.name}</option>)}
        </select>
        <input aria-label="From date" type="date" className="input text-sm" value={filters.from} onChange={event => setFilters({ ...filters, from: event.target.value })} />
        <input aria-label="To date" type="date" className="input text-sm" value={filters.to} onChange={event => setFilters({ ...filters, to: event.target.value })} />
        <select className="input text-sm" value={filters.method} onChange={event => setFilters({ ...filters, method: event.target.value })}>
          <option value="all">All methods</option><option value="cash">Cash</option><option value="bank_transfer">Bank transfer</option><option value="upi">UPI</option><option value="cheque">Cheque</option><option value="emi">EMI schedule</option>
        </select>
        <select className="input text-sm" value={filters.status} onChange={event => setFilters({ ...filters, status: event.target.value })}>
          <option value="all">All statuses</option><option>Paid</option><option>Partially paid</option><option>Pending</option><option>Cheque pending</option><option>Historical · untracked</option>
        </select>
      </div>}

      {isVendorProfile && <section className="bg-white border border-gray-100 rounded-xl overflow-hidden mb-5">
        <div className="p-4 border-b border-gray-100"><h2 className="font-semibold">Vendor products</h2></div>
        {vendorProducts.length ? <div className="overflow-x-auto"><table className="w-full text-sm min-w-[700px]">
          <thead><tr className="bg-gray-50 text-left"><th className="th">Product</th><th className="th">Category</th><th className="th">Brand</th><th className="th">Available stock</th><th className="th">Purchase price</th><th className="th">Status</th></tr></thead>
          <tbody>{vendorProducts.map(product => <tr key={product.id} className="border-t"><td className="td">{product.name}</td><td className="td">{product.category}</td><td className="td">{product.brand || '—'}</td><td className="td">{product.stock_quantity}</td><td className="td">{money(product.purchase_price)}</td><td className="td">{product.is_active ? 'Active' : 'Inactive'}</td></tr>)}</tbody>
        </table></div> : <p className="p-5 text-sm text-gray-500">No products registered for this vendor.</p>}
      </section>}

      <section className="bg-white border border-gray-100 rounded-xl overflow-hidden mb-5">
        <div className="p-4 border-b border-gray-100"><h2 className="font-semibold">{isVendorProfile ? 'Purchase history' : 'Payment history'}</h2></div>
        {displayedPurchases.length ? <div className="overflow-x-auto"><table className="w-full text-sm min-w-[1050px]">
          <thead><tr className="bg-gray-50 text-left"><th className="th">Date</th><th className="th">Vendor</th><th className="th">Purchase reference</th><th className="th">Payment method</th><th className="th">Purchase total</th><th className="th">Amount paid</th><th className="th">Balance</th><th className="th">Status</th><th className="th">Actions</th></tr></thead>
          <tbody>{displayedPurchases.map(purchase => {
            const methods = [...new Set(purchase.transactions.map(transaction => transaction.payment_method))]
            if (purchase.cheques.length) methods.push('cheque')
            const status = paymentStatus(purchase)
            return <tr key={purchase.id} className="border-t">
              <td className="td">{fmt12(purchase.created_at)}</td>
              <td className="td">{purchase.vendor?.name || '—'}</td>
              <td className="td">{purchase.purchase_reference || purchase.id.slice(0, 8)}</td>
              <td className="td capitalize">{methods.length ? methods.join(', ').replaceAll('_', ' ') : purchase.payment_plan || '—'}</td>
              <td className="td">{money(purchase.total)}</td><td className="td">{purchase.tracked ? money(purchase.paid) : '—'}</td><td className="td">{purchase.tracked ? money(purchase.balance) : '—'}</td>
              <td className="td"><span className={`badge ${status === 'Paid' ? 'badge-ok' : status === 'Cheque pending' ? 'badge-warn' : 'badge-gray'}`}>{purchase.tracked ? status : 'Historical · untracked'}</span></td>
              <td className="td">{!isVendorProfile && <button className="btn btn-sm" onClick={() => navigate(`/vendors/${purchase.vendor_id}`)}>View vendor</button>}</td>
            </tr>
          })}</tbody>
        </table></div> : <p className="p-6 text-center text-sm text-gray-500">No purchase payment records match these filters.</p>}
      </section>

      {isVendorProfile && <section className="bg-white border border-gray-100 rounded-xl overflow-hidden mb-5">
        <div className="p-4 border-b border-gray-100"><h2 className="font-semibold">Installment schedules and cheques</h2></div>
        {vendorScheduleRows.length ? <div className="overflow-x-auto"><table className="w-full text-sm min-w-[950px]">
          <thead><tr className="bg-gray-50 text-left"><th className="th">Purchase</th><th className="th">Schedule</th><th className="th">Frequency</th><th className="th">Due date</th><th className="th">Amount</th><th className="th">Paid</th><th className="th">Balance</th><th className="th">Status</th><th className="th">Actions</th></tr></thead>
          <tbody>{vendorScheduleRows.map(schedule => {
            const purchase = purchases.find(row => row.id === schedule.purchase_movement_id)
            const cheque = vendorCheques.find(row => row.payment_schedule_id === schedule.id)
            const remain = Math.max(0, Number(schedule.amount) - Number(schedule.paid_amount))
            return <tr key={schedule.id} className="border-t">
              <td className="td">{purchase?.purchase_reference || purchase?.id.slice(0, 8) || '—'}</td>
              <td className="td">{schedule.installment_number === 0 ? (purchase?.payment_plan === 'emi' ? 'Advance' : 'Purchase payment') : `Installment ${schedule.installment_number}`}</td>
              <td className="td capitalize">{schedule.payment_frequency || purchase?.payment_frequency || purchase?.payment_plan || '—'}{schedule.custom_interval_days ? ` · ${schedule.custom_interval_days} days` : purchase?.custom_interval_days ? ` · ${purchase.custom_interval_days} days` : ''}</td>
              <td className="td">{schedule.due_date || '—'}</td><td className="td">{money(schedule.amount)}</td><td className="td">{money(schedule.paid_amount)}</td><td className="td">{money(remain)}</td>
              <td className="td">{cheque ? `Cheque ${cheque.status}` : schedule.payment_status}</td><td className="td">{paymentActions(schedule)}</td>
            </tr>
          })}</tbody>
        </table></div> : <p className="p-5 text-sm text-gray-500">No payment schedule is recorded for this vendor yet.</p>}
      </section>}

      {isVendorProfile && <section className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        <div className="bg-white border border-gray-100 rounded-xl overflow-hidden">
          <div className="p-4 border-b border-gray-100"><h2 className="font-semibold">Payment transaction history</h2></div>
          {vendorTransactions.length ? <div className="overflow-x-auto"><table className="w-full text-xs min-w-[620px]"><thead><tr className="bg-gray-50 text-left"><th className="th">Date</th><th className="th">Purchase</th><th className="th">Type</th><th className="th">Method</th><th className="th">Amount</th><th className="th">Reference / notes</th></tr></thead>
            <tbody>{vendorTransactions.map(transaction => <tr key={transaction.id} className="border-t"><td className="td">{transaction.payment_date}</td><td className="td">{purchaseForSchedule({ purchase_movement_id: transaction.purchase_movement_id })?.purchase_reference || '—'}</td><td className="td capitalize">{transaction.transaction_type}</td><td className="td capitalize">{transaction.payment_method.replaceAll('_', ' ')}</td><td className={`td ${transaction.transaction_type === 'reversal' ? 'text-red-600' : 'text-green-700'}`}>{transaction.transaction_type === 'reversal' ? '−' : ''}{money(transaction.amount)}</td><td className="td">{transaction.reference || transaction.notes || '—'}</td></tr>)}</tbody>
          </table></div> : <p className="p-5 text-sm text-gray-500">No payments have been recorded.</p>}
        </div>
        <div className="bg-white border border-gray-100 rounded-xl overflow-hidden">
          <div className="p-4 border-b border-gray-100"><h2 className="font-semibold">Cheque details and status history</h2></div>
          {vendorCheques.length ? <div className="divide-y divide-gray-100">{vendorCheques.map(cheque => {
            const purchase = purchases.find(row => row.id === cheque.purchase_movement_id)
            const historyRows = chequeHistory.filter(row => row.cheque_id === cheque.id)
            return <article key={cheque.id} className="p-4 text-sm">
              <div className="flex flex-wrap justify-between gap-2"><strong>Cheque {cheque.cheque_number} · {cheque.status}</strong><span>{money(cheque.cheque_amount)}</span></div>
              <p className="mt-1 text-gray-500">{cheque.bank_name} · cheque date {cheque.cheque_date} · purchase {purchase?.purchase_reference || '—'}</p>
              {historyRows.map(row => <p key={row.id} className="mt-1 text-xs text-gray-500">{fmt12(row.changed_at)} · {row.previous_status || 'created'} → {row.new_status}{row.note ? ` · ${row.note}` : ''}</p>)}
              {paymentActions(vendorScheduleRows.find(schedule => schedule.id === cheque.payment_schedule_id) || { payment_status: 'paid', amount: 0, paid_amount: 0 })}
            </article>
          })}</div> : <p className="p-5 text-sm text-gray-500">No cheques recorded.</p>}
        </div>
      </section>}

      {paymentModal && <Modal title="Record vendor payment" onClose={() => setPaymentModal(null)} size="sm">
        <form onSubmit={recordPayment} className="space-y-3">
          <div className="rounded-lg bg-gray-50 p-3 text-sm">
            <div>Purchase: <strong>{paymentModal.purchase.purchase_reference || paymentModal.purchase.id.slice(0, 8)}</strong></div>
            <div className="mt-1">Available to record: <strong>{money(paymentModal.maxAmount)}</strong></div>
          </div>
          <div><label className="label">Payment amount *</label><input required type="number" min="0.01" max={paymentModal.maxAmount} step="0.01" className="input" value={paymentForm.amount} onChange={event => setPaymentForm({ ...paymentForm, amount: event.target.value })} /></div>
          <div><label className="label">Payment method *</label><select className="input" value={paymentForm.payment_method} onChange={event => setPaymentForm({ ...paymentForm, payment_method: event.target.value })}><option value="cash">Cash</option><option value="bank_transfer">Bank transfer</option><option value="upi">UPI</option></select></div>
          <div><label className="label">Payment date *</label><input required type="date" className="input" value={paymentForm.payment_date} onChange={event => setPaymentForm({ ...paymentForm, payment_date: event.target.value })} /></div>
          <div><label className="label">Reference number</label><input className="input" value={paymentForm.reference} onChange={event => setPaymentForm({ ...paymentForm, reference: event.target.value })} /></div>
          <div><label className="label">Notes</label><textarea className="input min-h-16" value={paymentForm.notes} onChange={event => setPaymentForm({ ...paymentForm, notes: event.target.value })} /></div>
          <ModalFooter><button type="button" className="btn" disabled={savingPayment} onClick={() => setPaymentModal(null)}>Cancel</button><button disabled={savingPayment} className="btn-primary rounded-lg px-4 py-1.5 text-sm disabled:opacity-50">{savingPayment ? 'Recording…' : 'Record payment'}</button></ModalFooter>
        </form>
      </Modal>}
      {toast && <Toast message={toast.message} type={toast.type} onClose={() => setToast(null)} />}
    </div>
  )
}
