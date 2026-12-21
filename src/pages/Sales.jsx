import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { useBusiness } from '../context/BusinessContext'
import { fmt12 } from '../lib/utils'
import { getVendorProductCategoryGroups } from '../lib/vendorProductCategories'
import Modal, { ModalFooter } from '../components/Modal'
import Toast from '../components/Toast'

const currency = value => `₹${Number(value || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const GST_RATE = 18
const GST_COMPANY = {
  name: 'SPAG Eagle Global Private Limited',
  tagline: 'Pure Water. Pure Promise.',
  phone: '6383975781 / 8870832121',
  email: 'info@spagglobal.com',
  website: 'spagglobal.com',
  gstin: '34ABSCS9780R1ZX',
  address: 'No.1, Oulgaret (Uzhavarkarai) Main Road, Mettupalayam, Puducherry 605009',
}
const calculateGst = amount => Math.round((Number(amount) * GST_RATE / 100 + Number.EPSILON) * 100) / 100
const todayDate = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10)
const addMonthsToDate = (value, months) => {
  if (!value) return ''
  const [year, month, day] = value.split('-').map(Number)
  const target = new Date(year, month - 1 + months, 1)
  const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate()
  target.setDate(Math.min(day, lastDay))
  return `${target.getFullYear()}-${String(target.getMonth() + 1).padStart(2, '0')}-${String(target.getDate()).padStart(2, '0')}`
}
const EMI_INSTALLMENT_COUNT = 4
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
  const [purifierModels, setPurifierModels] = useState([])
  const [sales, setSales] = useState([])
  const [expandedSaleId, setExpandedSaleId] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [saleModal, setSaleModal] = useState(false)
  const [saleProductGroup, setSaleProductGroup] = useState('')
  const [saleProductCategory, setSaleProductCategory] = useState('')
  const [salePurifierModelId, setSalePurifierModelId] = useState('')
  const [saleProductSearch, setSaleProductSearch] = useState('')
  const [savingSale, setSavingSale] = useState(false)
  const saleSubmitting = useRef(false)
  const [billSale, setBillSale] = useState(null)
  const [billType, setBillType] = useState('normal')
  const [savingBill, setSavingBill] = useState(false)
  const [editModal, setEditModal] = useState(null)
  const [editForm, setEditForm] = useState(null)
  const [savingEdit, setSavingEdit] = useState(false)
  const [saleForm, setSaleForm] = useState({
    customer_name: '', customer_mobile: '', product_id: '', quantity: 1, selling_price: '',
    payment_plan: 'full', payment_method: 'cash', payment_date: todayDate(),
    initial_payment: 0,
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
      const [vendorRows, productRows, saleRows, itemRows, scheduleRows, transactionRows, purifierModelRows] = await Promise.all([
        fetchAll(supabase.from('vendors').select('id,name').order('name')),
        fetchAll(supabase.from('vendor_products').select('*').eq('is_active', true).order('name')),
        fetchAll(supabase.from('sales').select('*').order('created_at', { ascending: false })),
        fetchAll(supabase.from('sale_items').select('*').order('created_at', { ascending: false })),
        fetchAll(supabase.from('customer_sale_payment_schedules').select('*').order('due_date')),
        fetchAll(supabase.from('customer_sale_payment_transactions').select('*').order('payment_date', { ascending: false })),
        fetchAll(supabase.from('products').select('id,name,model').eq('category', 'Purifier').order('name')),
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
      setPurifierModels(purifierModelRows)
      setSales(mappedSales)
      return mappedSales
    } catch (loadError) {
      setError(`Unable to load sales data: ${loadError.message}`)
      setVendors([])
      setProducts([])
      setPurifierModels([])
      setSales([])
      return []
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { void load() }, [])

  const vendorNames = new Map(vendors.map(vendor => [vendor.id, vendor.name]))
  const selectedProduct = products.find(product => product.id === saleForm.product_id)
  const sellingPrice = Number(saleForm.selling_price)
  const quantity = Number(saleForm.quantity)
  const priceInvalid = selectedProduct && (saleForm.selling_price === '' || !Number.isFinite(sellingPrice)
    || sellingPrice < Number(selectedProduct.min_selling_price))
  const stockInvalid = selectedProduct && (!Number.isInteger(quantity) || quantity < 1 || quantity > selectedProduct.stock_quantity)
  const total = Number.isFinite(sellingPrice) && Number.isFinite(quantity)
    ? Math.round(sellingPrice * quantity * 100) / 100
    : 0
  const initialPayment = Number(saleForm.initial_payment)
  const remainingInstallments = EMI_INSTALLMENT_COUNT - (initialPayment > 0 ? 1 : 0)
  const emiInvalid = saleForm.payment_plan === 'emi' && (
    !Number.isFinite(initialPayment) || initialPayment < 0 || initialPayment >= total
    || (initialPayment > 0 && !saleForm.payment_date)
  )

  const completedSales = sales.filter(sale => sale.status === 'completed')
  const today = dateInIndia(new Date())
  const todaysSales = completedSales.filter(sale => dateInIndia(sale.created_at) === today)
  const revenue = completedSales.reduce((sum, sale) => sum + Number(sale.total_amount) - Number(sale.gst_amount || 0), 0)
  const purchaseCost = completedSales.reduce((sum, sale) => sum + sale.items.reduce((itemSum, item) => itemSum + Number(item.purchase_price) * item.quantity, 0), 0)
  const productsSold = completedSales.reduce((sum, sale) => sum + sale.items.reduce((itemSum, item) => itemSum + item.quantity, 0), 0)
  const grossProfit = revenue - purchaseCost
  const billHasSavedGst = Number(billSale?.gst_rate) > 0
  const billSubtotal = billHasSavedGst
    ? Number(billSale.gst_taxable_amount)
    : Number(billSale?.total_amount || 0)
  const billGstAmount = billHasSavedGst ? Number(billSale.gst_amount) : calculateGst(billSubtotal)
  const billGrandTotal = billHasSavedGst ? Number(billSale.total_amount) : billSubtotal + billGstAmount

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

  const saleProductCategoryGroups = useMemo(() => getVendorProductCategoryGroups(products), [products])
  const saleProductGroupDetails = saleProductCategoryGroups.find(group => group.name === saleProductGroup)
  const salePurifierModel = purifierModels.find(model => model.id === salePurifierModelId)
  const productsForSaleSelection = products.filter(product => {
    if (saleProductCategory) return product.category === saleProductCategory
    if (!salePurifierModel) return false
    return product.category === 'Combo Set'
      && (product.name === salePurifierModel.name || product.name === salePurifierModel.model)
  }).filter(product => !saleProductSearch.trim()
    || `${product.name} ${product.category} ${vendorNames.get(product.vendor_id) || ''}`
      .toLowerCase().includes(saleProductSearch.trim().toLowerCase()))

  function chooseProduct(productId) {
    const product = products.find(row => row.id === productId)
    setSaleForm(form => ({
      ...form,
      product_id: productId,
      selling_price: product ? String(product.min_selling_price) : '',
    }))
  }

  function openSaleModal() {
    setSaleProductGroup('')
    setSaleProductCategory('')
    setSalePurifierModelId('')
    setSaleProductSearch('')
    setSaleModal(true)
  }

  function closeSaleModal() {
    setSaleModal(false)
    setSaleProductGroup('')
    setSaleProductCategory('')
    setSalePurifierModelId('')
    setSaleProductSearch('')
  }

  async function completeSale(event) {
    event.preventDefault()
    if (saleSubmitting.current) return
    if (!selectedProduct) return setToast({ message: 'Select an available vendor product.', type: 'warning' })
    if (priceInvalid) return setToast({
      message: `Sale price cannot be below the minimum of ${currency(selectedProduct.min_selling_price)}.`,
      type: 'warning',
    })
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
      p_payment_date: saleForm.payment_plan === 'full' || initialPayment > 0 ? saleForm.payment_date || null : null,
      p_installment_count: saleForm.payment_plan === 'emi' ? EMI_INSTALLMENT_COUNT : null,
      p_first_due_date: null,
      p_payment_frequency: saleForm.payment_plan === 'emi' ? 'monthly' : null,
      p_custom_interval_days: null,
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
    closeSaleModal()
    setSaleForm({
      customer_name: '', customer_mobile: '', product_id: '', quantity: 1, selling_price: '',
      payment_plan: 'full', payment_method: 'cash', payment_date: todayDate(),
      initial_payment: 0,
    })
    saleSubmitting.current = false
    setSavingSale(false)
    setToast({ message: 'Sale completed. Stock, customer, and payment records updated.' })
    const refreshedSales = await load()
    setBillType('normal')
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

  function printSaleBill(sale, selectedBillType = 'normal') {
    const printWindow = window.open('', '_blank')
    if (!printWindow) {
      setToast({ message: 'Allow pop-ups to print or save this bill.', type: 'warning' })
      return
    }
    const includeGst = selectedBillType === 'gst'
    const billNumber = `SPAG-S-${sale.id.replace(/-/g, '').slice(0, 12).toUpperCase()}`
    const billDate = new Date(sale.created_at).toLocaleString('en-IN', {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: 'Asia/Kolkata',
    })
    const gstApplied = Number(sale.gst_rate) > 0
    const subtotal = gstApplied ? Number(sale.gst_taxable_amount ?? sale.total_amount) : Number(sale.total_amount)
    const gstAmount = gstApplied ? Number(sale.gst_amount) : calculateGst(subtotal)
    const grandTotal = gstApplied ? Number(sale.total_amount) : subtotal + gstAmount
    const paymentTotal = gstApplied ? Number(sale.total_amount) : subtotal
    const totalLabel = includeGst
      ? `Sale amount (${gstApplied ? 'including' : 'excluding'} GST)`
      : 'Total'
    const rows = (sale.items || []).map(item => `
      <tr>
        <td>${escapeHtml(item.product_name)}</td>
        <td class="number">${Number(item.quantity)}</td>
        <td class="number">${currency(item.selling_price)}</td>
        <td class="number">${currency(item.total_amount)}</td>
      </tr>`).join('')
    const scheduleRows = (sale.payment_schedules || []).map(schedule => `
      <tr>
        <td>${schedule.installment_number === 0 ? 'Advance' : `Installment ${Number(schedule.installment_number)}${schedule.installment_number === 1 && Number(sale.initial_payment_amount) > 0 ? ' (Advance)' : ''}`}</td>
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
          <div>${totalLabel}: ${currency(paymentTotal)} | Paid: ${currency(sale.paid_amount)} | Balance: ${currency(Math.max(0, paymentTotal - Number(sale.paid_amount)))}</div>
          <div>Plan: ${Number(sale.installment_count)} installments, ${escapeHtml(sale.payment_frequency)}${sale.payment_frequency === 'custom' ? ` every ${Number(sale.custom_interval_days)} days` : ''} | Payment status: ${escapeHtml(paymentStatus)}</div>
          <table><thead><tr><th>Due</th><th>Date</th><th class="number">Amount</th><th class="number">Paid</th><th>Status</th></tr></thead><tbody>${scheduleRows}</tbody></table>
        </section>`
      : `<section class="payments"><h3>Payment details</h3><div>${sale.payment_plan === 'full' ? 'Full payment' : 'Payment terms not recorded'} | Status: ${escapeHtml(paymentStatus)}</div>
          <div>${totalLabel}: ${currency(paymentTotal)} | Paid: ${currency(sale.paid_amount)}${sale.payment_status === 'refunded' ? ` | Refunded: ${currency(sale.refunded_amount)}` : ''}</div>
        </section>`
    const totalSection = includeGst
      ? `<div class="tax-totals">
          <div><span>Taxable amount</span><strong>${currency(subtotal)}</strong></div>
          <div><span>GST (${GST_RATE}%)</span><strong>${currency(gstAmount)}</strong></div>
          <div class="grand"><span>Total including GST</span><strong>${currency(grandTotal)}</strong></div>
        </div>`
      : `<div class="total">Total: ${currency(subtotal)}</div>`
    const companyHeading = includeGst ? GST_COMPANY.name : 'SPAGGLOBAL'
    const companyDetails = includeGst
      ? `<div class="company-meta">${escapeHtml(GST_COMPANY.tagline)}<br>${escapeHtml(GST_COMPANY.address)}<br>Phone: ${escapeHtml(GST_COMPANY.phone)} · Email: ${escapeHtml(GST_COMPANY.email)}<br>Website: ${escapeHtml(GST_COMPANY.website)} · GSTIN: ${escapeHtml(GST_COMPANY.gstin)}</div>`
      : '<div class="muted">Sales Bill</div>'
    printWindow.document.write(`<!doctype html>
      <html><head><meta charset="utf-8"><title>${escapeHtml(billNumber)}</title>
      <style>
        *{box-sizing:border-box}body{font-family:Arial,Helvetica,sans-serif;color:#1f2937;margin:36px}
        header{display:flex;justify-content:space-between;align-items:center;border-bottom:2px solid #0f766e;padding-bottom:16px}
        .brand{display:flex;align-items:center;gap:12px}.brand img{width:58px;height:58px;object-fit:contain}
        h1{font-size:22px;margin:0;color:#0f3d3a}h2{font-size:24px;margin:26px 0 16px}
        .muted{color:#64748b;font-size:12px}.company-meta{color:#475569;font-size:10px;line-height:1.5;margin-top:4px}.right{text-align:right}.details{display:grid;grid-template-columns:1fr 1fr;gap:8px 24px;margin:20px 0}
        table{width:100%;border-collapse:collapse;margin-top:22px}th,td{padding:10px 8px;border-bottom:1px solid #e2e8f0;text-align:left;font-size:13px}
        th{background:#f1f5f9}.number{text-align:right;white-space:nowrap}.total{font-size:18px;font-weight:bold;text-align:right;margin-top:18px}
        .tax-totals{width:340px;max-width:100%;margin:18px 0 0 auto}.tax-totals>div{display:flex;justify-content:space-between;gap:20px;padding:5px 0;font-size:13px}.tax-totals .grand{border-top:1px solid #cbd5e1;margin-top:6px;padding-top:10px;font-size:18px;font-weight:bold}
        .payments{margin-top:24px;padding-top:12px;border-top:1px solid #e2e8f0}.payments h3{margin:0 0 8px;font-size:16px}.payments table{margin-top:8px}
        footer{margin-top:42px;padding-top:12px;border-top:1px solid #e2e8f0;color:#64748b;font-size:11px}
        @media print{body{margin:18mm}.no-print{display:none}}
      </style></head><body>
      <header><div class="brand"><img src="/spag-global-logo.png" alt="SPAGGLOBAL logo"><div><h1>${escapeHtml(companyHeading)}</h1>${companyDetails}</div></div><div class="right"><strong>${escapeHtml(billNumber)}</strong><div class="muted">${escapeHtml(billDate)}</div></div></header>
      <h2>${includeGst ? 'GST TAX INVOICE' : 'Sale Bill'}</h2>
      <div class="details">
        <div><span class="muted">Customer</span><br><strong>${escapeHtml(sale.customer_name)}</strong></div>
        <div><span class="muted">Mobile</span><br><strong>${escapeHtml(sale.customer_mobile)}</strong></div>
        <div><span class="muted">Business type</span><br><strong>${escapeHtml(String(sale.business_type || '').toUpperCase())}</strong></div>
        <div><span class="muted">Sale status</span><br><strong>${escapeHtml(sale.status)}</strong></div>
      </div>
      <table><thead><tr><th>Product</th><th class="number">Qty</th><th class="number">Unit price</th><th class="number">${includeGst ? 'Taxable amount' : 'Amount'}</th></tr></thead><tbody>${rows}</tbody></table>
      ${totalSection}
      ${paymentDetails}
      ${includeGst ? sale.payment_plan === 'emi'
        ? '<p class="muted">GST is included in the EMI sale total. Payments already received were preserved and remaining installments were recalculated.</p>'
        : '<p class="muted">GST is added to this bill only. Recorded sale and payment amounts remain unchanged.</p>' : ''}
      <footer>Generated from SPAGGLOBAL Sales. Keep this bill for your records.</footer>
      <button class="no-print" onclick="window.print()">Print / Save as PDF</button>
      <script>window.addEventListener('load',function(){setTimeout(function(){window.print()},250)})</script>
      </body></html>`)
    printWindow.document.close()
  }

  async function selectGstBill() {
    if (!billSale || savingBill) return
    if (billSale.payment_plan !== 'emi' || Number(billSale.gst_rate) > 0) {
      setBillType('gst')
      return
    }

    const gstAmount = calculateGst(billSale.total_amount)
    if (!window.confirm(
      `Add ${currency(gstAmount)} GST to this sale and redistribute the outstanding EMI balance? Payments already received will be preserved.`
    )) return

    const saleId = billSale.id
    setSavingBill(true)
    const { error: gstError } = await supabase.rpc('apply_customer_sale_gst', {
      p_sale_id: saleId,
    })
    if (gstError) {
      setSavingBill(false)
      return setToast({ message: `Could not apply GST to the EMI account: ${gstError.message}`, type: 'error' })
    }

    const refreshedSales = await load()
    const refreshedSale = refreshedSales.find(sale => sale.id === saleId)
    setSavingBill(false)
    if (!refreshedSale) {
      setBillSale(null)
      return setToast({ message: 'GST was applied, but the updated sale could not be loaded. Reload sales to view the new EMI balance.', type: 'error' })
    }
    setBillSale(refreshedSale)
    setBillType('gst')
    setToast({ message: 'GST added to the EMI total. Existing payments were preserved and remaining installments were recalculated.' })
  }

  function printSelectedBill() {
    if (!billSale || savingBill) return
    printSaleBill(billSale, billType)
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

  function openEditSale(sale) {
    const item = sale.items[0]
    if (!item) return
    setEditModal(sale)
    setEditForm({
      customer_name: sale.customer_name || '',
      customer_mobile: sale.customer_mobile || '',
      product_id: item.product_id,
      quantity: item.quantity,
      selling_price: item.selling_price,
    })
  }

  async function saveSaleEdit(event) {
    event.preventDefault()
    if (!editModal || !editForm || savingEdit) return
    const quantity = Number(editForm.quantity)
    const sellingPrice = Number(editForm.selling_price)
    const oldItem = editModal.items[0]
    const selectedProduct = products.find(product => product.id === editForm.product_id)
    if (!editForm.customer_name.trim() || !editForm.customer_mobile.trim()) {
      return setToast({ message: 'Customer name and mobile are required.', type: 'warning' })
    }
    if (!selectedProduct) return setToast({ message: 'Select an active vendor product.', type: 'warning' })
    if (!Number.isInteger(quantity) || quantity < 1) {
      return setToast({ message: 'Enter a valid sale quantity.', type: 'warning' })
    }
    if (!Number.isFinite(sellingPrice) || sellingPrice < 0) {
      return setToast({ message: 'Enter a valid non-negative selling price.', type: 'warning' })
    }
    const availableStock = editForm.product_id === oldItem.product_id
      ? selectedProduct.stock_quantity + Number(oldItem.quantity)
      : selectedProduct.stock_quantity
    if (quantity > availableStock) {
      return setToast({ message: `Quantity exceeds available stock (${availableStock}).`, type: 'warning' })
    }
    if (editModal.payment_plan === 'emi' && sellingPrice * quantity < editModal.paid_amount) {
      return setToast({ message: `Sale total cannot be below the paid amount (${currency(editModal.paid_amount)}).`, type: 'warning' })
    }

    setSavingEdit(true)
    const { error: editError } = await supabase.rpc('edit_vendor_sale', {
      p_sale_id: editModal.id,
      p_customer_name: editForm.customer_name.trim(),
      p_customer_mobile: editForm.customer_mobile.trim(),
      p_product_id: editForm.product_id,
      p_quantity: quantity,
      p_selling_price: sellingPrice,
    })
    setSavingEdit(false)
    if (editError) return setToast({ message: `Could not edit sale: ${editError.message}`, type: 'error' })
    setEditModal(null)
    setEditForm(null)
    setToast({ message: 'Sale updated and stock adjusted.' })
    await load()
  }

  const productNames = new Map(products.map(product => [product.id, product.name]))

  return (
    <div>
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
        <div>
          <h1 className="page-title mb-1">Sales</h1>
          <p className="text-sm text-gray-500">Create sales from your vendor catalog. Click a customer name to view sale status and actions.</p>
        </div>
        {canManage && <button className="btn-primary rounded-lg px-4 py-2 text-sm" disabled={products.length === 0} onClick={openSaleModal}>+ Add Sale</button>}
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
            <table className="w-full text-xs min-w-[1180px]">
              <thead><tr className="bg-slate-50 text-left"><th className="th">Invoice / Sale ID</th><th className="th">Date</th><th className="th">Customer</th><th className="th">Mobile</th><th className="th">Product</th><th className="th">Vendor</th><th className="th">Qty</th><th className="th">Purchase Price</th><th className="th">Selling Price</th><th className="th">Total</th><th className="th">Profit</th></tr></thead>
              <tbody>{filteredSales.map(sale => (
                <Fragment key={sale.id}>
                  {sale.items.map(item => {
                    const profit = (Number(item.selling_price) - Number(item.purchase_price)) * item.quantity
                    const isExpanded = expandedSaleId === sale.id
                    return <tr key={`${sale.id}-${item.id}`} className={`border-t border-gray-100 hover:bg-gray-50 ${sale.status === 'cancelled' ? 'opacity-60' : ''}`}>
                      <td className="td font-mono">{sale.id.slice(0, 8).toUpperCase()}</td>
                      <td className="td whitespace-nowrap">{fmt12(sale.created_at)}</td>
                      <td className="td">
                        <button
                          type="button"
                          className="flex items-center gap-1 text-left font-medium text-blue-700 hover:underline"
                          aria-expanded={isExpanded}
                          aria-controls={`sale-actions-${sale.id}`}
                          onClick={() => setExpandedSaleId(current => current === sale.id ? null : sale.id)}
                        >
                          <span aria-hidden="true">{isExpanded ? '▾' : '▸'}</span>{sale.customer_name}
                        </button>
                      </td>
                      <td className="td">{sale.customer_mobile}</td>
                      <td className="td">{item.product_name}</td>
                      <td className="td">{item.vendor_name}</td>
                      <td className="td">{item.quantity}</td>
                      <td className="td">{currency(item.purchase_price)}</td>
                      <td className="td">{currency(item.selling_price)}</td>
                      <td className="td font-medium">{currency(item.total_amount)}</td>
                      <td className={`td font-medium ${profit < 0 ? 'text-red-700' : 'text-green-700'}`}>{currency(profit)}</td>
                    </tr>
                  })}
                  {expandedSaleId === sale.id && (
                    <tr id={`sale-actions-${sale.id}`} className="border-t border-blue-100 bg-blue-50/60">
                      <td colSpan={11} className="px-4 py-3">
                        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <span className={`badge ${sale.status === 'completed' ? 'badge-ok' : 'badge-gray'}`}>Sale: {sale.status}</span>
                            <span className="badge badge-gray">Payment: {sale.payment_status || 'untracked'}</span>
                            <span className="text-gray-600">{sale.payment_plan === 'emi' ? `${sale.installment_count} installments` : 'Full payment'}</span>
                            {sale.customer_id && <button type="button" className="text-blue-700 hover:underline" onClick={() => navigate(`/customers?customerId=${encodeURIComponent(sale.customer_id)}&businessType=${encodeURIComponent(sale.business_type)}`)}>Customer profile</button>}
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <button type="button" className="btn btn-sm" onClick={() => { setBillSale(sale); setBillType(Number(sale.gst_rate) > 0 ? 'gst' : 'normal') }}>Bill</button>
                            {canManage && sale.status === 'completed' && !Number(sale.gst_rate) && <button type="button" className="btn btn-sm" onClick={() => openEditSale(sale)}>Edit</button>}
                            {canManage && sale.payment_plan === 'emi' && <button type="button" className="btn btn-sm" onClick={() => openPaymentModal(sale)}>Payments</button>}
                            {canManage && sale.status === 'completed' && <button type="button" className="btn btn-sm text-red-600" onClick={() => void cancelSale(sale)}>Cancel</button>}
                            <button type="button" className="btn btn-sm" onClick={() => setExpandedSaleId(null)}>Close</button>
                          </div>
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}</tbody>
            </table>
          </div>
        </div>
      )}

      {saleModal && <Modal title="Add Sale" onClose={closeSaleModal} size="lg">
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
              <div className="rounded-lg border border-gray-100 p-3">
                {!saleProductGroup ? (
                  <>
                    <p className="mb-2 text-sm font-medium text-slate-700">1. Choose a product category</p>
                    <div className="grid gap-2 sm:grid-cols-2">
                      {saleProductCategoryGroups.map(group => {
                        const count = group.isCombo
                          ? purifierModels.length
                          : products.filter(product => group.categories.includes(product.category)).length
                        return <button key={group.name} type="button" className="rounded-lg border border-gray-200 px-3 py-2 text-left hover:border-brand hover:bg-teal-50" onClick={() => {
                          setSaleProductGroup(group.name)
                          setSaleProductCategory('')
                          setSalePurifierModelId('')
                        }}>
                          <span className="block text-sm font-medium">{group.name}</span>
                          <span className="text-xs text-gray-500">{count} {group.isCombo ? 'purifier models' : 'products'}</span>
                        </button>
                      })}
                    </div>
                  </>
                ) : (
                  <>
                    <div className="mb-2 flex flex-wrap items-center gap-2">
                      <button type="button" className="btn btn-sm" onClick={() => {
                        if (saleProductCategory || salePurifierModelId) {
                          setSaleProductCategory('')
                          setSalePurifierModelId('')
                          setSaleProductSearch('')
                        } else {
                          setSaleProductGroup('')
                        }
                      }}>← Back</button>
                      <span className="text-sm text-gray-500">{saleProductGroup}</span>
                      {saleProductCategory && <><span className="text-gray-300">/</span><span className="text-sm font-medium">{saleProductCategory}</span></>}
                      {salePurifierModel && <><span className="text-gray-300">/</span><span className="text-sm font-medium">{salePurifierModel.name}</span></>}
                    </div>

                    {!saleProductCategory && !salePurifierModelId && !saleProductGroupDetails?.isCombo ? (
                      <div className="grid gap-2 sm:grid-cols-2">
                        {(saleProductGroupDetails?.categories || []).map(category => {
                          const count = products.filter(product => product.category === category).length
                          return <button key={category} type="button" className="rounded-lg border border-gray-200 px-3 py-2 text-left hover:border-brand hover:bg-teal-50" onClick={() => setSaleProductCategory(category)}>
                            <span className="block text-sm font-medium">{category}</span>
                            <span className="text-xs text-gray-500">{count} products</span>
                          </button>
                        })}
                      </div>
                    ) : saleProductGroupDetails?.isCombo && !salePurifierModelId ? (
                      <div className="grid gap-2 sm:grid-cols-2">
                        {purifierModels.map(model => <button key={model.id} type="button" className="rounded-lg border border-gray-200 px-3 py-2 text-left hover:border-brand hover:bg-teal-50" onClick={() => setSalePurifierModelId(model.id)}>
                          <span className="block text-sm font-medium">{model.name}</span>
                          <span className="text-xs text-gray-500">{model.model}</span>
                        </button>)}
                        {purifierModels.length === 0 && <p className="col-span-full py-3 text-center text-sm text-gray-500">No purifier models are available.</p>}
                      </div>
                    ) : (
                      <div className="space-y-2">
                        <input className="input text-sm" placeholder="Search products in this category…" value={saleProductSearch} onChange={event => setSaleProductSearch(event.target.value)} />
                        {productsForSaleSelection.length === 0 ? (
                          <p className="py-3 text-center text-sm text-gray-500">No products match this category and search.</p>
                        ) : <div className="max-h-48 space-y-2 overflow-y-auto">
                          {productsForSaleSelection.map(product => <button key={product.id} type="button" disabled={Number(product.stock_quantity) < 1} className={`w-full rounded-lg border p-3 text-left ${saleForm.product_id === product.id ? 'border-teal-600 bg-teal-50' : 'border-gray-200'} disabled:cursor-not-allowed disabled:opacity-50`} onClick={() => chooseProduct(product.id)}>
                            <span className="flex items-start justify-between gap-2">
                              <span>
                                <span className="block text-sm font-medium">{product.name}</span>
                                <span className="block text-xs text-gray-500">{vendorNames.get(product.vendor_id) || 'Vendor'} · {product.stock_quantity} in stock</span>
                              </span>
                              <span className="whitespace-nowrap text-sm font-medium text-green-700">{currency(product.min_selling_price)}+</span>
                            </span>
                          </button>)}
                        </div>}
                      </div>
                    )}
                  </>
                )}
              </div>
              {selectedProduct && <div className="rounded-lg bg-teal-50 px-3 py-2 text-sm"><span className="text-gray-600">Selected product:</span> <strong>{selectedProduct.name}</strong></div>}
              {selectedProduct && <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 rounded-lg bg-gray-50 p-3 text-sm">
                <div><div className="text-xs text-gray-500">Available Quantity</div><div className="font-medium">{selectedProduct.stock_quantity}</div></div>
                <div><div className="text-xs text-gray-500">Minimum Sale Price</div><div className="font-medium">{currency(selectedProduct.min_selling_price)}</div></div>
                <div><div className="text-xs text-gray-500">Maximum Sale Price</div><div className="font-medium">{currency(selectedProduct.max_selling_price)}</div></div>
              </div>}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div><label className="label">Sale Quantity *</label><input required type="number" min="1" step="1" className="input" value={saleForm.quantity} onChange={event => setSaleForm({ ...saleForm, quantity: event.target.value })} />{stockInvalid && <p className="mt-1 text-xs text-red-600">Quantity exceeds the available stock of {selectedProduct.stock_quantity}.</p>}</div>
                <div><label className="label">Sale Price *</label><input required type="number" min={selectedProduct?.min_selling_price ?? 0} step="0.01" className="input" value={saleForm.selling_price} onChange={event => setSaleForm({ ...saleForm, selling_price: event.target.value })} />{priceInvalid && selectedProduct && <p className="mt-1 text-xs text-red-600">Sale price must be at least {currency(selectedProduct.min_selling_price)}. There is no maximum limit.</p>}</div>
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
                <div><label className="label">Number of installments</label><div className="input bg-gray-50">{EMI_INSTALLMENT_COUNT} total monthly installments</div></div>
                {Number.isFinite(initialPayment) && remainingInstallments > 0 && <p className="sm:col-span-2 text-xs text-gray-500">Approximate monthly installment: {currency((total - initialPayment) / remainingInstallments)}. Final installment is adjusted for rounding.</p>}
                {initialPayment > 0 && <div className="sm:col-span-2"><label className="label">Advance payment date *</label><input required type="date" className="input" value={saleForm.payment_date} onChange={event => setSaleForm({ ...saleForm, payment_date: event.target.value })} /><p className="mt-1 text-xs text-gray-500">The advance counts as installment 1. The next installment is due {addMonthsToDate(saleForm.payment_date, 1)}; the remaining installments are monthly.</p></div>}
                {initialPayment <= 0 && <p className="sm:col-span-2 text-xs text-gray-500">The first installment is due {addMonthsToDate(todayDate(), 1)}. The remaining installments are monthly.</p>}
                {emiInvalid && <p className="sm:col-span-2 text-xs text-red-600">Enter a valid advance amount below the sale total and a payment date when paying an advance.</p>}
              </>}
            </div>
          </section>
          <ModalFooter><button type="button" className="btn" onClick={closeSaleModal}>Cancel</button><button disabled={savingSale || !selectedProduct || Boolean(priceInvalid) || Boolean(stockInvalid) || Boolean(emiInvalid)} className="btn-primary rounded-lg px-4 py-1.5 text-sm disabled:opacity-50">{savingSale ? 'Completing…' : 'Complete Sale'}</button></ModalFooter>
        </form>
      </Modal>}
      {editModal && editForm && <Modal title={`Edit Sale · ${editModal.id.slice(0, 8).toUpperCase()}`} onClose={() => { setEditModal(null); setEditForm(null) }} size="lg">
        <form onSubmit={saveSaleEdit} className="space-y-4">
          <section>
            <h3 className="text-sm font-semibold text-slate-700 mb-2">Customer information</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div><label className="label">Customer Name *</label><input required className="input" value={editForm.customer_name} onChange={event => setEditForm(form => ({ ...form, customer_name: event.target.value }))} /></div>
              <div><label className="label">Customer Mobile Number *</label><input required type="tel" className="input" value={editForm.customer_mobile} onChange={event => setEditForm(form => ({ ...form, customer_mobile: event.target.value }))} /></div>
            </div>
          </section>
          <section>
            <h3 className="text-sm font-semibold text-slate-700 mb-2">Sale information</h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-1"><label className="label">Product *</label><select required className="input" value={editForm.product_id} onChange={event => setEditForm(form => ({ ...form, product_id: event.target.value }))}>
                {!products.some(product => product.id === editModal.items[0].product_id) && <option value={editModal.items[0].product_id}>{editModal.items[0].product_name} (current)</option>}
                {products.map(product => <option key={product.id} value={product.id}>{product.name} ({product.stock_quantity} in stock)</option>)}
              </select></div>
              <div><label className="label">Quantity *</label><input required type="number" min="1" step="1" className="input" value={editForm.quantity} onChange={event => setEditForm(form => ({ ...form, quantity: event.target.value }))} /></div>
              <div><label className="label">Selling Price per Unit *</label><input required type="number" min="0" step="0.01" className="input" value={editForm.selling_price} onChange={event => setEditForm(form => ({ ...form, selling_price: event.target.value }))} /></div>
            </div>
            <div className="mt-3 flex justify-between rounded-lg bg-blue-50 px-3 py-2 text-sm"><span className="text-blue-800">New Total Amount</span><strong className="text-blue-900">{currency(Number(editForm.selling_price || 0) * Number(editForm.quantity || 0))}</strong></div>
          </section>
          {editModal.payment_plan === 'emi' && <div className="rounded-lg bg-amber-50 p-3 text-xs text-amber-800">Changing this EMI sale updates its balance and installment schedule. The total cannot be lower than the amount already paid.</div>}
          <ModalFooter>
            <button type="button" className="btn" onClick={() => { setEditModal(null); setEditForm(null) }}>Cancel</button>
            <button type="submit" disabled={savingEdit} className="btn-primary rounded-lg px-4 py-1.5 text-sm disabled:opacity-50">{savingEdit ? 'Saving…' : 'Save Changes'}</button>
          </ModalFooter>
        </form>
      </Modal>}
      {billSale && <Modal title={billType === 'gst' ? 'GST bill' : 'Sales bill'} onClose={() => setBillSale(null)} size="lg">
        <div className="space-y-4">
          <section className="rounded-lg border border-gray-100 p-3">
            <h3 className="text-sm font-semibold text-slate-700 mb-2">Choose bill type</h3>
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={savingBill || billHasSavedGst} className={billType === 'normal' ? 'btn-primary rounded-lg px-3 py-1.5 text-sm disabled:opacity-50' : 'btn'} onClick={() => setBillType('normal')}>Normal bill</button>
              <button type="button" disabled={savingBill || billType === 'gst'} className={billType === 'gst' ? 'btn-primary rounded-lg px-3 py-1.5 text-sm disabled:opacity-50' : 'btn'} onClick={() => void selectGstBill()}>{savingBill ? 'Updating EMI…' : `GST bill (${GST_RATE}%)`}</button>
            </div>
          </section>
          {billType === 'gst' && <section className="rounded-lg bg-teal-50 p-3 text-sm">
            <h3 className="font-semibold text-slate-800">{GST_COMPANY.name}</h3>
            <p className="text-xs text-gray-600">{GST_COMPANY.tagline} · {GST_COMPANY.address}</p>
            <p className="text-xs text-gray-600">Phone: {GST_COMPANY.phone} · Email: {GST_COMPANY.email} · {GST_COMPANY.website}</p>
            <p className="text-xs text-gray-600">GSTIN: {GST_COMPANY.gstin}</p>
          </section>}
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 border-b border-gray-100 pb-4">
            <div className="flex items-center gap-3"><img src="/spag-global-logo.png" alt="SPAGGLOBAL logo" className="h-14 w-14 object-contain" /><div><h2 className="text-lg font-bold text-slate-800">{billType === 'gst' ? GST_COMPANY.name : 'SPAGGLOBAL'}</h2><p className="text-sm text-gray-500">{billType === 'gst' ? 'GST TAX INVOICE' : 'Sales bill'}</p></div></div>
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
              <tfoot>
                {billType === 'gst' && <>
                  <tr className="border-t"><td className="td text-right" colSpan="3">Taxable amount</td><td className="td">{currency(billSubtotal)}</td></tr>
                  <tr><td className="td text-right" colSpan="3">GST ({GST_RATE}%)</td><td className="td">{currency(billGstAmount)}</td></tr>
                </>}
                <tr className="border-t bg-blue-50"><td className="td font-semibold text-right" colSpan="3">{billType === 'gst' ? 'Total including GST' : 'Total'}</td><td className="td font-bold">{currency(billType === 'gst' ? billGrandTotal : billSubtotal)}</td></tr>
              </tfoot>
            </table>
          </div>
          {billSale.payment_plan === 'emi' ? <section className="rounded-lg border border-teal-100 bg-teal-50/50 p-3 text-sm">
            <h3 className="font-semibold text-slate-800 mb-2">Customer EMI details</h3>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <div><p className="text-xs text-gray-500">{billType === 'gst' ? `Sale total (${billHasSavedGst ? 'incl.' : 'excl.'} GST)` : 'Total'}</p><p className="font-medium">{currency(billSale.total_amount)}</p></div>
              <div><p className="text-xs text-gray-500">Paid</p><p className="font-medium">{currency(billSale.paid_amount)}</p></div>
              <div><p className="text-xs text-gray-500">Balance</p><p className="font-medium">{currency(Math.max(0, Number(billSale.total_amount) - Number(billSale.paid_amount)))}</p></div>
              <div><p className="text-xs text-gray-500">Payment status</p><p className="font-medium capitalize">{billSale.payment_status}</p></div>
            </div>
            <p className="mt-2 text-xs text-gray-600">{billSale.installment_count} installments · {billSale.payment_frequency}{billSale.payment_frequency === 'custom' ? ` every ${billSale.custom_interval_days} days` : ''}</p>
            <div className="overflow-x-auto mt-2"><table className="w-full text-xs min-w-[440px]"><thead><tr className="text-left"><th className="py-2">Installment</th><th className="py-2">Due date</th><th className="py-2">Amount</th><th className="py-2">Paid</th><th className="py-2">Status</th></tr></thead><tbody>{billSale.payment_schedules.map(schedule => <tr key={schedule.id} className="border-t border-gray-200"><td className="py-2">{schedule.installment_number === 0 ? 'Advance' : `${schedule.installment_number}${schedule.installment_number === 1 && Number(billSale.initial_payment_amount) > 0 ? ' (Advance)' : ''}`}</td><td className="py-2">{schedule.due_date}</td><td className="py-2">{currency(schedule.amount)}</td><td className="py-2">{currency(schedule.paid_amount)}</td><td className="py-2 capitalize">{schedule.payment_status}</td></tr>)}</tbody></table></div>
          </section> : <section className="rounded-lg bg-gray-50 p-3 text-sm">
            <h3 className="font-semibold text-slate-800">Payment details</h3>
            <p className="text-gray-600">{billSale.payment_plan === 'full' ? 'Full payment' : 'Payment terms not recorded'} · Status: {billSale.payment_status === 'refunded' ? `Refunded (${currency(billSale.refunded_amount)})` : billSale.payment_status || 'not recorded'}</p>
            <p className="text-xs text-gray-500">{billType === 'gst' ? `Sale total (${billHasSavedGst ? 'incl.' : 'excl.'} GST)` : 'Total'} {currency(billSale.total_amount)} · Paid {currency(billSale.paid_amount)}</p>
          </section>}
          {billType === 'gst' && <p className="text-xs text-gray-500">{billSale.payment_plan === 'emi'
            ? billHasSavedGst
              ? '18% GST is included in the EMI total. Paid amounts are preserved and unpaid installments have been recalculated.'
              : 'Printing this GST bill will add 18% to the EMI total and recalculate unpaid installments. Amounts already paid will be preserved.'
            : '18% GST is added to this bill only. Recorded sale and payment amounts remain unchanged.'}</p>}
          <ModalFooter><button type="button" disabled={savingBill} className="btn disabled:opacity-50" onClick={() => setBillSale(null)}>Close</button><button type="button" disabled={savingBill} className="btn-primary rounded-lg px-4 py-1.5 text-sm disabled:opacity-50" onClick={printSelectedBill}>Print / Download {billType === 'gst' ? 'GST' : 'normal'} bill</button></ModalFooter>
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
                  return <tr key={schedule.id} className="border-t border-gray-100"><td className="td">{schedule.installment_number === 0 ? 'Advance' : `${schedule.installment_number}${schedule.installment_number === 1 && Number(paymentModal.initial_payment_amount) > 0 ? ' (Advance)' : ''}`}</td><td className="td">{schedule.due_date}</td><td className="td">{currency(schedule.amount)}</td><td className="td">{currency(schedule.paid_amount)}</td><td className="td">{currency(balance)}</td><td className="td capitalize">{schedule.payment_status}</td><td className="td">{canCollect && <button className="btn btn-sm" onClick={() => chooseSchedule(schedule)}>Record payment</button>}</td></tr>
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
