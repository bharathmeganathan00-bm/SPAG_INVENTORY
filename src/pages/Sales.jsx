import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { useBusiness } from '../context/BusinessContext'
import { fmt12 } from '../lib/utils'
import Modal, { ModalFooter } from '../components/Modal'
import Toast from '../components/Toast'

const currency = value => `₹${Number(value || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const todayDate = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10)
const createRequestKey = () => globalThis.crypto?.randomUUID?.()
  || 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, character => {
    const random = Math.random() * 16 | 0
    return (character === 'x' ? random : (random & 0x3 | 0x8)).toString(16)
  })
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, character => ({
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
})[character])
const dateInIndia = value => {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date(value))
  const part = type => parts.find(item => item.type === type)?.value
  return `${part('year')}-${part('month')}-${part('day')}`
}

async function fetchAll(query) {
  const pageSize = 1000
  const rows = []
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await query.range(from, from + pageSize - 1)
    if (error) throw error
    rows.push(...(data || []))
    if (!data || data.length < pageSize) return rows
  }
}

export default function Sales() {
  const { user } = useAuth()
  const { business } = useBusiness()
  const navigate = useNavigate()
  const [vendors, setVendors] = useState([])
  const [products, setProducts] = useState([])
  const [sales, setSales] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [saleModal, setSaleModal] = useState(false)
  const [savingSale, setSavingSale] = useState(false)
  const saleSubmitting = useRef(false)
  const [billSale, setBillSale] = useState(null)
  const [saleForm, setSaleForm] = useState({
    customer_name: '', customer_mobile: '', product_id: '', quantity: 1, selling_price: '',
    payment_plan: 'full', payment_method: 'cash', payment_date: todayDate(),
    initial_payment: 0, installment_count: 3, first_due_date: todayDate(),
    payment_frequency: 'monthly', custom_interval_days: 30,
  })
  const [paymentModal, setPaymentModal] = useState(null)
  const [selectedSchedule, setSelectedSchedule] = useState(null)
  const [paymentForm, setPaymentForm] = useState({ amount: '', payment_method: 'cash', payment_date: todayDate(), reference: '', notes: '' })
  const [savingPayment, setSavingPayment] = useState(false)
  const paymentSubmitting = useRef(false)
  const paymentRequestKey = useRef(null)
  const [search, setSearch] = useState('')
  const [fromDate, setFromDate] = useState('')
  const [toDate, setToDate] = useState('')
  const [productFilter, setProductFilter] = useState('all')
  const [vendorFilter, setVendorFilter] = useState('all')
  const [toast, setToast] = useState(null)
  const canManage = ['admin', 'manager'].includes(user.role)

  async function load() {
    setLoading(true)
    setError('')
    try {
      const [vendorRows, productRows, saleRows, itemRows, scheduleRows, transactionRows] = await Promise.all([
        fetchAll(supabase.from('vendors').select('id,name').order('name')),
        fetchAll(supabase.from('vendor_products').select('*').eq('is_active', true).order('name')),
        fetchAll(supabase.from('sales').select('*').order('created_at', { ascending: false })),
        fetchAll(supabase.from('sale_items').select('*').order('created_at', { ascending: false })),
        fetchAll(supabase.from('customer_sale_payment_schedules').select('*').order('due_date')),
        fetchAll(supabase.from('customer_sale_payment_transactions').select('*').order('payment_date', { ascending: false })),
      ])
      const itemsBySale = new Map()
      itemRows.forEach(item => {
        const list = itemsBySale.get(item.sale_id) || []
        list.push(item)
        itemsBySale.set(item.sale_id, list)
      })
      const schedulesBySale = new Map()
      scheduleRows.forEach(schedule => {
        const list = schedulesBySale.get(schedule.sale_id) || []
        list.push(schedule)
        schedulesBySale.set(schedule.sale_id, list)
      })
      const transactionsBySale = new Map()
      transactionRows.forEach(transaction => {
        const list = transactionsBySale.get(transaction.sale_id) || []
        list.push(transaction)
        transactionsBySale.set(transaction.sale_id, list)
      })
      const mappedSales = saleRows.map(sale => {
        const paymentTransactions = transactionsBySale.get(sale.id) || []
        const paidAmount = paymentTransactions.reduce(
          (sum, transaction) => sum + (transaction.transaction_type === 'refund' ? -1 : 1) * Number(transaction.amount),
          0
        )
        return {
          ...sale,
          items: itemsBySale.get(sale.id) || [],
          payment_schedules: schedulesBySale.get(sale.id) || [],
          payment_transactions: paymentTransactions,
          paid_amount: Math.max(0, Math.round(paidAmount * 100) / 100),
          refunded_amount: paymentTransactions
            .filter(transaction => transaction.transaction_type === 'refund')
            .reduce((sum, transaction) => sum + Number(transaction.amount), 0),
        }
      })
      setVendors(vendorRows)
      setProducts(productRows)
      setSales(mappedSales)
      return mappedSales
    } catch (loadError) {
      setError(`Unable to load sales data: ${loadError.message}`)
      setVendors([])
      setProducts([])
      setSales([])
      return []
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { void load() }, [])

  const selectedProduct = products.find(product => product.id === saleForm.product_id)
  const sellingPrice = Number(saleForm.selling_price)
  const quantity = Number(saleForm.quantity)
  const priceInvalid = selectedProduct && (saleForm.selling_price === '' || !Number.isFinite(sellingPrice)
    || sellingPrice < 0)
  const stockInvalid = selectedProduct && (!Number.isInteger(quantity) || quantity < 1 || quantity > selectedProduct.stock_quantity)
  const total = Number.isFinite(sellingPrice) && Number.isFinite(quantity)
    ? Math.round(sellingPrice * quantity * 100) / 100
    : 0
  const initialPayment = Number(saleForm.initial_payment)
  const installmentCount = Number(saleForm.installment_count)
  const emiInvalid = saleForm.payment_plan === 'emi' && (
    !Number.isFinite(initialPayment) || initialPayment < 0 || initialPayment >= total
    || !Number.isInteger(installmentCount) || installmentCount < 1 || installmentCount > 120
    || !saleForm.first_due_date || (initialPayment > 0 && !saleForm.payment_date)
    || (saleForm.payment_frequency === 'custom'
      && (!Number.isInteger(Number(saleForm.custom_interval_days)) || Number(saleForm.custom_interval_days) < 1 || Number(saleForm.custom_interval_days) > 3650))
  )

  const completedSales = sales.filter(sale => sale.status === 'completed')
  const today = dateInIndia(new Date())
  const todaysSales = completedSales.filter(sale => dateInIndia(sale.created_at) === today)
  const revenue = completedSales.reduce((sum, sale) => sum + Number(sale.total_amount), 0)
  const purchaseCost = completedSales.reduce((sum, sale) => sum + sale.items.reduce((itemSum, item) => itemSum + Number(item.purchase_price) * item.quantity, 0), 0)
  const productsSold = completedSales.reduce((sum, sale) => sum + sale.items.reduce((itemSum, item) => itemSum + item.quantity, 0), 0)
  const grossProfit = revenue - purchaseCost

  const filteredSales = useMemo(() => sales.filter(sale => {
    const item = sale.items[0]
    const saleDate = dateInIndia(sale.created_at)
    const query = search.trim().toLowerCase()
    return (!fromDate || saleDate >= fromDate)
      && (!toDate || saleDate <= toDate)
      && (productFilter === 'all' || sale.items.some(row => row.product_id === productFilter))
      && (vendorFilter === 'all' || sale.items.some(row => row.vendor_id === vendorFilter))
      && (!query || `${sale.id} ${sale.customer_name} ${sale.customer_mobile} ${sale.items.map(row => `${row.product_name} ${row.vendor_name}`).join(' ')}`.toLowerCase().includes(query))
      && Boolean(item)
  }), [sales, fromDate, toDate, productFilter, vendorFilter, search])

  function chooseProduct(productId) {
    const product = products.find(row => row.id === productId)
    setSaleForm(form => ({
      ...form,
      product_id: productId,
      selling_price: product ? String(product.selling_price || product.min_selling_price || 0) : '',
    }))
  }

  async function completeSale(event) {
    event.preventDefault()
    if (saleSubmitting.current) return
    if (!selectedProduct) return setToast({ message: 'Select an available vendor product.', type: 'warning' })
    if (priceInvalid) return setToast({ message: 'Enter a valid selling price greater than or equal to ₹0.', type: 'warning' })
    if (stockInvalid) return setToast({ message: `Quantity must be between 1 and ${selectedProduct.stock_quantity} (available stock).`, type: 'warning' })
    if (saleForm.payment_plan === 'emi' && emiInvalid) return setToast({ message: 'Enter a valid EMI advance, installment count, first due date, and frequency.', type: 'warning' })
    saleSubmitting.current = true
    setSavingSale(true)
    const { data: saleId, error: saleError } = await supabase.rpc('complete_vendor_sale_with_terms', {
      p_customer_name: saleForm.customer_name.trim(),
      p_customer_mobile: saleForm.customer_mobile.trim(),
      p_product_id: selectedProduct.id,
      p_quantity: quantity,
      p_selling_price: sellingPrice,
      p_business_type: business,
      p_payment_plan: saleForm.payment_plan,
      p_initial_payment: saleForm.payment_plan === 'full' ? total : initialPayment,
      p_payment_method: saleForm.payment_method,
      p_payment_date: saleForm.payment_date || null,
      p_installment_count: saleForm.payment_plan === 'emi' ? installmentCount : null,
      p_first_due_date: saleForm.payment_plan === 'emi' ? saleForm.first_due_date : null,
      p_payment_frequency: saleForm.payment_plan === 'emi' ? saleForm.payment_frequency : null,
      p_custom_interval_days: saleForm.payment_plan === 'emi' && saleForm.payment_frequency === 'custom'
        ? Number(saleForm.custom_interval_days)
        : null,
    })
    if (saleError) {
      saleSubmitting.current = false
      setSavingSale(false)
      return setToast({ message: `Could not complete sale: ${saleError.message}`, type: 'error' })
    }
    if (!saleId) {
      saleSubmitting.current = false
      setSavingSale(false)
      return setToast({ message: 'Sale completed, but its bill reference could not be loaded.', type: 'error' })
    }
    setSaleModal(false)
    setSaleForm({
      customer_name: '', customer_mobile: '', product_id: '', quantity: 1, selling_price: '',
      payment_plan: 'full', payment_method: 'cash', payment_date: todayDate(),
      initial_payment: 0, installment_count: 3, first_due_date: todayDate(),
      payment_frequency: 'monthly', custom_interval_days: 30,
    })
    saleSubmitting.current = false
    setSavingSale(false)
    setToast({ message: 'Sale completed. Stock, customer, and payment records updated.' })
    const refreshedSales = await load()
    setBillSale(refreshedSales.find(sale => sale.id === saleId) || null)
  }

  function openPaymentModal(sale) {
    setPaymentModal(sale)
    setSelectedSchedule(null)
    setPaymentForm({ amount: '', payment_method: 'cash', payment_date: todayDate(), reference: '', notes: '' })
    paymentRequestKey.current = createRequestKey()
  }

  function chooseSchedule(schedule) {
    setSelectedSchedule(schedule)
    setPaymentForm(form => ({
      ...form,
      amount: String(Math.max(0, Number(schedule.amount) - Number(schedule.paid_amount))),
    }))
    paymentRequestKey.current = createRequestKey()
  }

  function changePaymentForm(field, value) {
    setPaymentForm(form => ({ ...form, [field]: value }))
    paymentRequestKey.current = createRequestKey()
  }

  async function recordCustomerPayment(event) {
    event.preventDefault()
    if (!paymentModal || !selectedSchedule || paymentSubmitting.current) return
    const amount = Number(paymentForm.amount)
    const scheduleBalance = Number(selectedSchedule.amount) - Number(selectedSchedule.paid_amount)
    if (!Number.isFinite(amount) || amount <= 0 || amount > scheduleBalance) {
      return setToast({ message: `Enter a payment between ₹0.01 and ${currency(scheduleBalance)}.`, type: 'warning' })
    }

    paymentSubmitting.current = true
    setSavingPayment(true)
    const { error: paymentError } = await supabase.rpc('record_customer_sale_payment', {
      p_sale_id: paymentModal.id,
      p_schedule_id: selectedSchedule.id,
      p_amount: amount,
      p_payment_method: paymentForm.payment_method,
      p_payment_date: paymentForm.payment_date,
      p_reference: paymentForm.reference.trim(),
      p_notes: paymentForm.notes.trim(),
      p_idempotency_key: paymentRequestKey.current,
    })
    if (paymentError) {
      paymentSubmitting.current = false
      setSavingPayment(false)
      return setToast({ message: `Could not record customer payment: ${paymentError.message}`, type: 'error' })
    }
    const refreshedSales = await load()
    const refreshedSale = refreshedSales.find(sale => sale.id === paymentModal.id)
    if (refreshedSale) setPaymentModal(refreshedSale)
    setSelectedSchedule(null)
    setPaymentForm({ amount: '', payment_method: 'cash', payment_date: todayDate(), reference: '', notes: '' })
    paymentRequestKey.current = createRequestKey()
    paymentSubmitting.current = false
    setSavingPayment(false)
    setToast({ message: 'Customer installment payment recorded.' })
  }

  function printSaleBill(sale) {
    const printWindow = window.open('', '_blank')
    if (!printWindow) {
      setToast({ message: 'Allow pop-ups to print or save this bill.', type: 'warning' })
      return
    }
    const billNumber = `SPAG-S-${sale.id.replace(/-/g, '').slice(0, 12).toUpperCase()}`
    const billDate = new Date(sale.created_at).toLocaleString('en-IN', {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: 'Asia/Kolkata',
    })
    const rows = (sale.items || []).map(item => `
      <tr>
        <td>${escapeHtml(item.product_name)}</td>
        <td class="number">${Number(item.quantity)}</td>
        <td class="number">${currency(item.selling_price)}</td>
        <td class="number">${currency(item.total_amount)}</td>
      </tr>`).join('')
    const scheduleRows = (sale.payment_schedules || []).map(schedule => `
      <tr>
        <td>${schedule.installment_number === 0 ? 'Advance' : `Installment ${Number(schedule.installment_number)}`}</td>
        <td>${escapeHtml(schedule.due_date)}</td>
        <td class="number">${currency(schedule.amount)}</td>
        <td class="number">${currency(schedule.paid_amount)}</td>
        <td>${escapeHtml(schedule.payment_status)}</td>
      </tr>`).join('')
    const paymentStatus = sale.payment_status === 'refunded'
      ? `Refunded (${currency(sale.refunded_amount)})`
      : sale.payment_status || 'not recorded'
    const paymentDetails = sale.payment_plan === 'emi'
      ? `<section class="payments"><h3>Customer EMI details</h3>
          <div>Total: ${currency(sale.total_amount)} | Paid: ${currency(sale.paid_amount)} | Balance: ${currency(Math.max(0, Number(sale.total_amount) - Number(sale.paid_amount)))}</div>
          <div>Plan: ${Number(sale.installment_count)} installments, ${escapeHtml(sale.payment_frequency)}${sale.payment_frequency === 'custom' ? ` every ${Number(sale.custom_interval_days)} days` : ''} | Payment status: ${escapeHtml(paymentStatus)}</div>
          <table><thead><tr><th>Due</th><th>Date</th><th class="number">Amount</th><th class="number">Paid</th><th>Status</th></tr></thead><tbody>${scheduleRows}</tbody></table>
        </section>`
      : `<section class="payments"><h3>Payment details</h3><div>${sale.payment_plan === 'full' ? 'Full payment' : 'Payment terms not recorded'} | Status: ${escapeHtml(paymentStatus)}</div>
          <div>Total: ${currency(sale.total_amount)} | Paid: ${currency(sale.paid_amount)}${sale.payment_status === 'refunded' ? ` | Refunded: ${currency(sale.refunded_amount)}` : ''}</div>
        </section>`
    printWindow.document.write(`<!doctype html>
      <html><head><meta charset="utf-8"><title>${escapeHtml(billNumber)}</title>
      <style>
        *{box-sizing:border-box}body{font-family:Arial,Helvetica,sans-serif;color:#1f2937;margin:36px}
        header{display:flex;justify-content:space-between;align-items:center;border-bottom:2px solid #0f766e;padding-bottom:16px}
        .brand{display:flex;align-items:center;gap:12px}.brand img{width:58px;height:58px;object-fit:contain}
        h1{font-size:22px;margin:0;color:#0f3d3a}h2{font-size:24px;margin:26px 0 16px}
        .muted{color:#64748b;font-size:12px}.right{text-align:right}.details{display:grid;grid-template-columns:1fr 1fr;gap:8px 24px;margin:20px 0}
        table{width:100%;border-collapse:collapse;margin-top:22px}th,td{padding:10px 8px;border-bottom:1px solid #e2e8f0;text-align:left;font-size:13px}
        th{background:#f1f5f9}.number{text-align:right;white-space:nowrap}.total{font-size:18px;font-weight:bold;text-align:right;margin-top:18px}
        .payments{margin-top:24px;padding-top:12px;border-top:1px solid #e2e8f0}.payments h3{margin:0 0 8px;font-size:16px}.payments table{margin-top:8px}
        footer{margin-top:42px;padding-top:12px;border-top:1px solid #e2e8f0;color:#64748b;font-size:11px}
        @media print{body{margin:18mm}.no-print{display:none}}
      </style></head><body>
      <header><div class="brand"><img src="/spag-global-logo.png" alt="SPAGGLOBAL logo"><div><h1>SPAGGLOBAL</h1><div class="muted">Sales Bill</div></div></div><div class="right"><strong>${escapeHtml(billNumber)}</strong><div class="muted">${escapeHtml(billDate)}</div></div></header>
      <h2>Sale Bill</h2>
      <div class="details">
        <div><span class="muted">Customer</span><br><strong>${escapeHtml(sale.customer_name)}</strong></div>
        <div><span class="muted">Mobile</span><br><strong>${escapeHtml(sale.customer_mobile)}</strong></div>
        <div><span class="muted">Business type</span><br><strong>${escapeHtml(String(sale.business_type || '').toUpperCase())}</strong></div>
        <div><span class="muted">Sale status</span><br><strong>${escapeHtml(sale.status)}</strong></div>
      </div>
      <table><thead><tr><th>Product</th><th class="number">Qty</th><th class="number">Unit price</th><th class="number">Amount</th></tr></thead><tbody>${rows}</tbody></table>
      <div class="total">Total: ${currency(sale.total_amount)}</div>
      ${paymentDetails}
      <footer>Generated from SPAGGLOBAL Sales. Keep this bill for your records.</footer>
      <button class="no-print" onclick="window.print()">Print / Save as PDF</button>
      <script>window.addEventListener('load',function(){setTimeout(function(){window.print()},250)})</script>
      </body></html>`)
    printWindow.document.close()
  }

  async function cancelSale(sale) {
    const refundMessage = Number(sale.paid_amount) > 0
      ? ` The system will record a refund of ${currency(sale.paid_amount)}; return this amount to the customer as appropriate.`
      : ''
    if (sale.status !== 'completed' || !window.confirm(`Cancel sale ${sale.id.slice(0, 8)}? Its stock will be restored.${refundMessage}`)) return
    const { error: cancelError } = await supabase.rpc('cancel_vendor_sale', { p_sale_id: sale.id })
    if (cancelError) return setToast({ message: `Could not cancel sale: ${cancelError.message}`, type: 'error' })
    setToast({ message: 'Sale cancelled and stock restored.' })
    await load()
  }

  const productNames = new Map(products.map(product => [product.id, product.name]))
  const vendorNames = new Map(vendors.map(vendor => [vendor.id, vendor.name]))

  return (
    <div>
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
        <div>
          <h1 className="page-title mb-1">Sales</h1>
          <p className="text-sm text-gray-500">Create sales directly from your vendor product catalog.</p>
        </div>
        {canManage && <button className="btn-primary rounded-lg px-4 py-2 text-sm" disabled={products.length === 0} onClick={() => setSaleModal(true)}>+ Add Sale</button>}
      </div>

      {error && <div role="alert" className="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</div>}
      <div className="grid grid-cols-2 lg:grid-cols-3 gap-3 mb-5">
        {[
          { label: 'Total Sales', value: completedSales.length, color: 'text-slate-800' },
          { label: "Today's Sales", value: todaysSales.length, color: 'text-blue-700' },
          { label: 'Total Products Sold', value: productsSold, color: 'text-violet-700' },
          { label: 'Total Sales Revenue', value: currency(revenue), color: 'text-blue-700' },
          { label: 'Total Purchase Cost', value: currency(purchaseCost), color: 'text-amber-700' },
          { label: 'Gross Profit', value: currency(grossProfit), color: grossProfit < 0 ? 'text-red-700' : 'text-green-700' },
        ].map(card => <div key={card.label} className="rounded-xl border border-gray-100 bg-white p-4">
          <div className="text-xs text-gray-500 mb-1">{card.label}</div><div className={`text-lg sm:text-xl font-semibold ${card.color}`}>{card.value}</div>
        </div>)}
      </div>

      <div className="bg-white border border-gray-100 rounded-xl p-3 mb-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-6 gap-2">
          <input className="input text-sm xl:col-span-2" placeholder="Search sale, customer, product…" value={search} onChange={event => setSearch(event.target.value)} />
          <input className="input text-sm" aria-label="From date" type="date" value={fromDate} onChange={event => setFromDate(event.target.value)} />
          <input className="input text-sm" aria-label="To date" type="date" value={toDate} onChange={event => setToDate(event.target.value)} />
          <select className="input text-sm" value={productFilter} onChange={event => setProductFilter(event.target.value)}><option value="all">All products</option>{[...new Set(sales.flatMap(sale => sale.items.map(item => item.product_id)))].map(id => <option key={id} value={id}>{productNames.get(id) || sales.flatMap(sale => sale.items).find(item => item.product_id === id)?.product_name}</option>)}</select>
          <select className="input text-sm" value={vendorFilter} onChange={event => setVendorFilter(event.target.value)}><option value="all">All vendors</option>{[...new Set(sales.flatMap(sale => sale.items.map(item => item.vendor_id)))].map(id => <option key={id} value={id}>{vendorNames.get(id)}</option>)}</select>
        </div>
      </div>

      {loading ? <div className="bg-white rounded-xl p-10 text-center text-sm text-gray-500">Loading sales…</div> : filteredSales.length === 0 ? (
        <div className="bg-white rounded-xl p-10 text-center text-sm text-gray-500">{sales.length ? 'No sales match these filters.' : products.length ? 'No sales recorded yet. Add a sale to get started.' : 'No active vendor products are available. Add products in Vendors first.'}</div>
      ) : (
        <div className="bg-white border border-gray-100 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs min-w-[1320px]">
              <thead><tr className="bg-slate-50 text-left"><th className="th">Invoice / Sale ID</th><th className="th">Date</th><th className="th">Customer</th><th className="th">Mobile</th><th className="th">Product</th><th className="th">Vendor</th><th className="th">Qty</th><th className="th">Purchase Price</th><th className="th">Selling Price</th><th className="th">Total</th><th className="th">Profit</th><th className="th">Status / Actions</th></tr></thead>
              <tbody>{filteredSales.map(sale => sale.items.map((item, index) => {
                const profit = (Number(item.selling_price) - Number(item.purchase_price)) * item.quantity
                return <tr key={`${sale.id}-${item.id}`} className={`border-t border-gray-100 hover:bg-gray-50 ${sale.status === 'cancelled' ? 'opacity-60' : ''}`}>
                  <td className="td font-mono">{sale.id.slice(0, 8).toUpperCase()}</td>
                  <td className="td whitespace-nowrap">{fmt12(sale.created_at)}</td>
                  <td className="td">{sale.customer_id
                    ? <button className="text-blue-700 hover:underline text-left" onClick={() => navigate(`/customers?customerId=${encodeURIComponent(sale.customer_id)}&businessType=${encodeURIComponent(sale.business_type)}`)}>{sale.customer_name}</button>
                    : sale.customer_name}</td>
                  <td className="td">{sale.customer_mobile}</td>
                  <td className="td">{item.product_name}</td>
                  <td className="td">{item.vendor_name}</td>
                  <td className="td">{item.quantity}</td>
                  <td className="td">{currency(item.purchase_price)}</td>
                  <td className="td">{currency(item.selling_price)}</td>
                  <td className="td font-medium">{currency(item.total_amount)}</td>
                  <td className={`td font-medium ${profit < 0 ? 'text-red-700' : 'text-green-700'}`}>{currency(profit)}</td>
                  <td className="td">{index === 0 && <div className="flex flex-wrap items-center gap-2"><span className={`badge ${sale.status === 'completed' ? 'badge-ok' : 'badge-gray'}`}>{sale.status}</span><span className="badge badge-gray">{sale.payment_status || 'untracked'}</span><button className="btn btn-sm" onClick={() => setBillSale(sale)}>Bill</button>{canManage && sale.payment_plan === 'emi' && <button className="btn btn-sm" onClick={() => openPaymentModal(sale)}>Payments</button>}{canManage && sale.status === 'completed' && <button className="btn btn-sm text-red-600" onClick={() => void cancelSale(sale)}>Cancel</button>}</div>}</td>
                </tr>
              }))}</tbody>
            </table>
          </div>
        </div>
      )}

      {saleModal && <Modal title="Add Sale" onClose={() => setSaleModal(false)} size="lg">
        <form onSubmit={completeSale} className="space-y-4">
          <section>
            <h3 className="text-sm font-semibold text-slate-700 mb-2">Customer information</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div><label className="label">Customer Name *</label><input required className="input" value={saleForm.customer_name} onChange={event => setSaleForm({ ...saleForm, customer_name: event.target.value })} /></div>
              <div><label className="label">Customer Mobile Number *</label><input required type="tel" className="input" value={saleForm.customer_mobile} onChange={event => setSaleForm({ ...saleForm, customer_mobile: event.target.value })} /></div>
            </div>
          </section>
          <section>
            <h3 className="text-sm font-semibold text-slate-700 mb-2">Product information</h3>
            <div className="space-y-3">
              <div><label className="label">Select Product *</label><select required className="input" value={saleForm.product_id} onChange={event => chooseProduct(event.target.value)}><option value="">Select a vendor product</option>{products.map(product => <option key={product.id} value={product.id}>{product.name} ({product.stock_quantity} in stock)</option>)}</select></div>
              {selectedProduct && <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 rounded-lg bg-gray-50 p-3 text-sm">
                <div><div className="text-xs text-gray-500">Vendor</div><div className="font-medium">{selectedProduct.vendor_id ? vendorNames.get(selectedProduct.vendor_id) || selectedProduct.vendor_id : '—'}</div></div>
                <div><div className="text-xs text-gray-500">Purchase Price (internal)</div><div className="font-medium">{currency(selectedProduct.purchase_price)}</div></div>
                <div><div className="text-xs text-gray-500">Available Stock</div><div className="font-medium">{selectedProduct.stock_quantity}</div></div>
                <div className="col-span-2 sm:col-span-3 text-xs text-gray-500">Suggested price: {currency(selectedProduct.selling_price || selectedProduct.min_selling_price)}</div>
              </div>}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div><label className="label">Sale Quantity *</label><input required type="number" min="1" step="1" className="input" value={saleForm.quantity} onChange={event => setSaleForm({ ...saleForm, quantity: event.target.value })} />{stockInvalid && <p className="mt-1 text-xs text-red-600">Quantity exceeds the available stock of {selectedProduct.stock_quantity}.</p>}</div>
                <div><label className="label">Selling Price per Unit *</label><input required type="number" min="0" step="0.01" className="input" value={saleForm.selling_price} onChange={event => setSaleForm({ ...saleForm, selling_price: event.target.value })} />{priceInvalid && <p className="mt-1 text-xs text-red-600">Enter a valid selling price greater than or equal to ₹0.</p>}</div>
              </div>
              <div className="flex justify-between rounded-lg bg-blue-50 px-3 py-2 text-sm"><span className="text-blue-800">Total Amount</span><strong className="text-blue-900">{currency(total)}</strong></div>
            </div>
          </section>
          <section>
            <h3 className="text-sm font-semibold text-slate-700 mb-2">Customer payment</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div><label className="label">Payment plan</label><select className="input" value={saleForm.payment_plan} onChange={event => setSaleForm({ ...saleForm, payment_plan: event.target.value })}><option value="full">Full payment</option><option value="emi">EMI / installments</option></select></div>
              <div><label className="label">Payment method</label><select className="input" value={saleForm.payment_method} onChange={event => setSaleForm({ ...saleForm, payment_method: event.target.value })}><option value="cash">Cash</option><option value="bank_transfer">Bank transfer</option><option value="upi">UPI</option></select></div>
              {saleForm.payment_plan === 'full' ? (
                <div><label className="label">Payment date *</label><input required type="date" className="input" value={saleForm.payment_date} onChange={event => setSaleForm({ ...saleForm, payment_date: event.target.value })} /></div>
              ) : <>
                <div><label className="label">Advance payment</label><input required type="number" min="0" max={Math.max(0, total - 0.01)} step="0.01" className="input" value={saleForm.initial_payment} onChange={event => setSaleForm({ ...saleForm, initial_payment: event.target.value })} /></div>
                <div className="flex items-end rounded-lg bg-gray-50 px-3 py-2 text-sm"><div>Remaining balance <strong className="ml-1">{currency(Math.max(0, total - (Number.isFinite(initialPayment) ? initialPayment : 0)))}</strong></div></div>
                <div><label className="label">Number of installments *</label><input required type="number" min="1" max="120" step="1" className="input" value={saleForm.installment_count} onChange={event => setSaleForm({ ...saleForm, installment_count: event.target.value })} /></div>
                <div><label className="label">First due date *</label><input required type="date" className="input" value={saleForm.first_due_date} onChange={event => setSaleForm({ ...saleForm, first_due_date: event.target.value })} /></div>
                <div><label className="label">Payment frequency</label><select className="input" value={saleForm.payment_frequency} onChange={event => setSaleForm({ ...saleForm, payment_frequency: event.target.value })}><option value="monthly">Monthly</option><option value="weekly">Weekly</option><option value="custom">Custom interval</option></select></div>
                {saleForm.payment_frequency === 'custom' && <div><label className="label">Custom interval (days) *</label><input required type="number" min="1" max="3650" step="1" className="input" value={saleForm.custom_interval_days} onChange={event => setSaleForm({ ...saleForm, custom_interval_days: event.target.value })} /></div>}
                {Number.isFinite(initialPayment) && Number.isInteger(installmentCount) && installmentCount > 0 && <p className="sm:col-span-2 text-xs text-gray-500">Approximate installment: {currency((total - initialPayment) / installmentCount)}. Final installment is adjusted for rounding.</p>}
                {initialPayment > 0 && <div className="sm:col-span-2"><label className="label">Advance payment date *</label><input required type="date" className="input" value={saleForm.payment_date} onChange={event => setSaleForm({ ...saleForm, payment_date: event.target.value })} /></div>}
                {emiInvalid && <p className="sm:col-span-2 text-xs text-red-600">EMI details must have a valid advance below the total, 1–120 installments, a due date, and a valid frequency.</p>}
              </>}
            </div>
          </section>
          <ModalFooter><button type="button" className="btn" onClick={() => setSaleModal(false)}>Cancel</button><button disabled={savingSale || !selectedProduct || Boolean(priceInvalid) || Boolean(stockInvalid) || Boolean(emiInvalid)} className="btn-primary rounded-lg px-4 py-1.5 text-sm disabled:opacity-50">{savingSale ? 'Completing…' : 'Complete Sale'}</button></ModalFooter>
        </form>
      </Modal>}
      {billSale && <Modal title="Sales bill" onClose={() => setBillSale(null)} size="lg">
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 border-b border-gray-100 pb-4">
            <div className="flex items-center gap-3"><img src="/spag-global-logo.png" alt="SPAGGLOBAL logo" className="h-14 w-14 object-contain" /><div><h2 className="text-lg font-bold text-slate-800">SPAGGLOBAL</h2><p className="text-sm text-gray-500">Sales bill</p></div></div>
            <div className="sm:text-right"><p className="font-mono text-sm font-semibold">SPAG-S-{billSale.id.replace(/-/g, '').slice(0, 12).toUpperCase()}</p><p className="text-xs text-gray-500">{fmt12(billSale.created_at)}</p></div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
            <div><p className="text-xs text-gray-500">Customer</p><p className="font-medium">{billSale.customer_name}</p></div>
            <div><p className="text-xs text-gray-500">Mobile</p><p className="font-medium">{billSale.customer_mobile}</p></div>
            <div><p className="text-xs text-gray-500">Business type</p><p className="font-medium uppercase">{billSale.business_type}</p></div>
            <div><p className="text-xs text-gray-500">Status</p><p className="font-medium capitalize">{billSale.status}</p></div>
          </div>
          <div className="overflow-x-auto rounded-lg border border-gray-100">
            <table className="w-full text-sm min-w-[520px]">
              <thead><tr className="bg-gray-50 text-left"><th className="th">Product</th><th className="th">Qty</th><th className="th">Unit price</th><th className="th">Amount</th></tr></thead>
              <tbody>{(billSale.items || []).map((item, index) => <tr key={`${item.product_name}-${index}`} className="border-t border-gray-100">
                <td className="td">{item.product_name}</td><td className="td">{item.quantity}</td><td className="td">{currency(item.selling_price)}</td><td className="td font-medium">{currency(item.total_amount)}</td>
              </tr>)}</tbody>
              <tfoot><tr className="border-t bg-blue-50"><td className="td font-semibold text-right" colSpan="3">Total</td><td className="td font-bold">{currency(billSale.total_amount)}</td></tr></tfoot>
            </table>
          </div>
          {billSale.payment_plan === 'emi' ? <section className="rounded-lg border border-teal-100 bg-teal-50/50 p-3 text-sm">
            <h3 className="font-semibold text-slate-800 mb-2">Customer EMI details</h3>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <div><p className="text-xs text-gray-500">Total</p><p className="font-medium">{currency(billSale.total_amount)}</p></div>
              <div><p className="text-xs text-gray-500">Paid</p><p className="font-medium">{currency(billSale.paid_amount)}</p></div>
              <div><p className="text-xs text-gray-500">Balance</p><p className="font-medium">{currency(Math.max(0, Number(billSale.total_amount) - Number(billSale.paid_amount)))}</p></div>
              <div><p className="text-xs text-gray-500">Payment status</p><p className="font-medium capitalize">{billSale.payment_status}</p></div>
            </div>
            <p className="mt-2 text-xs text-gray-600">{billSale.installment_count} installments · {billSale.payment_frequency}{billSale.payment_frequency === 'custom' ? ` every ${billSale.custom_interval_days} days` : ''}</p>
            <div className="overflow-x-auto mt-2"><table className="w-full text-xs min-w-[440px]"><thead><tr className="text-left"><th className="py-2">Installment</th><th className="py-2">Due date</th><th className="py-2">Amount</th><th className="py-2">Paid</th><th className="py-2">Status</th></tr></thead><tbody>{billSale.payment_schedules.map(schedule => <tr key={schedule.id} className="border-t border-gray-200"><td className="py-2">{schedule.installment_number === 0 ? 'Advance' : schedule.installment_number}</td><td className="py-2">{schedule.due_date}</td><td className="py-2">{currency(schedule.amount)}</td><td className="py-2">{currency(schedule.paid_amount)}</td><td className="py-2 capitalize">{schedule.payment_status}</td></tr>)}</tbody></table></div>
          </section> : <section className="rounded-lg bg-gray-50 p-3 text-sm">
            <h3 className="font-semibold text-slate-800">Payment details</h3>
            <p className="text-gray-600">{billSale.payment_plan === 'full' ? 'Full payment' : 'Payment terms not recorded'} · Status: {billSale.payment_status === 'refunded' ? `Refunded (${currency(billSale.refunded_amount)})` : billSale.payment_status || 'not recorded'}</p>
            <p className="text-xs text-gray-500">Total {currency(billSale.total_amount)} · Paid {currency(billSale.paid_amount)}</p>
          </section>}
          <ModalFooter><button type="button" className="btn" onClick={() => setBillSale(null)}>Close</button><button type="button" className="btn-primary rounded-lg px-4 py-1.5 text-sm" onClick={() => printSaleBill(billSale)}>Print / Download bill</button></ModalFooter>
        </div>
      </Modal>}
      {paymentModal && <Modal title={`Customer payments · ${paymentModal.id.slice(0, 8).toUpperCase()}`} onClose={() => setPaymentModal(null)} size="lg">
        <div className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 rounded-lg bg-slate-50 p-3 text-sm">
            <div><p className="text-xs text-gray-500">Customer</p><p className="font-medium">{paymentModal.customer_name}</p></div>
            <div><p className="text-xs text-gray-500">Sale total</p><p className="font-medium">{currency(paymentModal.total_amount)}</p></div>
            <div><p className="text-xs text-gray-500">Total paid</p><p className="font-medium">{currency(paymentModal.paid_amount)}</p></div>
            <div><p className="text-xs text-gray-500">Balance due</p><p className="font-medium">{currency(Math.max(0, Number(paymentModal.total_amount) - Number(paymentModal.paid_amount)))}</p></div>
          </div>
          {paymentModal.payment_schedules.length === 0 ? <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">No payment schedule was recorded for this sale.</p> : <>
            <section>
              <h3 className="text-sm font-semibold mb-2">Installment schedule</h3>
              <div className="overflow-x-auto rounded-lg border border-gray-100"><table className="w-full text-xs min-w-[600px]"><thead><tr className="bg-gray-50 text-left"><th className="th">Installment</th><th className="th">Due date</th><th className="th">Amount</th><th className="th">Paid</th><th className="th">Balance</th><th className="th">Status</th><th className="th">Action</th></tr></thead><tbody>
                {paymentModal.payment_schedules.map(schedule => {
                  const balance = Number(schedule.amount) - Number(schedule.paid_amount)
                  const canCollect = paymentModal.status === 'completed' && schedule.installment_number > 0 && balance > 0 && schedule.payment_status !== 'cancelled'
                  return <tr key={schedule.id} className="border-t border-gray-100"><td className="td">{schedule.installment_number === 0 ? 'Advance' : schedule.installment_number}</td><td className="td">{schedule.due_date}</td><td className="td">{currency(schedule.amount)}</td><td className="td">{currency(schedule.paid_amount)}</td><td className="td">{currency(balance)}</td><td className="td capitalize">{schedule.payment_status}</td><td className="td">{canCollect && <button className="btn btn-sm" onClick={() => chooseSchedule(schedule)}>Record payment</button>}</td></tr>
                })}
              </tbody></table></div>
            </section>
            {selectedSchedule && <form onSubmit={recordCustomerPayment} className="space-y-3 rounded-lg border border-teal-100 bg-teal-50/40 p-3">
              <h3 className="text-sm font-semibold">Record installment {selectedSchedule.installment_number}</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div><label className="label">Amount *</label><input required type="number" min="0.01" max={Number(selectedSchedule.amount) - Number(selectedSchedule.paid_amount)} step="0.01" className="input" value={paymentForm.amount} onChange={event => changePaymentForm('amount', event.target.value)} /></div>
                <div><label className="label">Payment method *</label><select className="input" value={paymentForm.payment_method} onChange={event => changePaymentForm('payment_method', event.target.value)}><option value="cash">Cash</option><option value="bank_transfer">Bank transfer</option><option value="upi">UPI</option></select></div>
                <div><label className="label">Payment date *</label><input required type="date" className="input" value={paymentForm.payment_date} onChange={event => changePaymentForm('payment_date', event.target.value)} /></div>
                <div><label className="label">Reference</label><input className="input" value={paymentForm.reference} onChange={event => changePaymentForm('reference', event.target.value)} /></div>
                <div className="sm:col-span-2"><label className="label">Notes</label><textarea className="input" rows="2" value={paymentForm.notes} onChange={event => changePaymentForm('notes', event.target.value)} /></div>
              </div>
              <div className="flex justify-end gap-2"><button type="button" className="btn" onClick={() => setSelectedSchedule(null)}>Cancel</button><button disabled={savingPayment} className="btn-primary rounded-lg px-4 py-1.5 text-sm disabled:opacity-50">{savingPayment ? 'Saving…' : 'Save payment'}</button></div>
            </form>}
            <section>
              <h3 className="text-sm font-semibold mb-2">Payment history</h3>
              {paymentModal.payment_transactions.length === 0 ? <p className="text-sm text-gray-500">No payments recorded.</p> : <div className="overflow-x-auto rounded-lg border border-gray-100"><table className="w-full text-xs min-w-[520px]"><thead><tr className="bg-gray-50 text-left"><th className="th">Date</th><th className="th">Type</th><th className="th">Method</th><th className="th">Amount</th><th className="th">Reference / notes</th></tr></thead><tbody>{paymentModal.payment_transactions.map(transaction => <tr key={transaction.id} className="border-t border-gray-100"><td className="td">{transaction.payment_date}</td><td className="td capitalize">{transaction.transaction_type}</td><td className="td">{transaction.payment_method.replace('_', ' ')}</td><td className="td">{currency(transaction.amount)}</td><td className="td">{transaction.reference || transaction.notes || '—'}</td></tr>)}</tbody></table></div>}
            </section>
          </>}
          <ModalFooter><button type="button" className="btn" onClick={() => setPaymentModal(null)}>Close</button></ModalFooter>
        </div>
      </Modal>}
      {toast && <Toast message={toast.message} type={toast.type} onClose={() => setToast(null)} />}
    </div>
  )
}
