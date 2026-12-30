import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { fmt12, fmtD } from '../lib/utils'
import { findVendorProductCategoryGroup, getVendorProductCategoryGroups } from '../lib/vendorProductCategories'
import Modal, { ModalFooter } from '../components/Modal'
import Toast from '../components/Toast'

const money = value => `₹${Number(value || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const emptyVendor = { name: '', registration_date: '', contact_number: '', address: '', gst_number: '', notes: '' }
const emptyProduct = {
  vendor_id: '', name: '', category_group: '', category: '', brand: '', purchase_price: '',
  min_selling_price: '', max_selling_price: '', initial_stock: 0, image_url: '', description: '',
  adding_brand: false,
}
const ADD_BRAND_OPTION = 'add'
const todayDate = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10)
const newStockForm = (quantity = 1, purchasePrice = '', note = '') => ({
  quantity,
  purchase_price: purchasePrice,
  note,
  payment_plan: 'full_paid',
  payment_method: 'cash',
  down_payment: 0,
  payment_date: todayDate(),
  payment_reference: '',
  payment_notes: '',
  installment_count: 3,
  first_due_date: todayDate(),
  payment_frequency: 'monthly',
  custom_interval_days: 30,
  cheque_number: '',
  bank_name: '',
  cheque_date: todayDate(),
  cheque_amount: '',
})

function compressImage(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new Error('Could not read the selected image.'))
    reader.onload = () => {
      const image = new Image()
      image.onerror = () => reject(new Error('The selected file is not a valid image.'))
      image.onload = () => {
        const scale = Math.min(1, 640 / Math.max(image.width, image.height))
        const canvas = document.createElement('canvas')
        canvas.width = Math.max(1, Math.round(image.width * scale))
        canvas.height = Math.max(1, Math.round(image.height * scale))
        canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height)
        resolve(canvas.toDataURL('image/jpeg', 0.72))
      }
      image.src = reader.result
    }
    reader.readAsDataURL(file)
  })
}

export default function Vendors({ productsOnly = false }) {
  const { user } = useAuth()
  const navigate = useNavigate()
  const [vendors, setVendors] = useState([])
  const [products, setProducts] = useState([])
  const [purifierModels, setPurifierModels] = useState([])
  const [purchases, setPurchases] = useState([])
  const [paymentSchedules, setPaymentSchedules] = useState([])
  const [paymentTransactions, setPaymentTransactions] = useState([])
  const [vendorCheques, setVendorCheques] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [vendorFilter, setVendorFilter] = useState('all')
  const [selectedProductGroup, setSelectedProductGroup] = useState('')
  const [selectedProductCategory, setSelectedProductCategory] = useState('')
  const [selectedPurifierModelId, setSelectedPurifierModelId] = useState('')
  const [vendorModal, setVendorModal] = useState(null)
  const [vendorForm, setVendorForm] = useState(emptyVendor)
  const [productModal, setProductModal] = useState(null)
  const [productForm, setProductForm] = useState(emptyProduct)
  const [stockModal, setStockModal] = useState(null)
  const [stockForm, setStockForm] = useState(() => newStockForm())
  const [savingStock, setSavingStock] = useState(false)
  const stockSubmitting = useRef(false)
  const [historyModal, setHistoryModal] = useState(null)
  const [history, setHistory] = useState([])
  const [paymentRecords, setPaymentRecords] = useState([])
  const [historyLoading, setHistoryLoading] = useState(false)
  const [toast, setToast] = useState(null)
  const canManage = ['admin', 'manager'].includes(user.role)

  async function load() {
    setLoading(true)
    setError('')
    const [vendorResponse, productResponse, purchaseResponse, scheduleResponse, transactionResponse, chequeResponse, purifierModelResponse] = await Promise.all([
      supabase.from('vendors').select('*').order('name'),
      supabase.from('vendor_products').select('*').order('name'),
      supabase.from('vendor_stock_movements').select('*').eq('movement_type', 'purchase'),
      supabase.from('vendor_purchase_payments').select('*'),
      supabase.from('vendor_purchase_payment_transactions').select('*'),
      supabase.from('vendor_cheques').select('*'),
      supabase.from('products').select('id,name,model').eq('category', 'Purifier').order('name'),
    ])
    const failedResponse = [vendorResponse, productResponse, purchaseResponse, scheduleResponse, transactionResponse, chequeResponse, purifierModelResponse]
      .find(response => response.error)
    if (failedResponse) {
      setError(failedResponse.error.message || 'Unable to load vendor data.')
      setVendors([])
      setProducts([])
      setPurifierModels([])
      setPurchases([])
      setPaymentSchedules([])
      setPaymentTransactions([])
      setVendorCheques([])
    } else {
      setVendors(vendorResponse.data || [])
      setProducts(productResponse.data || [])
      setPurifierModels(purifierModelResponse.data || [])
      setPurchases(purchaseResponse.data || [])
      setPaymentSchedules(scheduleResponse.data || [])
      setPaymentTransactions(transactionResponse.data || [])
      setVendorCheques(chequeResponse.data || [])
    }
    setLoading(false)
  }

  useEffect(() => { void load() }, [productsOnly])

  const vendorNames = useMemo(() => new Map(vendors.map(vendor => [vendor.id, vendor.name])), [vendors])
  const latestPurchaseDates = useMemo(() => {
    const dates = new Map()
    purchases.forEach(purchase => {
      const current = dates.get(purchase.vendor_id)
      if (!current || new Date(purchase.created_at) > new Date(current)) {
        dates.set(purchase.vendor_id, purchase.created_at)
      }
    })
    return dates
  }, [purchases])
  const latestProductPurchaseDates = useMemo(() => {
    const dates = new Map()
    purchases.forEach(purchase => {
      const current = dates.get(purchase.product_id)
      if (!current || new Date(purchase.created_at) > new Date(current)) {
        dates.set(purchase.product_id, purchase.created_at)
      }
    })
    return dates
  }, [purchases])
  const vendorPaymentSummary = useMemo(() => new Map(vendors.map(vendor => {
    const rows = purchases.filter(purchase => purchase.vendor_id === vendor.id)
    let total = 0
    let trackedTotal = 0
    let paid = 0
    let hasUntrackedHistory = false
    const nextDueDates = []
    rows.forEach(purchase => {
      const schedules = paymentSchedules.filter(schedule => schedule.purchase_movement_id === purchase.id)
      const isTracked = purchase.purchase_total != null || schedules.length > 0
      const purchaseTotal = Number(purchase.purchase_total ?? (purchase.quantity_change * purchase.unit_purchase_price) ?? 0)
      total += purchaseTotal
      if (isTracked) {
        trackedTotal += purchaseTotal
        paid += paymentTransactions
          .filter(transaction => transaction.purchase_movement_id === purchase.id)
          .reduce((sum, transaction) => sum + (transaction.transaction_type === 'reversal' ? -1 : 1) * Number(transaction.amount), 0)
      } else {
        hasUntrackedHistory = true
      }
      schedules.forEach(schedule => {
        if (schedule.due_date && Number(schedule.amount) > Number(schedule.paid_amount)) nextDueDates.push(schedule.due_date)
      })
      vendorCheques
        .filter(cheque => cheque.purchase_movement_id === purchase.id && cheque.status === 'pending')
        .forEach(cheque => nextDueDates.push(cheque.cheque_date))
    })
    const balance = Math.max(0, Math.round((trackedTotal - paid) * 100) / 100)
    return [vendor.id, {
      total,
      paid: Math.max(0, Math.round(paid * 100) / 100),
      balance,
      hasUntrackedHistory,
      nextDueDate: nextDueDates.sort()[0] || '',
    }]
  })), [vendors, purchases, paymentSchedules, paymentTransactions, vendorCheques])
  const filteredProducts = products.filter(product => {
    const query = search.trim().toLowerCase()
    return (vendorFilter === 'all' || product.vendor_id === vendorFilter)
      && (!query || `${product.name} ${product.category} ${product.brand || ''} ${vendorNames.get(product.vendor_id) || ''}`.toLowerCase().includes(query))
  })
  const productCategoryGroups = useMemo(() => {
    return getVendorProductCategoryGroups(products)
  }, [products])
  const productFormGroup = productCategoryGroups.find(group => group.name === productForm.category_group)
  const productBrands = useMemo(() => [...new Set(products.map(product => product.brand?.trim()).filter(Boolean))]
    .sort((left, right) => left.localeCompare(right)), [products])
  const selectedProductGroupDetails = productCategoryGroups.find(group => group.name === selectedProductGroup)
  const selectedPurifierModel = purifierModels.find(model => model.id === selectedPurifierModelId)
  const selectedCategoryProducts = selectedProductCategory
    ? filteredProducts.filter(product => product.category === selectedProductCategory)
    : selectedPurifierModel
      ? filteredProducts.filter(product => product.category === 'Combo Set'
        && (product.name === selectedPurifierModel.name || product.name === selectedPurifierModel.model))
      : []

  function openVendor(vendor = null) {
    setVendorModal(vendor || {})
    setVendorForm(vendor ? {
      name: vendor.name || '', registration_date: vendor.registration_date || '',
      contact_number: vendor.contact_number || '',
      address: vendor.address || '', gst_number: vendor.gst_number || '', notes: vendor.notes || '',
    } : { ...emptyVendor, registration_date: todayDate() })
  }

  async function saveVendor(event) {
    event.preventDefault()
    const values = {
      name: vendorForm.name.trim(),
      registration_date: vendorForm.registration_date,
      contact_number: vendorForm.contact_number.trim(),
      address: vendorForm.address.trim(),
      gst_number: vendorForm.gst_number.trim(),
      notes: vendorForm.notes.trim(),
    }
    if (!values.name) return setToast({ message: 'Enter a vendor or shop name.', type: 'warning' })
    if (!values.registration_date) return setToast({ message: 'Choose a vendor registration date.', type: 'warning' })
    const response = vendorModal?.id
      ? await supabase.from('vendors').update({ ...values, updated_at: new Date().toISOString() }).eq('id', vendorModal.id)
      : await supabase.from('vendors').insert(values)
    if (response.error) return setToast({ message: `Could not save vendor: ${response.error.message}`, type: 'error' })
    setVendorModal(null)
    setToast({ message: vendorModal.id ? 'Vendor details updated.' : 'Vendor added.' })
    await load()
  }

  function openProduct(product = null, vendorId = '') {
    setProductModal(product || {})
    setProductForm(product ? {
      vendor_id: product.vendor_id,
      name: product.name || '',
      category_group: findVendorProductCategoryGroup(productCategoryGroups, product.category)?.name || '',
      category: product.category || '',
      brand: product.brand || '',
      adding_brand: false,
      purchase_price: product.purchase_price,
      min_selling_price: product.min_selling_price,
      max_selling_price: product.max_selling_price,
      initial_stock: 0,
      image_url: product.image_url || '',
      description: product.description || '',
      is_active: product.is_active,
    } : { ...emptyProduct, vendor_id: vendorId || vendors.find(vendor => vendor.status !== 'archived')?.id || '' })
  }

  function chooseProductCategory(groupName) {
    const group = productCategoryGroups.find(category => category.name === groupName)
    setProductForm(form => ({
      ...form,
      category_group: groupName,
      category: group?.isCombo ? 'Combo Set' : '',
      name: productModal.id && !group?.isCombo && form.category !== 'Combo Set' ? form.name : '',
    }))
  }

  function chooseProductType(category) {
    setProductForm(form => ({ ...form, category, name: productModal.id ? form.name : category }))
  }

  function chooseProductBrand(option) {
    setProductForm(form => ({
      ...form,
      adding_brand: option === ADD_BRAND_OPTION,
      brand: option.startsWith('brand:') ? option.slice('brand:'.length) : '',
    }))
  }

  async function saveProduct(event) {
    event.preventDefault()
    const values = {
      name: productForm.name.trim(),
      category: productForm.category.trim(),
      brand: productForm.brand.trim(),
      purchase_price: Number(productForm.purchase_price),
      min_selling_price: Number(productForm.min_selling_price),
      max_selling_price: Number(productForm.max_selling_price),
    }
    const initialStock = Number(productForm.initial_stock)
    const validPrices = [values.purchase_price, values.min_selling_price, values.max_selling_price]
    if (!productForm.vendor_id || !vendors.some(vendor => vendor.id === productForm.vendor_id && vendor.status !== 'archived')
      || !values.name || !values.category || !productFormGroup || validPrices.some(value => !Number.isFinite(value) || value < 0)
      || (!productModal.id && (!Number.isInteger(initialStock) || initialStock < 0))) {
      return setToast({ message: 'Complete the product details with valid non-negative prices.', type: 'warning' })
    }
    if (productForm.adding_brand && !values.brand) {
      return setToast({ message: 'Enter the new brand name.', type: 'warning' })
    }
    if (values.min_selling_price > values.max_selling_price) {
      return setToast({ message: 'Minimum allowed selling price cannot exceed the maximum allowed selling price.', type: 'warning' })
    }
    if (productModal.id) {
      const { error: saveError } = await supabase.from('vendor_products').update({
        ...values,
        selling_price: values.min_selling_price,
        vendor_id: productForm.vendor_id,
        image_url: productForm.image_url || null,
        description: productForm.description.trim(),
        is_active: productForm.is_active !== false,
        updated_at: new Date().toISOString(),
      }).eq('id', productModal.id)
      if (saveError) return setToast({ message: `Could not save product: ${saveError.message}`, type: 'error' })
    } else {
      const { data: productId, error: saveError } = await supabase.rpc('create_vendor_catalog_product', {
        p_vendor_id: productForm.vendor_id,
        p_name: values.name,
        p_category: values.category,
        p_brand: values.brand,
        p_purchase_price: values.purchase_price,
        p_min_selling_price: values.min_selling_price,
        p_max_selling_price: values.max_selling_price,
        p_image_url: productForm.image_url || null,
        p_description: productForm.description.trim(),
      })
      if (saveError) return setToast({ message: `Could not add product: ${saveError.message}`, type: 'error' })
      setProductModal(null)
      await load()
      setToast({ message: 'Product added and available in Sales.' })
      if (initialStock > 0) {
        const { data: createdProduct, error: productError } = await supabase
          .from('vendor_products').select('*').eq('id', productId).single()
        if (productError) {
          setToast({ message: `Product was added, but its opening stock form could not load: ${productError.message}`, type: 'error' })
        } else {
          setStockModal(createdProduct)
          setStockForm(newStockForm(initialStock, values.purchase_price, 'Opening stock purchase'))
        }
      }
      return
    }
    setProductModal(null)
    setToast({ message: 'Product updated.' })
    await load()
  }

  async function deleteProduct(product) {
    if (!window.confirm(`Delete "${product.name}"? Sales history is retained; products already sold cannot be deleted.`)) return
    const { error: deleteError } = await supabase.from('vendor_products').delete().eq('id', product.id)
    if (deleteError) return setToast({ message: `Could not delete product: ${deleteError.message}`, type: 'error' })
    setToast({ message: 'Product deleted.' })
    await load()
  }

  async function deleteVendor(vendor) {
    const confirmed = window.confirm(
      `Delete "${vendor.name}"? Vendors with products or transaction history will be archived instead, preserving all records and preventing new purchases. Only vendors without related records are permanently deleted.`
    )
    if (!confirmed) return
    const { data, error: deleteError } = await supabase.rpc('archive_or_delete_vendor', { p_vendor_id: vendor.id })
    if (deleteError) return setToast({ message: `Could not delete or archive vendor: ${deleteError.message}`, type: 'error' })
    setToast({ message: data === 'archived' ? 'Vendor archived. Historical purchases and sales were preserved.' : 'Vendor permanently deleted.' })
    await load()
  }

  async function receiveStock(event) {
    event.preventDefault()
    if (stockSubmitting.current) return
    const quantity = Number(stockForm.quantity)
    const price = Number(stockForm.purchase_price)
    if (!Number.isInteger(quantity) || quantity < 1 || !Number.isFinite(price) || price < 0) {
      return setToast({ message: 'Enter a stock quantity above zero and a valid purchase price.', type: 'warning' })
    }
    const total = Math.round(quantity * price * 100) / 100
    const downPayment = Number(stockForm.down_payment)
    const installments = Number(stockForm.installment_count)
    const customInterval = Number(stockForm.custom_interval_days)
    if (stockForm.payment_plan === 'full_paid'
      && (!Number.isFinite(downPayment) || downPayment < 0 || downPayment > total
        || (downPayment > 0 && (!stockForm.payment_method || !stockForm.payment_date)))) {
      return setToast({ message: 'Enter a valid payment amount (up to the purchase total), method, and date.', type: 'warning' })
    }
    if (stockForm.payment_plan === 'emi'
      && (!Number.isFinite(downPayment) || downPayment < 0 || downPayment >= total
        || !Number.isInteger(installments) || installments < 1 || installments > 120
        || !stockForm.first_due_date || !stockForm.payment_frequency
        || (stockForm.payment_frequency === 'custom' && (!Number.isInteger(customInterval) || customInterval < 1 || customInterval > 3650))
        || (stockForm.payment_frequency !== 'custom' && !['monthly', 'weekly'].includes(stockForm.payment_frequency))
        || (downPayment > 0 && (!stockForm.payment_method || !stockForm.payment_date)))) {
      return setToast({ message: 'Enter valid EMI terms, advance payment, frequency, and first due date.', type: 'warning' })
    }
    if (stockForm.payment_plan === 'cheque'
      && (!stockForm.cheque_number.trim() || !stockForm.bank_name.trim() || !stockForm.cheque_date
        || !Number.isFinite(Number(stockForm.cheque_amount)) || Number(stockForm.cheque_amount) <= 0
        || Number(stockForm.cheque_amount) > total)) {
      return setToast({ message: 'Enter cheque details and an amount within the purchase total.', type: 'warning' })
    }
    stockSubmitting.current = true
    setSavingStock(true)
    let stockError
    try {
      const response = await supabase.rpc('receive_vendor_stock_with_terms', {
        p_product_id: stockModal.id,
        p_quantity: quantity,
        p_unit_purchase_price: price,
        p_note: stockForm.note.trim(),
        p_payment_plan: stockForm.payment_plan,
        p_initial_payment: stockForm.payment_plan === 'cheque' ? 0 : downPayment,
        p_payment_method: stockForm.payment_plan === 'cheque' || downPayment === 0 ? null : stockForm.payment_method,
        p_payment_date: downPayment > 0 ? stockForm.payment_date : null,
        p_payment_reference: stockForm.payment_reference.trim(),
        p_payment_notes: stockForm.payment_notes.trim(),
        p_installment_count: stockForm.payment_plan === 'emi' ? installments : null,
        p_first_due_date: stockForm.payment_plan === 'emi' ? stockForm.first_due_date : null,
        p_payment_frequency: stockForm.payment_plan === 'emi' ? stockForm.payment_frequency : null,
        p_custom_interval_days: stockForm.payment_plan === 'emi' && stockForm.payment_frequency === 'custom' ? customInterval : null,
        p_cheque_number: stockForm.payment_plan === 'cheque' ? stockForm.cheque_number.trim() : null,
        p_bank_name: stockForm.payment_plan === 'cheque' ? stockForm.bank_name.trim() : null,
        p_cheque_date: stockForm.payment_plan === 'cheque' ? stockForm.cheque_date : null,
        p_cheque_amount: stockForm.payment_plan === 'cheque' ? Number(stockForm.cheque_amount) : null,
      })
      stockError = response.error
    } catch (requestError) {
      stockError = requestError
    } finally {
      stockSubmitting.current = false
      setSavingStock(false)
    }
    if (stockError) return setToast({ message: `Could not add stock: ${stockError.message}`, type: 'error' })
    setStockModal(null)
    setToast({ message: `Purchase recorded (${money(total)}). Stock and payment schedule updated.` })
    await load()
  }

  async function loadHistory(product) {
    setHistoryLoading(true)
    const { data, error: historyError } = await supabase
      .from('vendor_stock_movements')
      .select('*')
      .eq('product_id', product.id)
      .order('created_at', { ascending: false })
    if (historyError) {
      setToast({ message: `Could not load stock history: ${historyError.message}`, type: 'error' })
      setHistory([])
      setPaymentRecords([])
      setHistoryLoading(false)
      return
    }
    const rows = data || []
    setHistory(rows)
    const movementIds = rows.map(row => row.id)
    if (movementIds.length) {
      const { data: paymentRows, error: paymentError } = await supabase
        .from('vendor_purchase_payments')
        .select('*')
        .in('purchase_movement_id', movementIds)
        .order('due_date', { ascending: true })
      if (paymentError) {
        setToast({ message: `Could not load purchase payments: ${paymentError.message}`, type: 'error' })
        setPaymentRecords([])
      } else {
        setPaymentRecords(paymentRows || [])
      }
    } else {
      setPaymentRecords([])
    }
    setHistoryLoading(false)
  }

  async function openHistory(product) {
    setHistoryModal(product)
    setHistory([])
    setPaymentRecords([])
    await loadHistory(product)
  }

  async function updateImage(event) {
    const file = event.target.files?.[0]
    if (!file) return
    try {
      const image_url = await compressImage(file)
      setProductForm(current => ({ ...current, image_url }))
    } catch (imageError) {
      setToast({ message: imageError.message, type: 'error' })
    }
    event.target.value = ''
  }

  const purchaseTotal = Math.round(Number(stockForm.quantity || 0) * Number(stockForm.purchase_price || 0) * 100) / 100
  const downPayment = Number(stockForm.down_payment || 0)
  const installmentCount = Number(stockForm.installment_count || 0)
  const estimatedInstallment = installmentCount > 0
    ? Math.round(((purchaseTotal - downPayment) / installmentCount) * 100) / 100
    : 0
  return (
    <div>
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
        <div>
          <h1 className="page-title mb-1">{productsOnly ? 'Vendor products' : 'Vendors'}</h1>
          <p className="text-sm text-gray-500">{productsOnly ? 'Manage products, prices, and stock.' : 'Manage vendors, contact details, and purchase payments.'}</p>
        </div>
        {canManage && <div className="flex flex-wrap gap-2">
          {productsOnly ? (
            <button className="btn-primary rounded-lg px-4 py-2 text-sm" disabled={!vendors.some(vendor => vendor.status !== 'archived')} onClick={() => openProduct()}>+ Add product</button>
          ) : <>
            <button className="btn" onClick={() => navigate('/vendor-payments')}>Payment dashboard</button>
            <button className="btn-primary rounded-lg px-4 py-2 text-sm" onClick={() => openVendor()}>+ Add vendor</button>
          </>}
        </div>}
      </div>

      {error && <div role="alert" className="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</div>}
      {!productsOnly && <section className="bg-white border border-gray-100 rounded-xl p-4 mb-5">
        <div className="flex items-center justify-between gap-3 mb-3">
          <h2 className="font-semibold text-slate-800">Registered vendors</h2>
          <span className="text-xs text-gray-500">{vendors.length} vendors</span>
        </div>
        {loading ? <p className="py-5 text-sm text-gray-500">Loading vendors…</p> : vendors.length === 0 ? (
          <div className="py-6 text-center text-sm text-gray-500">No vendors yet. Add a vendor to start building your catalog.</div>
        ) : (
          <>
          <div className="overflow-x-auto">
            <table className="w-full text-sm min-w-[1250px]">
              <thead><tr className="bg-gray-50 text-left"><th className="th">Vendor / shop</th><th className="th">Contact</th><th className="th">GST number</th><th className="th">Address</th><th className="th">Latest purchase date</th><th className="th">Purchase total</th><th className="th">Amount paid</th><th className="th">Balance due</th><th className="th">Next due date</th><th className="th">Status</th>{canManage && <th className="th">Actions</th>}</tr></thead>
              <tbody>{vendors.map(vendor => {
                const summary = vendorPaymentSummary.get(vendor.id)
                const hasPurchases = purchases.some(purchase => purchase.vendor_id === vendor.id)
                return <tr key={vendor.id} className="border-t border-gray-100">
                  <td className="td">
                    <div className="font-medium">{vendor.name}</div>
                    <div className="mt-0.5 text-xs text-gray-500">Registered {fmtD(vendor.registration_date || vendor.created_at)}</div>
                  </td>
                  <td className="td">{vendor.contact_number || '—'}</td>
                  <td className="td">{vendor.gst_number || '—'}</td>
                  <td className="td max-w-xs truncate">{vendor.address || '—'}</td>
                  <td className="td">{fmtD(latestPurchaseDates.get(vendor.id))}</td>
                  <td className="td font-medium">{money(summary?.total)}</td>
                  <td className="td text-green-700">{hasPurchases && summary.hasUntrackedHistory ? `${money(summary.paid)}*` : money(summary?.paid)}</td>
                  <td className="td font-medium text-amber-700">{hasPurchases && summary.hasUntrackedHistory ? `${money(summary.balance)}*` : money(summary?.balance)}</td>
                  <td className="td">{summary?.nextDueDate || '—'}</td>
                  <td className="td"><span className={`badge ${vendor.status === 'archived' ? 'badge-gray' : 'badge-ok'}`}>{vendor.status || 'active'}</span></td>
                  {canManage && <td className="td"><div className="flex gap-1">
                    {vendor.status !== 'archived' && <button className="btn btn-sm" title={`Add product for ${vendor.name}`} onClick={() => openProduct(null, vendor.id)}>+ Product</button>}
                    <button className="btn btn-sm" onClick={() => navigate(`/vendors/${vendor.id}`)}>Details</button>
                    <button className="btn btn-sm" onClick={() => openVendor(vendor)}>Edit</button>
                    <button className="btn btn-sm text-red-600" onClick={() => void deleteVendor(vendor)}>Delete</button>
                  </div></td>}
                  </tr>
              })}</tbody>
            </table>
          </div>
          {vendors.some(vendor => vendorPaymentSummary.get(vendor.id)?.hasUntrackedHistory) && <p className="mt-3 text-xs text-gray-500">* Paid and balance totals include purchases with payment tracking; older purchase records without payment details are excluded from these amounts. Purchase total includes all recorded purchases.</p>}
          </>
        )}
      </section>}

      {productsOnly && <>
      <div className="flex flex-col sm:flex-row gap-2 mb-3">
        <input className="input flex-1 text-sm" placeholder="Search products, brands, or vendors…" value={search} onChange={event => setSearch(event.target.value)} />
        <select className="input sm:w-56 text-sm" value={vendorFilter} onChange={event => setVendorFilter(event.target.value)}>
          <option value="all">All vendors</option>
          {vendors.map(vendor => <option key={vendor.id} value={vendor.id}>{vendor.name}</option>)}
        </select>
      </div>

      {loading ? <div className="bg-white rounded-xl p-10 text-center text-sm text-gray-500">Loading products…</div> : (
        <>
          {!selectedProductGroup ? (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {productCategoryGroups.map(group => {
                const count = group.isCombo
                  ? purifierModels.length
                  : filteredProducts.filter(product => group.categories.includes(product.category)).length
                return <button key={group.name} type="button" className="rounded-xl border border-gray-100 bg-white p-5 text-left shadow-sm hover:border-brand hover:shadow" onClick={() => {
                  setSelectedProductGroup(group.name)
                  setSelectedProductCategory('')
                  setSelectedPurifierModelId('')
                }}>
                  <span className="block font-semibold text-slate-800">{group.name}</span>
                  <span className="mt-1 block text-sm text-gray-500">{count} {group.isCombo ? 'purifier models' : 'products'}</span>
                </button>
              })}
            </div>
          ) : (
            <>
              <div className="mb-3 flex flex-wrap items-center gap-2">
                <button type="button" className="btn btn-sm" onClick={() => {
                  if (selectedProductCategory || selectedPurifierModelId) {
                    setSelectedProductCategory('')
                    setSelectedPurifierModelId('')
                  } else {
                    setSelectedProductGroup('')
                  }
                }}>← Back</button>
                <span className="text-sm text-gray-500">{selectedProductGroup}</span>
                {selectedProductCategory && <><span className="text-gray-300">/</span><span className="text-sm font-medium">{selectedProductCategory}</span></>}
                {selectedPurifierModel && <><span className="text-gray-300">/</span><span className="text-sm font-medium">{selectedPurifierModel.name}</span></>}
              </div>

              {!selectedProductCategory && !selectedPurifierModelId && !selectedProductGroupDetails?.isCombo ? (
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                  {(selectedProductGroupDetails?.categories || []).map(category => {
                    const count = filteredProducts.filter(product => product.category === category).length
                    return <button key={category} type="button" className="rounded-xl border border-gray-100 bg-white p-4 text-left shadow-sm hover:border-brand hover:shadow" onClick={() => setSelectedProductCategory(category)}>
                      <span className="block font-medium text-slate-800">{category}</span>
                      <span className="mt-1 block text-sm text-gray-500">{count} products</span>
                    </button>
                  })}
                </div>
              ) : selectedProductGroupDetails?.isCombo && !selectedPurifierModelId ? (
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                  {purifierModels
                    .filter(model => !search.trim()
                      || `${model.name} ${model.model}`.toLowerCase().includes(search.trim().toLowerCase())
                      || filteredProducts.some(product => product.category === 'Combo Set'
                        && (product.name === model.name || product.name === model.model)))
                    .map(model => <button key={model.id} type="button" className="rounded-xl border border-gray-100 bg-white p-4 text-left shadow-sm hover:border-brand hover:shadow" onClick={() => setSelectedPurifierModelId(model.id)}>
                      <span className="block font-medium text-slate-800">{model.name}</span>
                      <span className="mt-1 block text-sm text-gray-500">{model.model}</span>
                    </button>)}
                  {purifierModels.length === 0 && <div className="col-span-full rounded-xl bg-white p-6 text-center text-sm text-gray-500">No purifier models are available. Add purifier models in Product Management first.</div>}
                </div>
              ) : selectedCategoryProducts.length === 0 ? (
                <div className="rounded-xl bg-white p-8 text-center text-sm text-gray-500">No products found in this selection.</div>
              ) : (
                <div className="bg-white border border-gray-100 rounded-xl overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm min-w-[1150px]">
                      <thead><tr className="bg-slate-50 text-left"><th className="th">Product</th><th className="th">Category</th><th className="th">Brand</th><th className="th">Vendor</th><th className="th">Purchase date</th><th className="th">Purchase price</th><th className="th">Allowed selling price range</th><th className="th">Stock</th><th className="th">Status</th><th className="th">Actions</th></tr></thead>
                      <tbody>{selectedCategoryProducts.map(product => {
                        const archivedVendor = vendors.find(vendor => vendor.id === product.vendor_id)?.status === 'archived'
                        return <tr key={product.id} className="border-t border-gray-100 hover:bg-gray-50">
                          <td className="td"><div className="flex items-center gap-2 min-w-40">{product.image_url && <img src={product.image_url} alt="" className="w-9 h-9 rounded object-cover" />}<span className="font-medium">{product.name}</span></div></td>
                          <td className="td">{product.category}</td>
                          <td className="td">{product.brand || '—'}</td>
                          <td className="td">{vendorNames.get(product.vendor_id) || '—'}</td>
                          <td className="td">{fmtD(latestProductPurchaseDates.get(product.id))}</td>
                          <td className="td text-green-700">{money(product.purchase_price)}</td>
                          <td className="td">{money(product.min_selling_price)} – {money(product.max_selling_price)}</td>
                          <td className="td font-semibold">{product.stock_quantity}</td>
                          <td className="td"><span className={`badge ${product.is_active ? 'badge-ok' : 'badge-gray'}`}>{product.is_active ? 'Active' : 'Inactive'}</span></td>
                          <td className="td"><div className="flex gap-1">
                            {canManage && product.is_active && !archivedVendor && <button className="btn btn-sm" onClick={() => { setStockModal(product); setStockForm(newStockForm(1, product.purchase_price)) }}>+ Stock</button>}
                            <button className="btn btn-sm" onClick={() => void openHistory(product)}>History</button>
                            {canManage && !archivedVendor && <button className="btn btn-sm" onClick={() => openProduct(product)}>Edit</button>}
                            {canManage && !archivedVendor && <button className="btn btn-sm text-red-600" onClick={() => void deleteProduct(product)}>Delete</button>}
                          </div></td>
                        </tr>
                      })}</tbody>
                    </table>
                  </div>
                </div>
              )}
            </>
          )}
        </>
      )}
      </>}

      {vendorModal !== null &&       <Modal title={vendorModal.id ? 'Edit vendor' : 'Add vendor'} onClose={() => setVendorModal(null)}>
        <form onSubmit={saveVendor} className="space-y-3">
          <div><label className="label">Vendor / Shop Name *</label><input required className="input" value={vendorForm.name} onChange={event => setVendorForm({ ...vendorForm, name: event.target.value })} /></div>
          <label className="block">
            <span className="label">Registration date *</span>
            <input required type="date" className="input" value={vendorForm.registration_date} onChange={event => setVendorForm({ ...vendorForm, registration_date: event.target.value })} />
          </label>
          <div><label className="label">Contact Number</label><input className="input" value={vendorForm.contact_number} onChange={event => setVendorForm({ ...vendorForm, contact_number: event.target.value })} /></div>
          <div><label className="label">GST Number (optional)</label><input className="input" value={vendorForm.gst_number} onChange={event => setVendorForm({ ...vendorForm, gst_number: event.target.value })} placeholder="e.g. 33ABCDE1234F1Z5" /></div>
          <div><label className="label">Address</label><textarea className="input min-h-20" value={vendorForm.address} onChange={event => setVendorForm({ ...vendorForm, address: event.target.value })} /></div>
          <div><label className="label">Notes</label><textarea className="input min-h-16" value={vendorForm.notes} onChange={event => setVendorForm({ ...vendorForm, notes: event.target.value })} /></div>
          <ModalFooter><button type="button" className="btn" onClick={() => setVendorModal(null)}>Cancel</button><button className="btn-primary rounded-lg px-4 py-1.5 text-sm">Save vendor</button></ModalFooter>
        </form>
      </Modal>}

      {productModal !== null && <Modal title={productModal.id ? 'Edit vendor product' : 'Add vendor product'} onClose={() => setProductModal(null)} size="lg">
        <form onSubmit={saveProduct} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="sm:col-span-2"><span className="label">Vendor *</span><select required className="input" value={productForm.vendor_id} onChange={event => setProductForm({ ...productForm, vendor_id: event.target.value })}><option value="">Select vendor</option>{vendors.filter(vendor => vendor.status !== 'archived').map(vendor => <option key={vendor.id} value={vendor.id}>{vendor.name}</option>)}</select></label>
            <label>
              <span className="label">Product Category *</span>
              <select required className="input" value={productForm.category_group} onChange={event => chooseProductCategory(event.target.value)}>
                <option value="">Select category</option>
                {productCategoryGroups.map(group => <option key={group.name} value={group.name}>{group.name}</option>)}
              </select>
            </label>
            {productFormGroup?.isCombo ? (
              <label>
                <span className="label">Purifier Model *</span>
                <select required className="input" value={productForm.name} onChange={event => setProductForm({ ...productForm, name: event.target.value })}>
                  <option value="">{purifierModels.length ? 'Select purifier model' : 'No purifier models available'}</option>
                  {productForm.name && !purifierModels.some(model => model.name === productForm.name) && <option value={productForm.name}>{productForm.name}</option>}
                  {purifierModels.map(model => <option key={model.id} value={model.name}>{model.name}{model.model ? ` (${model.model})` : ''}</option>)}
                </select>
              </label>
            ) : (
              <>
                <label>
                  <span className="label">Product *</span>
                  <select required disabled={!productFormGroup} className="input disabled:bg-gray-50" value={productForm.category} onChange={event => chooseProductType(event.target.value)}>
                    <option value="">{productFormGroup ? 'Select product' : 'Choose a category first'}</option>
                    {productFormGroup?.categories.map(category => <option key={category} value={category}>{category}</option>)}
                  </select>
                </label>
                <label>
                  <span className="label">Product Name *</span>
                  <input required disabled={!productForm.category} className="input disabled:bg-gray-50" value={productForm.name} onChange={event => setProductForm({ ...productForm, name: event.target.value })} />
                </label>
              </>
            )}
            <div className={productFormGroup?.isCombo ? 'sm:col-span-2' : ''}>
              <label>
                <span className="label">Brand</span>
                <select className="input" value={productForm.adding_brand ? ADD_BRAND_OPTION : productForm.brand && `brand:${productForm.brand}`} onChange={event => chooseProductBrand(event.target.value)}>
                  <option value="">No brand</option>
                  {productBrands.map(brand => <option key={brand} value={`brand:${brand}`}>{brand}</option>)}
                  <option value={ADD_BRAND_OPTION}>Add a new brand</option>
                </select>
              </label>
              {productForm.adding_brand && <label className="mt-2 block">
                <span className="label">New Brand Name *</span>
                <input required className="input" value={productForm.brand} onChange={event => setProductForm({ ...productForm, brand: event.target.value })} />
              </label>}
            </div>
            <div><label className="label">Purchase Price (PP)</label><input required type="number" min="0" step="0.01" className="input" value={productForm.purchase_price} onChange={event => setProductForm({ ...productForm, purchase_price: event.target.value })} /></div>
            <div><label className="label">Minimum Allowed SP</label><input required type="number" min="0" step="0.01" className="input" value={productForm.min_selling_price} onChange={event => setProductForm({ ...productForm, min_selling_price: event.target.value })} /></div>
            <div><label className="label">Maximum Allowed SP</label><input required type="number" min="0" step="0.01" className="input" value={productForm.max_selling_price} onChange={event => setProductForm({ ...productForm, max_selling_price: event.target.value })} /></div>
            {!productModal.id && <div><label className="label">Initial Stock Quantity</label><input type="number" min="0" step="1" className="input" value={productForm.initial_stock} onChange={event => setProductForm({ ...productForm, initial_stock: event.target.value })} /></div>}
            <div className="sm:col-span-2"><label className="label">Product Image (optional)</label><input type="file" accept="image/*" className="input" onChange={event => void updateImage(event)} />{productForm.image_url && <div className="mt-2 flex items-center gap-3"><img src={productForm.image_url} alt="Product preview" className="w-16 h-16 rounded object-cover" /><button type="button" className="text-xs text-red-600" onClick={() => setProductForm({ ...productForm, image_url: '' })}>Remove image</button></div>}</div>
            <div className="sm:col-span-2"><label className="label">Description / Notes</label><textarea className="input min-h-20" value={productForm.description} onChange={event => setProductForm({ ...productForm, description: event.target.value })} /></div>
            {productModal.id && <label className="sm:col-span-2 flex items-center gap-2 text-sm"><input type="checkbox" checked={productForm.is_active !== false} onChange={event => setProductForm({ ...productForm, is_active: event.target.checked })} /> Available for sale</label>}
          </div>
          <p className="text-xs text-gray-500">Products added here are immediately available in Sales. If you enter an initial stock quantity, a purchase payment form will open after the product is saved.</p>
          <ModalFooter><button type="button" className="btn" onClick={() => setProductModal(null)}>Cancel</button><button className="btn-primary rounded-lg px-4 py-1.5 text-sm">Save product</button></ModalFooter>
        </form>
      </Modal>}

      {stockModal && <Modal title={`Record purchase: ${stockModal.name}`} onClose={() => { if (!savingStock) setStockModal(null) }} size="lg">
        <form onSubmit={receiveStock} className="space-y-3">
          <div className="text-sm text-gray-500">Current stock: <strong>{stockModal.stock_quantity}</strong></div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div><label className="label">Quantity purchased *</label><input required type="number" min="1" step="1" className="input" value={stockForm.quantity} onChange={event => setStockForm({ ...stockForm, quantity: event.target.value })} /></div>
            <div><label className="label">Purchase Price per Unit *</label><input required type="number" min="0" step="0.01" className="input" value={stockForm.purchase_price} onChange={event => setStockForm({ ...stockForm, purchase_price: event.target.value })} /></div>
          </div>
          <div className="rounded-lg bg-blue-50 px-3 py-2 text-sm text-blue-900">Purchase total: <strong>{money(purchaseTotal)}</strong></div>
          <div>
            <label className="label">Vendor Payment Option *</label>
            <select className="input" value={stockForm.payment_plan} onChange={event => setStockForm({ ...stockForm, payment_plan: event.target.value })}>
              <option value="full_paid">Full payment</option>
              <option value="emi">EMI / instalments</option>
              <option value="cheque">Cheque</option>
            </select>
          </div>
          {stockForm.payment_plan === 'full_paid' && <>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div><label className="label">Payment amount</label><input type="number" min="0" max={purchaseTotal} step="0.01" className="input" value={stockForm.down_payment} onChange={event => setStockForm({ ...stockForm, down_payment: event.target.value })} /></div>
              {downPayment > 0 && <div><label className="label">Payment method *</label><select className="input" value={stockForm.payment_method} onChange={event => setStockForm({ ...stockForm, payment_method: event.target.value })}><option value="cash">Cash</option><option value="bank_transfer">Bank transfer</option><option value="upi">UPI</option></select></div>}
              {downPayment > 0 && <div><label className="label">Payment date *</label><input required type="date" className="input" value={stockForm.payment_date} onChange={event => setStockForm({ ...stockForm, payment_date: event.target.value })} /></div>}
              {downPayment > 0 && <div><label className="label">Payment reference number</label><input className="input" value={stockForm.payment_reference} onChange={event => setStockForm({ ...stockForm, payment_reference: event.target.value })} /></div>}
              {downPayment > 0 && <div className="sm:col-span-2"><label className="label">Payment notes</label><textarea className="input min-h-16" value={stockForm.payment_notes} onChange={event => setStockForm({ ...stockForm, payment_notes: event.target.value })} /></div>}
            </div>
            <p className="text-xs text-gray-600">{downPayment >= purchaseTotal ? 'The purchase will be marked paid.' : `Outstanding balance after this payment: ${money(purchaseTotal - downPayment)}. Record the remaining payment from the vendor payment dashboard.`}</p>
          </>}
          {stockForm.payment_plan === 'emi' && <>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div><label className="label">Down payment (optional)</label><input type="number" min="0" step="0.01" className="input" value={stockForm.down_payment} onChange={event => setStockForm({ ...stockForm, down_payment: event.target.value })} /></div>
              {downPayment > 0 && <div><label className="label">Down payment method *</label><select className="input" value={stockForm.payment_method} onChange={event => setStockForm({ ...stockForm, payment_method: event.target.value })}><option value="cash">Cash</option><option value="bank_transfer">Bank transfer</option><option value="upi">UPI</option></select></div>}
              {downPayment > 0 && <div><label className="label">Payment date *</label><input required type="date" className="input" value={stockForm.payment_date} onChange={event => setStockForm({ ...stockForm, payment_date: event.target.value })} /></div>}
              {downPayment > 0 && <div><label className="label">Payment reference number</label><input className="input" value={stockForm.payment_reference} onChange={event => setStockForm({ ...stockForm, payment_reference: event.target.value })} /></div>}
              {downPayment > 0 && <div className="sm:col-span-2"><label className="label">Payment notes</label><textarea className="input min-h-16" value={stockForm.payment_notes} onChange={event => setStockForm({ ...stockForm, payment_notes: event.target.value })} /></div>}
              <div><label className="label">Number of instalments *</label><input required type="number" min="1" max="120" step="1" className="input" value={stockForm.installment_count} onChange={event => setStockForm({ ...stockForm, installment_count: event.target.value })} /></div>
              <div><label className="label">First instalment due date *</label><input required type="date" className="input" value={stockForm.first_due_date} onChange={event => setStockForm({ ...stockForm, first_due_date: event.target.value })} /></div>
              <div><label className="label">Payment frequency *</label><select className="input" value={stockForm.payment_frequency} onChange={event => setStockForm({ ...stockForm, payment_frequency: event.target.value })}><option value="monthly">Monthly</option><option value="weekly">Weekly</option><option value="custom">Custom interval</option></select></div>
              {stockForm.payment_frequency === 'custom' && <div><label className="label">Custom interval (days) *</label><input required type="number" min="1" max="3650" step="1" className="input" value={stockForm.custom_interval_days} onChange={event => setStockForm({ ...stockForm, custom_interval_days: event.target.value })} /></div>}
            </div>
            <p className="text-xs text-gray-600">Estimated installment amount: <strong>{money(estimatedInstallment)}</strong>. Installments are rounded to the cent; the final installment balances any rounding difference.</p>
          </>}
          {stockForm.payment_plan === 'cheque' && <>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div><label className="label">Cheque Amount *</label><input required type="number" min="0.01" max={purchaseTotal} step="0.01" className="input" value={stockForm.cheque_amount} onChange={event => setStockForm({ ...stockForm, cheque_amount: event.target.value })} /></div>
              <div><label className="label">Cheque Number *</label><input required className="input" value={stockForm.cheque_number} onChange={event => setStockForm({ ...stockForm, cheque_number: event.target.value })} /></div>
              <div><label className="label">Bank Name *</label><input required className="input" value={stockForm.bank_name} onChange={event => setStockForm({ ...stockForm, bank_name: event.target.value })} /></div>
              <div><label className="label">Cheque Date *</label><input required type="date" className="input" value={stockForm.cheque_date} onChange={event => setStockForm({ ...stockForm, cheque_date: event.target.value })} /></div>
            </div>
            <p className="text-xs text-amber-700">Only the cleared cheque amount counts as paid. Any remaining purchase balance stays outstanding.</p>
          </>}
          <div><label className="label">Purchase note</label><input className="input" value={stockForm.note} onChange={event => setStockForm({ ...stockForm, note: event.target.value })} /></div>
          <ModalFooter><button type="button" className="btn" disabled={savingStock} onClick={() => setStockModal(null)}>Cancel</button><button disabled={savingStock} className="btn-primary rounded-lg px-4 py-1.5 text-sm disabled:opacity-50">{savingStock ? 'Recording…' : 'Record purchase'}</button></ModalFooter>
        </form>
      </Modal>}

      {historyModal && <Modal title={`Stock history: ${historyModal.name}`} onClose={() => setHistoryModal(null)} size="lg">
        {historyLoading ? <p className="py-6 text-center text-sm text-gray-500">Loading purchase and stock history…</p> : <>
          {history.length === 0 ? <p className="py-4 text-center text-sm text-gray-500">No stock movements recorded.</p> : <div className="overflow-x-auto"><table className="w-full text-xs min-w-[850px]"><thead><tr className="bg-gray-50 text-left"><th className="th">Date</th><th className="th">Movement</th><th className="th">Change</th><th className="th">Before → After</th><th className="th">Unit PP</th><th className="th">Purchase total</th><th className="th">Payment status</th><th className="th">Note</th></tr></thead><tbody>{history.map(row => {
            const rows = paymentRecords.filter(payment => payment.purchase_movement_id === row.id)
            const paid = rows.reduce((sum, payment) => sum + Number(payment.paid_amount || 0), 0)
            const total = Number(row.purchase_total ?? 0)
            const status = !row.payment_plan ? '—' : paid >= total ? 'Paid' : paid > 0 ? 'Partially paid' : 'Pending'
            return <tr key={row.id} className="border-t">
              <td className="td">{fmt12(row.created_at)}</td><td className="td capitalize">{row.movement_type}</td>
              <td className={`td font-semibold ${row.quantity_change > 0 ? 'text-green-700' : 'text-red-600'}`}>{row.quantity_change > 0 ? '+' : ''}{row.quantity_change}</td>
              <td className="td">{row.stock_before} → {row.stock_after}</td><td className="td">{money(row.unit_purchase_price)}</td>
              <td className="td">{row.purchase_total == null ? '—' : money(total)}</td>
              <td className="td">{row.payment_plan ? <span className="capitalize">{row.payment_plan.replace('_', ' ')} · {status}</span> : '—'}</td>
              <td className="td">{row.note || '—'}</td>
            </tr>
          })}</tbody></table></div>}
          <h3 className="font-semibold text-sm text-slate-700 mt-5 mb-2">Purchase payment schedule</h3>
          {paymentRecords.length === 0 ? <p className="text-sm text-gray-500">No payment schedules recorded for this product.</p> : <div className="overflow-x-auto"><table className="w-full text-xs min-w-[950px]"><thead><tr className="bg-gray-50 text-left"><th className="th">Purchase date</th><th className="th">Instalment</th><th className="th">Due date</th><th className="th">Amount</th><th className="th">Paid</th><th className="th">Balance</th><th className="th">Status</th><th className="th">Paid on</th><th className="th">Method / cheque</th><th className="th">Action</th></tr></thead><tbody>{paymentRecords.map(payment => {
            const movement = history.find(row => row.id === payment.purchase_movement_id)
            return <tr key={payment.id} className="border-t">
              <td className="td">{movement ? fmt12(movement.created_at) : '—'}</td>
              <td className="td">{payment.installment_number === 0 ? (movement?.payment_plan === 'emi' ? 'Down payment' : 'Full payment') : `Instalment ${payment.installment_number}`}</td>
              <td className="td">{payment.due_date || '—'}</td><td className="td">{money(payment.amount)}</td><td className="td">{money(payment.paid_amount)}</td><td className="td">{money(Number(payment.amount) - Number(payment.paid_amount || 0))}</td>
              <td className="td"><span className={`badge ${payment.payment_status === 'paid' ? 'badge-ok' : 'badge-warn'}`}>{payment.payment_status}</span></td>
              <td className="td">{payment.paid_at ? fmt12(payment.paid_at) : '—'}</td>
              <td className="td">{payment.payment_method || '—'}{payment.cheque_number ? ` · ${payment.cheque_number} (${payment.bank_name})` : ''}{payment.reference ? ` · ${payment.reference}` : ''}</td>
              <td className="td"><button className="btn btn-sm" onClick={() => navigate(`/vendors/${historyModal.vendor_id}`)}>Manage</button></td>
            </tr>
          })}</tbody></table></div>}
        </>}
      </Modal>}
      {toast && <Toast message={toast.message} type={toast.type} onClose={() => setToast(null)} />}
    </div>
  )
}
