import { useEffect, useState, useRef } from 'react'
import { useSearchParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { useBusiness } from '../context/BusinessContext'
import { fmt12, fmtD, fmtM, logAction } from '../lib/utils'
import Modal, { ModalFooter } from '../components/Modal'
import { buildInvoiceHTML, ensureInvoiceNo, computeEmiDues, fetchInvoicePayments, buildPaymentBreakdown, resolveCabinetName } from '../lib/invoice'

const STATUS_COLORS = {
  pending:   'badge-warn',
  completed: 'badge-ok',
  rejected:  'badge-danger',
}
const STATUS_LABELS = { pending:'Pending', completed:'Completed', rejected:'Rejected' }

const SOURCE_COLORS = { online:'badge-blue', offline:'badge-gray' }
const SOURCE_LABELS = { online:'Online', offline:'Offline' }

async function fetchAllRows(query) {
  const pageSize = 1000
  const rows = []
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await query.range(from, from + pageSize - 1)
    if (error) throw error
    rows.push(...(data || []))
    if (!data || data.length < pageSize) return rows
  }
}

const getDateInIndia = value => {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(value)
  const year = parts.find(part => part.type === 'year')?.value
  const month = parts.find(part => part.type === 'month')?.value
  const day = parts.find(part => part.type === 'day')?.value
  return `${year}-${month}-${day}`
}

const getTodayInIndia = () => getDateInIndia(new Date())

const getServiceDueStatus = dueDate => {
  if (!dueDate) return null
  const date = getDateInIndia(new Date(dueDate))
  const today = getTodayInIndia()
  return date < today ? 'overdue' : date === today ? 'due' : 'upcoming'
}

export default function Customers() {
  const { user } = useAuth()
  const [searchParams, setSearchParams] = useSearchParams()
  const openedCustomerId = useRef(null)
  const { business, inventoryLocation, setInventoryLocation } = useBusiness()
  const [activeTab, setActiveTab] = useState(business)
  const [branchFilter, setBranchFilter] = useState('all') // 'head_office', 'branch_1', or 'all'
  const [customers, setCustomers] = useState([])
  const [vendorSales, setVendorSales] = useState([])
  const [vendorSalesError, setVendorSalesError] = useState('')
  const [customerLoadError, setCustomerLoadError] = useState('')
  const [spareItems, setSpareItems] = useState([])
  const [allLocationsStock, setAllLocationsStock] = useState([])
  const [search, setSearch]       = useState('')
  const [cabinetSearch, setCabinetSearch] = useState('')
  const [filterStatus, setFilter] = useState('all')
  const [filterSource, setFilterSource] = useState('all')
  const [filterFromDate, setFilterFromDate] = useState('')
  const [filterToDate, setFilterToDate] = useState('')
  const [sortBy, setSortBy] = useState('customer_id')
  const [sortDir, setSortDir] = useState('desc')
  const [addModal, setAddModal]   = useState(false)
  const [editModal, setEditModal] = useState(null)
  const [profile, setProfile]     = useState(null)
  const [statusModal, setStatusModal] = useState(null)
  const [payModal, setPayModal]   = useState(null)
  const [purifierModal, setPurifierModal] = useState(null)
  const [productsModal, setProductsModal] = useState(null) // Full purchased-products breakdown popup
  const [componentModal, setComponentModal] = useState(null)
  const [sparesEditModal, setSparesEditModal] = useState(null) // For editing service call spares
  const [editServiceCallMenu, setEditServiceCallMenu] = useState(null) // Track which service call's menu is open
  const [formType, setFormType]   = useState('installation') // 'installation' or 'service'
  const [selectedCategory, setSelectedCategory] = useState('')
  const [categorySearch, setCategorySearch] = useState('')
  const [selectedSpares, setSelectedSpares] = useState([])
  const [serviceSparesSelection, setServiceSparesSelection] = useState([]) // For service call spare selection
  const [form, setForm]           = useState({ name:'', mobile:'', address:'', area:'', customer_id:'', business_type:'b2c', source:'offline', since: new Date().toISOString().split('T')[0], mention:'', gst_number:'', total_amount:'', initial_amount:'', pending_amount:'', purifier_model_id:'', type:'installation', branch: branchFilter === 'all' ? 'branch_1' : branchFilter })
  const [filterType, setFilterType] = useState('all')
  
  const canEdit     = user.role === 'admin' || user.role === 'manager'
  const canSeeNotes = user.role !== 'technician'

  useEffect(() => { load() }, [activeTab, branchFilter])

  // Reset form business_type and branch when switching tabs or branches
  useEffect(() => {
    if (!addModal) {
      setForm(f => ({ ...f, business_type: activeTab, branch: branchFilter === 'all' ? 'branch_1' : branchFilter }))
    }
  }, [activeTab, branchFilter, addModal])

  async function load() {
    setCustomerLoadError('')
    // Fetch ALL stock items from all branches for model lookup (needed for cabinet names)
    // Fetch without business filter to ensure we get all stock items for lookup
    const { data: allModelsData } = await supabase.from('stock').select('*').order('branch').order('category')
    
    // Also keep branch-specific models for spares display
    const { data: modelsData } = await supabase.from('stock').select('*').eq('branch', branchFilter === 'all' ? 'branch_1' : branchFilter).order('category')
    setSpareItems(modelsData || [])

    // Fetch inventory from both head office and branch for the modal display
    const { data: allStockData } = await supabase.from('stock').select('*').eq('business', activeTab).order('branch').order('category')
    const stockWithLocation = (allStockData || []).map(item => ({
      ...item,
      locationLabel: item.branch === 'head_office' ? '📦 Head Office' : '🏢 Branch 1'
    }))
    setAllLocationsStock(stockWithLocation)

    // Fetch all customers with pagination since Supabase limits to 1000 per query
    let allCustomers = []
    let from = 0
    const pageSize = 1000
    while (true) {
      let query = supabase
        .from('customers')
        .select('*')
        .eq('business_type', activeTab)
      
      // Only filter by branch if not viewing all customers
      if (branchFilter !== 'all') {
        query = query.eq('branch', branchFilter)
      }
      
      const { data: customersData, error: customerError } = await query
        .order('name')
        .range(from, from + pageSize - 1)
      if (customerError) {
        setCustomerLoadError(`Customer records could not be loaded: ${customerError.message}`)
        break
      }
      if (!customersData || customersData.length === 0) break
      allCustomers = allCustomers.concat(customersData)
      from += pageSize
      if (customersData.length < pageSize) break // Last page
    }

    const customers = allCustomers
    customers.forEach(c => {
      const spare = allModelsData.find(m => m.id === c.purifier_model_id)
      c.purifier_model_name = spare ? spare.name : 'Unknown'
    })
    const customerIds = customers.map(c => c.id)
    if (customerIds.length > 0) {
      const [purifiersResponse, serviceCallsResponse] = await Promise.all([
        supabase.from('purifiers').select('id,customer_id,model,serial_no,installed_date,interval_days,total_services,status,image_url'),
        supabase.from('service_calls').select('id,customer_id,pending_amount,received_amount,call_datetime,total_amount,status,spares_replaced')
      ])
      const purifiersData = purifiersResponse.data || []
      const serviceCallsData = serviceCallsResponse.data || []
      
      const purifiersMap = {}
      purifiersData.filter(p => customerIds.includes(p.customer_id)).forEach(p => {
        if (!purifiersMap[p.customer_id]) purifiersMap[p.customer_id] = []
        const idToMatch = p.model
        // Try to match by UUID first, then by name (in case model stores product codes)
        let spare = allModelsData.find(m => m.id === idToMatch)
        if (!spare && idToMatch) {
          spare = allModelsData.find(m => m.name === idToMatch)
        }
        p.model_name = spare ? spare.name : (p.model || 'Unknown')
        purifiersMap[p.customer_id].push(p)
      })
      const serviceCallsMap = {}
      serviceCallsData.filter(s => customerIds.includes(s.customer_id)).forEach(s => {
        if (!serviceCallsMap[s.customer_id]) serviceCallsMap[s.customer_id] = []
        serviceCallsMap[s.customer_id].push(s)
      })
      // Lookup of stock item by name (lowercased) so we can tell which spares are Cabinets
      const stockByName = {}
      allModelsData.forEach(m => { if (m.name) stockByName[m.name.toLowerCase()] = m })
      customers.forEach(c => {
        c.purifiers = purifiersMap[c.id] || []
        c.service_calls = serviceCallsMap[c.id] || []
        // Derive the cabinet(s) actually chosen when this customer was added, from the
        // spares recorded on their service calls (same source as the History view).
        const cabinetNames = []
        const seen = new Set()
        c.service_calls.forEach(sc => {
          if (!sc.spares_replaced) return
          sc.spares_replaced.split(',').forEach(part => {
            const name = part.trim()
              .replace(/^(installation|service)\s*:\s*/i, '') // drop leading "Installation:"/"Service:" label
              .replace(/\s*\(x\d+\)\s*$/i, '')                 // drop trailing "(xN)" quantity
              .trim()
            if (!name) return
            const item = stockByName[name.toLowerCase()]
            if (item && item.category === 'Cabinet' && !seen.has(item.name.toLowerCase())) {
              seen.add(item.name.toLowerCase())
              cabinetNames.push(item.name)
            }
          })
        })
        c.cabinet_names = cabinetNames
      })
    }

    setVendorSalesError('')
    if (canEdit) {
      try {
        const saleRows = await fetchAllRows(
          supabase.from('sales')
            .select('id,customer_id,customer_name,customer_mobile,business_type,total_amount,status,created_at')
            .eq('business_type', activeTab)
            .order('created_at', { ascending: false })
        )
        const itemsBySale = new Map()
        const saleIds = saleRows.map(sale => sale.id)
        for (let index = 0; index < saleIds.length; index += 200) {
          const batch = saleIds.slice(index, index + 200)
          const saleItems = await fetchAllRows(
            supabase.from('sale_items')
              .select('id,sale_id,product_name,vendor_name,quantity,selling_price,total_amount')
              .in('sale_id', batch)
          )
          saleItems.forEach(item => {
            const items = itemsBySale.get(item.sale_id) || []
            items.push(item)
            itemsBySale.set(item.sale_id, items)
          })
        }
        const customerById = new Map(customers.map(customer => [customer.id, customer]))
        const customerByMobile = new Map(customers.map(customer => [customer.mobile, customer]))
        const salesWithItems = saleRows.map(sale => ({
          ...sale,
          items: itemsBySale.get(sale.id) || [],
        }))
        salesWithItems.forEach(sale => {
          let customer = (sale.customer_id && customerById.get(sale.customer_id))
            || customerByMobile.get(sale.customer_mobile)
          if (!customer && branchFilter !== 'head_office') {
            customer = {
              id: sale.customer_id || `sales-customer-${sale.business_type}-${sale.customer_mobile}`,
              name: sale.customer_name,
              mobile: sale.customer_mobile,
              customer_id: '',
              address: '',
              area: '',
              business_type: sale.business_type,
              source: 'offline',
              type: 'sale',
              branch: 'branch_1',
              since: sale.created_at?.slice(0, 10) || null,
              created_at: sale.created_at,
              status: 'pending',
              service_calls: [],
              purifiers: [],
              vendor_sales: [],
              is_sales_only: true,
            }
            customers.push(customer)
            customerById.set(customer.id, customer)
            customerByMobile.set(customer.mobile, customer)
          }
          if (customer) {
            customer.vendor_sales = customer.vendor_sales || []
            customer.vendor_sales.push(sale)
          }
        })
        setVendorSales(salesWithItems)
      } catch (salesError) {
        setVendorSales([])
        setVendorSalesError(`Sales details could not be loaded: ${salesError.message}`)
        customers.forEach(customer => { customer.vendor_sales = [] })
        setCustomers(customers)
        return
      }
    } else {
      setVendorSales([])
      customers.forEach(customer => { customer.vendor_sales = [] })
    }
    setCustomers(customers)
  }

  async function openProfile(cid) {
    const listedCustomer = customers.find(customer => customer.id === cid)
    if (listedCustomer?.is_sales_only) {
      setProfile({
        cust: listedCustomer,
        svcs: [],
        purifs: [],
        payments: [],
      })
      return
    }
    const [cr, sr, pr, modelsResp, payResp] = await Promise.all([
      supabase.from('customers').select('*').eq('id',cid).single(),
      supabase.from('service_calls').select('*, app_users(name)').eq('customer_id',cid).order('call_datetime',{ascending:false}),
      supabase.from('purifiers').select('*').eq('customer_id',cid),
      supabase.from('stock').select('*'),
      supabase.from('update_log').select('*').eq('category','payment').order('logged_at',{ascending:false})
    ])
    const purifs = pr.data || []
    const allModels = modelsResp.data || []
    purifs.forEach(p => {
      const idToMatch = p.model
      // Try to match by UUID first, then by name (in case model stores product codes)
      let spare = allModels.find(m => m.id === idToMatch)
      if (!spare && idToMatch) {
        spare = allModels.find(m => m.name === idToMatch)
      }
      p.model_name = spare ? spare.name : (p.model || 'Unknown')
    })
    // Parse this customer's payments out of the payment log (matched by name or mobile)
    const cust = cr.data
    const payRe = /(?:Due (\d+)|Payment) collected \((₹[\d,]+(?:\.\d{1,2})?)\) from (.+?)(?: :: ([^\[]*))?(?: \[([^\]]+)\])?$/
    const payments = (payResp.data || [])
      .map(log => {
        const m = (log.description || '').match(payRe)
        if (!m) return null
        return {
          id: log.id,
          paid_at: log.logged_at,
          due_number: m[1] ? parseInt(m[1]) : null,
          amount: Number((m[2] || '').replace(/[₹,]/g, '')) || 0,
          name: m[3].trim(),
          mobile: m[4] ? m[4].trim() : '',
          mode: m[5] ? m[5].trim() : 'CASH',
          collected_by_name: log.by_name,
        }
      })
      .filter(Boolean)
      .filter(p => (cust?.mobile && p.mobile === cust.mobile) || (cust?.name && p.name === cust.name))
    const customerSales = vendorSales.filter(sale =>
      sale.customer_id === cid || (cust?.mobile && sale.customer_mobile === cust.mobile)
    )
    setProfile({ cust: { ...cust, vendor_sales: customerSales }, svcs: sr.data||[], purifs, payments })
  }

  useEffect(() => {
    const customerId = searchParams.get('customerId')
    const requestedBusinessType = searchParams.get('businessType')
    if (!customerId) return
    if (filterStatus !== 'all') setFilter('all')
    if (filterSource !== 'all') setFilterSource('all')
    if (filterType !== 'all') setFilterType('all')
    if (search) setSearch('')
    const hasValidBusinessType = requestedBusinessType === 'b2c' || requestedBusinessType === 'b2b'
    if ((hasValidBusinessType && requestedBusinessType !== activeTab) || branchFilter !== 'all') {
      if (hasValidBusinessType && requestedBusinessType !== activeTab) setActiveTab(requestedBusinessType)
      if (branchFilter !== 'all') setBranchFilter('all')
      return
    }
    if (openedCustomerId.current === customerId || !customers.some(customer => customer.id === customerId)) return
    openedCustomerId.current = customerId
    void openProfile(customerId)
  }, [searchParams, activeTab, branchFilter, customers, filterStatus, filterSource, filterType, search])

  function closeCustomerProfile() {
    setProfile(null)
    openedCustomerId.current = null
    setSearchParams({}, { replace: true })
  }

  async function addCustomer() {
    if (!form.name || !form.mobile) {
      alert('Name and Mobile are required')
      return
    }
    
    try {
      // Calculate pending amount: total - initial
      const initialAmt = Number(form.initial_amount) || 0
      const totalAmount = Number(form.total_amount) || 0
      const pendingAmt = Math.max(0, totalAmount - initialAmt)
      
      const custRow = {
        name: form.name,
        mobile: form.mobile,
        address: form.address,
        area: form.area,
        customer_id: form.customer_id || null,
        business_type: activeTab,
        source: form.source || 'offline',
        status:'pending',
        since: form.since,
        type: formType,
        gst_number: form.gst_number || null,
        total_amount: totalAmount,
        initial_amount: initialAmt,
        purifier_model_id: form.purifier_model_id || null,
        branch: form.branch || inventoryLocation
      }
      let { data: newCustArray, error: insertError } = await supabase.from('customers').insert(custRow).select()
      // If the gst_number column hasn't been added yet, retry without it
      if (insertError && /gst_number|column/i.test(insertError.message || '')) {
        const { gst_number, ...noGst } = custRow
        ;({ data: newCustArray, error: insertError } = await supabase.from('customers').insert(noGst).select())
      }

      if (insertError) {
        alert('Error adding customer: ' + insertError.message)
        console.error('Insert error:', insertError)
        return
      }
      
      const newCust = newCustArray && newCustArray[0]
      
      if (!newCust) {
        alert('Error: Customer was not created properly')
        return
      }
      
      // Save selected cabinets to purifiers table
      const cabinetSpares = selectedSpares.filter(s => s.category === 'Cabinet')
      if (cabinetSpares.length > 0) {
        for (const cabinet of cabinetSpares) {
          const today = new Date().toISOString().split('T')[0]
          const { error: purifierError } = await supabase.from('purifiers').insert({
            customer_id: newCust.id,
            model: cabinet.id, // Save the stock item ID as the model reference
            serial_no: `SN-${Date.now()}`, // Default serial number, user can edit later
            installed_date: today,
            status: 'active'
          })
          
          if (purifierError) {
            console.warn(`Could not save cabinet ${cabinet.name}:`, purifierError.message)
          }
        }
      }
      
      let serviceBalanceError = null
      if (totalAmount > 0) {
        const typeLabel = formType === 'installation' ? 'Installation' : 'Service'
        const sparesInfo = selectedSpares.length > 0
          ? `${typeLabel}: ${selectedSpares.map(s => `${s.name} (x${s.qty})`).join(', ')}`
          : typeLabel
        
        const { error: serviceError } = await supabase.from('service_calls').insert({
          customer_id: newCust.id,
          call_datetime: new Date().toISOString(),
          total_amount: totalAmount,
          received_amount: initialAmt,
          pending_amount: pendingAmt,
          status: pendingAmt > 0 ? 'pending' : 'complete',
          payment_mode: 'CASH',
          spares_replaced: sparesInfo,
          branch: form.branch || inventoryLocation
        })
        
        if (serviceError) {
          console.error('Service call error:', serviceError)
          serviceBalanceError = serviceError
        }
      }
      
      // Reduce inventory for selected spares
      if (selectedSpares.length > 0) {
        for (const spare of selectedSpares) {
          try {
            // Get the current stock item - using a simpler query pattern
            const { data: stockItem, error: fetchError } = await supabase
              .from('stock')
              .select('*')
              .eq('id', spare.id)
              .single()
            
            if (fetchError) {
              console.warn(`Could not fetch stock item ${spare.id}:`, fetchError.message)
              continue
            }
            
            if (stockItem) {
              const before = Number(stockItem.qty) || 0
              if (before <= 0) {
                // Out of stock — never create negative stock
                console.warn(`Skipping ${spare.name}: out of stock`)
                continue
              }
              const reduceBy = Math.min(Number(spare.qty) || 0, before)
              const after = before - reduceBy

              // Update stock quantity
              const { error: updateError } = await supabase
                .from('stock')
                .update({ 
                  qty: after, 
                  last_updated_by: user.name, 
                  last_updated_at: new Date().toISOString() 
                })
                .eq('id', spare.id)
              
              if (updateError) {
                console.warn(`Could not update stock for ${spare.name}:`, updateError.message)
                continue
              }
              
              // Log stock movement
              const { error: logError } = await supabase
                .from('stock_movements')
                .insert({
                  stock_id: spare.id,
                  stock_name: spare.name,
                  business: activeTab,
                  branch: form.branch || inventoryLocation,
                  type: 'dispatch',
                  qty_change: -reduceBy,
                  qty_before: before,
                  qty_after: after,
                  selling_price: stockItem.selling_price || 0,
                  note: `Used for new customer: ${form.name}`,
                  by_name: user.name,
                  by_role: user.role
                })
              
              if (logError) {
                console.warn(`Could not log stock movement for ${spare.name}:`, logError.message)
              }
              
              // Log action
              await logAction(user, 'stock', `Reduced ${reduceBy} units of ${spare.name} for customer "${form.name}" [${activeTab.toUpperCase()}] [${form.branch === 'head_office' ? 'Head Office' : 'Branch 1'}]`, form.branch || inventoryLocation)
            }
          } catch (err) {
            console.warn(`Error processing spare ${spare.name}:`, err.message)
          }
        }
      }
      
      await supabase.from('update_log').insert({
        by_user_id: user.id, by_name: user.name, by_role: user.role,
        category: 'customer', 
        description: `New ${activeTab.toUpperCase()} customer added: ${form.name} (ID: ${form.customer_id || 'auto-generated'})`,
        branch: form.branch || inventoryLocation
      })
      
      setAddModal(false)
      setSelectedCategory('')
      setCategorySearch('')
      setSelectedSpares([])
      setForm({ name:'', mobile:'', address:'', area:'', customer_id:'', business_type:activeTab, source:'offline', since: new Date().toISOString().split('T')[0], mention:'', gst_number:'', total_amount:'', initial_amount:'', pending_amount:'', type:'installation', branch: branchFilter === 'all' ? 'branch_1' : branchFilter })
      alert(serviceBalanceError
        ? `Customer "${form.name}" was added, but its EMI balance could not be saved: ${serviceBalanceError.message}`
        : `Customer "${form.name}" added successfully!`)
      load()
    } catch (err) {
      alert('Error: ' + err.message)
      console.error('Add customer error:', err)
    }
  }

  async function editCustomer() {
    if (!editModal || !editModal.name || !editModal.mobile) return
    try {
      // Only include valid customer table columns - exclude computed/related fields
      const { id, purifier_model_name, purifiers, service_calls, cabinet_names, pending_amount, total_amount, initial_amount, mention, ...updates } = editModal

      const newTotal = Number(total_amount) || 0
      const newInitial = Number(initial_amount) || 0
      const newPending = Math.max(0, newTotal - newInitial)
      updates.total_amount = newTotal
      updates.initial_amount = newInitial

      let { error: updateError } = await supabase.from('customers').update(updates).eq('id', id)
      // If the gst_number column hasn't been added yet, retry without it
      if (updateError && /gst_number|column/i.test(updateError.message || '')) {
        const { gst_number, ...noGst } = updates
        ;({ error: updateError } = await supabase.from('customers').update(noGst).eq('id', id))
      }

      if (updateError) {
        // Check if it's a unique constraint error for customer_id
        if (updateError.message.includes('customer_id') || updateError.message.includes('unique constraint')) {
          alert('Error: This Customer ID already exists. Please use a unique Customer ID.')
        } else {
          alert('Error updating customer: ' + updateError.message)
        }
        console.error('Update error:', updateError)
        return
      }
      
      const customerCalls = service_calls || []
      const receivableCall = customerCalls
        .filter(call => Number(call.pending_amount) > 0)
        .sort((a, b) => new Date(b.call_datetime) - new Date(a.call_datetime))[0]
        || customerCalls
          .slice()
          .sort((a, b) => new Date(b.call_datetime) - new Date(a.call_datetime))[0]

      if (receivableCall) {
        const receivedAmount = Math.max(newInitial, Number(receivableCall.received_amount) || 0)
        const balancePending = Math.max(0, newTotal - receivedAmount)
        const { error: serviceError } = await supabase.from('service_calls').update({
          total_amount: newTotal,
          received_amount: receivedAmount,
          pending_amount: balancePending,
          status: balancePending === 0 ? 'complete' : 'pending'
        }).eq('id', receivableCall.id)
        if (serviceError) {
          alert(`Customer details were saved, but the EMI balance could not be updated: ${serviceError.message}`)
          return
        }
      } else if (newPending > 0) {
        const { error: serviceError } = await supabase.from('service_calls').insert({
          customer_id: id,
          call_datetime: new Date().toISOString(),
          total_amount: newTotal,
          received_amount: newInitial,
          pending_amount: newPending,
          status: 'pending',
          payment_mode: 'CASH',
          spares_replaced: 'Customer balance',
          branch: editModal.branch || inventoryLocation
        })
        if (serviceError) {
          alert(`Customer details were saved, but the EMI balance could not be created: ${serviceError.message}`)
          return
        }
      }
      
      await supabase.from('update_log').insert({
        by_user_id: user.id, by_name: user.name, by_role: user.role,
        category: 'customer', description: `Customer updated: ${editModal.name} (ID: ${editModal.customer_id || 'auto-generated'})`
      })
      
      alert('Customer updated successfully!')
      setEditModal(null)
      load()
    } catch (err) {
      alert('Error: ' + err.message)
      console.error('Edit customer error:', err)
    }
  }

  async function deleteCustomer(id, name) {
    if (!confirm(`Delete customer "${name}"? This will also delete all their purifiers and service calls.`)) return
    await supabase.from('customers').delete().eq('id', id)
    await supabase.from('update_log').insert({
      by_user_id: user.id, by_name: user.name, by_role: user.role,
      category: 'customer', description: `Customer deleted: ${name}`
    })
    load()
  }

  // ---- Download / print a bill (invoice) for a customer -------------------
  // Invoice number is assigned ONCE and stored on the customer, then reused on
  // every re-download so the bill id never changes / re-generates.
  const [billBusy, setBillBusy] = useState(null)
  async function downloadBill(customer) {
    if (billBusy) return
    setBillBusy(customer.id)
    try {
      const svcs    = customer.service_calls || []
      const total   = svcs.reduce((a,s)=>a+Number(s.total_amount||0),0)
      if (total <= 0) { alert('This customer has no purchase amount to bill.'); return }
      const pending = svcs.reduce((a,s)=>a+Number(s.pending_amount||0),0)
      const received = Math.max(0, total - pending)

      // Bill shows ONLY the cabinet/model name + the full rate (no spares, no qty)
      const cabinetName = resolveCabinetName(customer)
      const items = [{ name: cabinetName, qty: 1, unit: total, amount: total }]

      // Dated payment breakdown: Initial Paid (purchase date), each Due paid with
      // its date, dues still to pay, and the balance remaining.
      const dues = computeEmiDues({ totalAmount: total, initialAmount: customer.initial_amount, received })
      const purchaseDate = svcs.map(s=>s.call_datetime).filter(Boolean).sort()[0] || null
      const payments = await fetchInvoicePayments(supabase, customer)
      const breakdown = buildPaymentBreakdown({ initialAmount: dues.initialAmount, purchaseDate, payments, pending, dueSchedule: dues.details })

      // Assign the invoice number once, then persist + reuse
      const { invNo, invDate, saved } = await ensureInvoiceNo(supabase, customer)
      if (!customer.invoice_no) {
        if (saved) {
          customer.invoice_no = invNo; customer.invoice_date = invDate
          setCustomers(prev => prev.map(x => x.id===customer.id ? { ...x, invoice_no: invNo, invoice_date: invDate } : x))
        } else {
          alert('⚠ The invoice number could not be saved — run the "customers invoice columns" SQL once so each bill keeps a permanent number.\n\nShowing a preview bill for now.')
        }
      }

      const dateStr = new Date((invDate || new Date().toISOString().split('T')[0]) + 'T00:00:00')
        .toLocaleDateString('en-IN', { day:'numeric', month:'long', year:'numeric' })
      const html = buildInvoiceHTML({
        invNo, dateStr,
        isPaid:     pending <= 0,
        custName:   customer.name || '',
        custAddr:   [customer.address, customer.area].filter(Boolean).join(', '),
        custMobile: customer.mobile || '',
        custGst:    customer.gst_number || '',
        items, total, received, pending, breakdown,
      })
      const w = window.open('', '_blank')
      if (!w) { alert('Please allow pop-ups for this site to download the bill.'); return }
      w.document.write(html); w.document.close()
    } catch (error) {
      alert(`Could not generate customer invoice: ${error.message}`)
    } finally {
      setBillBusy(null)
    }
  }

  // Change customer status (pending / completed / rejected)
  async function saveStatus() {
    if (!statusModal) return
    await supabase.from('customers').update({
      status:              statusModal.status,
      status_changed_at:   new Date().toISOString(),
      status_changed_by:   user.id,
      status_note:         statusModal.note || '',
    }).eq('id', statusModal.id)
    setStatusModal(null)
    load()
    if (profile?.cust?.id === statusModal.id) await openProfile(statusModal.id)
  }

  // Edit payment on a service call
  async function savePayment() {
    if (!payModal) return
    const rcvd    = Number(payModal.received_amount)||0
    const pending = Math.max(0, payModal.total_amount - rcvd)
    await supabase.from('service_calls').update({
      received_amount: rcvd,
      pending_amount:  pending,
      payment_mode:    payModal.payment_mode,
      admin_note:      payModal.admin_note,
      status:          pending===0?'complete':'pending',
      completed_at:    pending===0?new Date().toISOString():null,
      completed_by_name: pending===0?user.name:null,
    }).eq('id', payModal.id)
    
    await supabase.from('update_log').insert({
      by_user_id: user.id,
      by_name: user.name,
      by_role: user.role,
      category: 'service_call',
      branch: profile?.cust?.branch || branchFilter,
      description: `Payment edited for customer: ${profile?.cust?.name || 'Unknown'} - Total Amount: ₹${payModal.total_amount}, Received: ₹${rcvd}, Remaining: ₹${pending} (Payment Mode: ${payModal.payment_mode})`,
      logged_at: new Date().toISOString()
    })

    // EMI history entry for the amount collected in this edit
    const paidNow = rcvd - (Number(payModal._prevReceived) || 0)
    if (paidNow > 0) {
      await supabase.from('update_log').insert({
        by_user_id: user.id, by_name: user.name, by_role: user.role,
        category: 'payment',
        description: `Payment collected (${fmtM(paidNow)}) from ${payModal.cust_name || profile?.cust?.name || 'Unknown'} :: ${payModal.cust_mobile || profile?.cust?.mobile || ''} [${payModal.payment_mode || 'CASH'}]`,
        logged_at: new Date().toISOString()
      })
    }

    setPayModal(null)
    if (profile) await openProfile(profile.cust.id)
    load()
  }

  async function markFullyPaid(svcId, totalAmount, custId, receivedBefore = 0, custName = '', custMobile = '') {
    await supabase.from('service_calls').update({
      received_amount: totalAmount, pending_amount: 0, status:'complete',
      completed_at: new Date().toISOString(), completed_by_name: user.name,
    }).eq('id', svcId)

    await supabase.from('update_log').insert({
      by_user_id: user.id,
      by_name: user.name,
      by_role: user.role,
      category: 'service_call',
      branch: profile?.cust?.branch || branchFilter,
      description: `Marked fully paid: ₹${totalAmount} - Customer: ${profile?.cust?.name || 'Unknown'} - Payment Status: COMPLETED`,
      logged_at: new Date().toISOString()
    })

    // EMI history entry for the amount cleared
    const cleared = (Number(totalAmount) || 0) - (Number(receivedBefore) || 0)
    if (cleared > 0) {
      await supabase.from('update_log').insert({
        by_user_id: user.id, by_name: user.name, by_role: user.role,
        category: 'payment',
        description: `Payment collected (${fmtM(cleared)}) from ${custName || profile?.cust?.name || 'Unknown'} :: ${custMobile || profile?.cust?.mobile || ''} [CASH]`,
        logged_at: new Date().toISOString()
      })
    }

    if (custId) await openProfile(custId)
    load()
  }

  // Save edited spares to service call
  async function saveSparesToServiceCall() {
    if (!sparesEditModal) return
    
    // Format spares: "ItemName (xQty), ItemName2 (xQty2)"
    const sparesString = serviceSparesSelection
      .map(spare => `${spare.name} (x${spare.qty})`)
      .join(', ')
    
    await supabase.from('service_calls').update({
      spares_replaced: sparesString || null
    }).eq('id', sparesEditModal.id)

    // Parse old spares from the modal
    const oldSpares = sparesEditModal.spares 
      ? sparesEditModal.spares.split(',').map(item => {
          const match = item.trim().match(/^(.*?)\s*\(x(\d+)\)$/);
          if (match) {
            return { name: match[1].trim(), qty: parseInt(match[2]) };
          }
          return null;
        }).filter(Boolean)
      : [];

    // Compare old and new spares
    const added = [];
    const removed = [];
    const updated = [];

    // Find added and updated
    serviceSparesSelection.forEach(newSpare => {
      const oldSpare = oldSpares.find(o => o.name === newSpare.name);
      if (!oldSpare) {
        added.push(`${newSpare.name} (x${newSpare.qty})`);
      } else if (oldSpare.qty !== newSpare.qty) {
        updated.push(`${newSpare.name}: ${oldSpare.qty}x → ${newSpare.qty}x`);
      }
    });

    // Find removed
    oldSpares.forEach(oldSpare => {
      const newSpare = serviceSparesSelection.find(n => n.name === oldSpare.name);
      if (!newSpare) {
        removed.push(`${oldSpare.name} (x${oldSpare.qty})`);
      }
    });

    // --- Auto-adjust inventory for the difference between old and new spares ---
    // Net additional quantity consumed per stock item: positive = consume more (reduce stock),
    // negative = consumed less / removed (return stock).
    const custBranch = profile?.cust?.branch || branchFilter
    const resolveStock = (name, preferId, preferBranch) => {
      if (preferId) {
        const byId = allLocationsStock.find(s => s.id === preferId)
        if (byId) return byId
      }
      const byBranch = allLocationsStock.find(s => s.name === name && s.branch === (preferBranch || custBranch))
      if (byBranch) return byBranch
      return allLocationsStock.find(s => s.name === name) || null
    }

    const deltas = {} // stockId -> { item, diff }
    const addDelta = (item, diff) => {
      if (!item || !diff) return
      if (!deltas[item.id]) deltas[item.id] = { item, diff: 0 }
      deltas[item.id].diff += diff
    }
    serviceSparesSelection.forEach(ns => {
      const old = oldSpares.find(o => o.name === ns.name)
      const diff = Number(ns.qty) - (old ? Number(old.qty) : 0)
      if (diff !== 0) addDelta(resolveStock(ns.name, ns.id, ns.branch), diff)
    })
    oldSpares.forEach(os => {
      const stillSelected = serviceSparesSelection.find(ns => ns.name === os.name)
      if (!stillSelected) addDelta(resolveStock(os.name, null, null), -Number(os.qty))
    })

    for (const { item, diff } of Object.values(deltas)) {
      try {
        const { data: stockItem, error: fetchError } = await supabase
          .from('stock').select('*').eq('id', item.id).single()
        if (fetchError || !stockItem) {
          console.warn(`Could not fetch stock item ${item.id}:`, fetchError?.message)
          continue
        }
        const before = Number(stockItem.qty) || 0
        const after  = before - diff // diff>0 reduces stock, diff<0 returns stock
        const { error: updateError } = await supabase.from('stock').update({
          qty: after,
          last_updated_by: user.name,
          last_updated_at: new Date().toISOString()
        }).eq('id', item.id)
        if (updateError) {
          console.warn(`Could not update stock for ${stockItem.name}:`, updateError.message)
          continue
        }
        await supabase.from('stock_movements').insert({
          stock_id: item.id,
          stock_name: stockItem.name,
          business: stockItem.business,
          branch: stockItem.branch,
          type: diff > 0 ? 'dispatch' : 'receive',
          qty_change: -diff, // negative when reducing stock, positive when returning
          qty_before: before,
          qty_after: after,
          selling_price: stockItem.selling_price || 0,
          note: `Spares edited for customer ${profile?.cust?.name || ''} (${diff > 0 ? 'used' : 'returned'} ${Math.abs(diff)})`,
          by_name: user.name,
          by_role: user.role
        })
      } catch (err) {
        console.warn(`Could not adjust stock for ${item.name}:`, err.message)
      }
    }

    // Build detailed description
    let detailedDescription = `Spares edited for customer: ${profile?.cust?.name || 'Unknown'}`;
    const changesList = [];
    
    if (added.length > 0) {
      changesList.push(`Added: ${added.join(', ')}`);
    }
    if (updated.length > 0) {
      changesList.push(`Updated: ${updated.join(', ')}`);
    }
    if (removed.length > 0) {
      changesList.push(`Removed: ${removed.join(', ')}`);
    }
    
    if (changesList.length > 0) {
      detailedDescription += ` - ${changesList.join(' | ')}`;
    } else if (serviceSparesSelection.length === 0 && oldSpares.length > 0) {
      detailedDescription += ` - All spares cleared`;
    }
    
    await supabase.from('update_log').insert({
      by_user_id: user.id,
      by_name: user.name,
      by_role: user.role,
      category: 'service_call',
      branch: profile?.cust?.branch || branchFilter,
      description: detailedDescription,
      logged_at: new Date().toISOString()
    })

    setSparesEditModal(null)
    setServiceSparesSelection([])
    if (profile) await openProfile(profile.cust.id)
    load() // refresh customers + stock snapshot so the change is reflected immediately
  }

  // Purifier management
  async function savePurifier() {
    if (!purifierModal || !profile) return
    if (!purifierModal.purifier_model_id || !purifierModal.serial_no) {
      alert('Model and serial number required'); return
    }
    if (purifierModal.id) {
      // Update existing
      await supabase.from('purifiers').update({
        model: purifierModal.purifier_model_id,
        serial_no: purifierModal.serial_no,
        installed_date: purifierModal.installed_date,
        interval_days: purifierModal.interval_days,
        total_services: purifierModal.total_services,
        status: purifierModal.status,
        image_url: purifierModal.image_url,
      }).eq('id', purifierModal.id)
      await supabase.from('update_log').insert({
        by_user_id: user.id, by_name: user.name, by_role: user.role,
        category: 'customer', description: `Updated purifier ${purifierModal.model} (${purifierModal.serial_no}) for ${profile.cust.name}`
      })
    } else {
      // Create new
      const uid = user.id || 'anon'
      const { error } = await supabase.from('purifiers').insert({
        customer_id: profile.cust.id,
        model: purifierModal.purifier_model_id,
        serial_no: purifierModal.serial_no,
        installed_date: purifierModal.installed_date,
        interval_days: purifierModal.interval_days,
        total_services: purifierModal.total_services,
        done_count: 0,
        last_service_date: purifierModal.installed_date,
        status: purifierModal.status,
        image_url: purifierModal.image_url,
        created_by: uid,
      })
      if (!error) {
        await supabase.from('update_log').insert({
          by_user_id: user.id, by_name: user.name, by_role: user.role,
          category: 'customer', description: `New purifier added: ${purifierModal.model} (${purifierModal.serial_no}) for ${profile.cust.name}`
        })
      }
    }
    setPurifierModal(null)
    await openProfile(profile.cust.id)
  }

  async function deletePurifier(pid) {
    if (!confirm('Delete this purifier?')) return
    if (!profile) return
    await supabase.from('purifiers').delete().eq('id', pid)
    await supabase.from('update_log').insert({
      by_user_id: user.id, by_name: user.name, by_role: user.role,
      category: 'customer', description: `Deleted purifier from ${profile.cust.name}`
    })
    await openProfile(profile.cust.id)
  }

  // Mark a purifier service due as complete
  async function markDueComplete(purifierId, dueNumber) {
    if (!profile) return
    const purifier = profile.purifs.find(p => p.id === purifierId)
    if (!purifier) return
    
    // Update done_count in purifier
    const newDoneCount = Math.min(dueNumber, purifier.total_services)
    await supabase.from('purifiers').update({
      done_count: newDoneCount,
      last_service_date: new Date().toISOString().split('T')[0]
    }).eq('id', purifierId)
    
    await supabase.from('update_log').insert({
      by_user_id: user.id, by_name: user.name, by_role: user.role,
      category: 'customer', description: `Marked Due ${dueNumber} complete for ${purifier.model_name} (${purifier.serial_no})`
    })
    
    await openProfile(profile.cust.id)
  }

  const filtered = customers
    .filter(c => filterStatus==='all' ? true : c.status===filterStatus)
    .filter(c => filterSource==='all' ? true : c.source===filterSource)
    .filter(c => filterType==='all' ? true : c.type===filterType)
    .filter(c => {
      const searchTerm = search.toLowerCase().trim()
      if (!searchTerm) return true
      
      // Search in customer name, mobile, ID
      const inCustomer = (
        c.name.toLowerCase().includes(searchTerm) || 
        (c.mobile && c.mobile.toLowerCase().includes(searchTerm)) || 
        (c.customer_id && String(c.customer_id).toLowerCase().includes(searchTerm))
      )
      return inCustomer
    })
    .filter(c => {
      const cabinetTerm = cabinetSearch.toLowerCase().trim()
      if (!cabinetTerm) return true

      // Search the same cabinet names shown in the table (with purifier fallback)
      const names = (c.cabinet_names || []).length > 0
        ? c.cabinet_names
        : (c.purifiers || []).map(p => p.model_name).filter(Boolean)
      return names.some(n => n.toLowerCase().includes(cabinetTerm))
    })
    .filter(c => {
      if (!filterFromDate && !filterToDate) return true
      const customerDate = new Date(c.since)
      if (filterFromDate && customerDate < new Date(filterFromDate)) return false
      if (filterToDate && customerDate > new Date(filterToDate)) return false
      return true
    })
    .sort((a, b) => {
      let aVal, bVal
      
      switch(sortBy) {
        case 'customer_id':
          aVal = parseInt(a.customer_id?.match(/\d+/)?.[0] || '0')
          bVal = parseInt(b.customer_id?.match(/\d+/)?.[0] || '0')
          break
        case 'name':
          aVal = a.name.toLowerCase()
          bVal = b.name.toLowerCase()
          break
        case 'since':
          aVal = new Date(a.since)
          bVal = new Date(b.since)
          break
        case 'mobile':
          aVal = a.mobile
          bVal = b.mobile
          break
        case 'status':
          aVal = a.status
          bVal = b.status
          break
        case 'pending':
          aVal = (a.service_calls||[]).reduce((sum, sc) => sum + Number(sc.pending_amount), 0)
          bVal = (b.service_calls||[]).reduce((sum, sc) => sum + Number(sc.pending_amount), 0)
          break
        case 'last_service':
          aVal = a.last_service_date ? new Date(a.last_service_date) : new Date(0)
          bVal = b.last_service_date ? new Date(b.last_service_date) : new Date(0)
          break
        default:
          return 0
      }
      
      if (aVal < bVal) return sortDir === 'asc' ? -1 : 1
      if (aVal > bVal) return sortDir === 'asc' ? 1 : -1
      return 0
    })

  // Stats - Calculate from filtered results
  const counts = {
    pending: filtered.filter(c=>c.status==='pending').length,
    completed: filtered.filter(c=>c.status==='completed').length,
    rejected: filtered.filter(c=>c.status==='rejected').length,
    online: filtered.filter(c=>c.source==='online').length,
    offline: filtered.filter(c=>c.source==='offline').length,
  }

  // Drag-to-scroll for the wide desktop table (so you can scroll columns with the mouse)
  const tableScrollRef = useRef(null)
  const dragRef = useRef({ down:false, startX:0, startLeft:0, moved:false })
  const onTableDragStart = (e) => {
    if (e.target.closest('button, a, input, select, textarea')) return // keep clicks/inputs working
    const el = tableScrollRef.current
    if (!el) return
    dragRef.current = { down:true, startX:e.pageX, startLeft:el.scrollLeft, moved:false }
  }
  const onTableDragMove = (e) => {
    const st = dragRef.current
    if (!st.down || !tableScrollRef.current) return
    const dx = e.pageX - st.startX
    if (Math.abs(dx) > 3) st.moved = true
    tableScrollRef.current.scrollLeft = st.startLeft - dx
    if (st.moved) e.preventDefault() // prevent text selection while dragging
  }
  const onTableDragEnd = () => { dragRef.current.down = false }

  return (
    <div>
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-3">
          <h1 className="page-title mb-0">Customers</h1>
          <div className="flex rounded-lg overflow-hidden border border-gray-200 text-xs">
            <button onClick={()=>setBranchFilter('all')}
              className={`px-4 py-1.5 font-medium transition-colors ${branchFilter==='all'?'bg-blue-500 text-white':'bg-white text-gray-500 hover:bg-gray-50'}`}>
              👥 All Customers
            </button>
            <button onClick={()=>setBranchFilter('head_office')}
              className={`px-4 py-1.5 font-medium transition-colors ${branchFilter==='head_office'?'bg-purple-500 text-white':'bg-white text-gray-500 hover:bg-gray-50'}`}>
              📦 Head Office
            </button>
            <button onClick={()=>setBranchFilter('branch_1')}
              className={`px-4 py-1.5 font-medium transition-colors ${branchFilter==='branch_1'?'bg-green-500 text-white':'bg-white text-gray-500 hover:bg-gray-50'}`}>
              🏢 Branch 1
            </button>
          </div>
          <div className="flex gap-2 bg-gray-100 p-1 rounded-lg">
            <button
              onClick={() => setActiveTab('b2c')}
              className={`px-4 py-2 rounded-md font-medium transition ${
                activeTab === 'b2c'
                  ? 'bg-brand text-white'
                  : 'text-gray-600 hover:bg-gray-200'
              }`}
            >
              B2C
            </button>
            <button
              onClick={() => setActiveTab('b2b')}
              className={`px-4 py-2 rounded-md font-medium transition ${
                activeTab === 'b2b'
                  ? 'bg-brand text-white'
                  : 'text-gray-600 hover:bg-gray-200'
              }`}
            >
              B2B
            </button>
          </div>
        </div>
        <div className="flex gap-2">
          <input className="input w-44" placeholder="Search name / mobile / ID..." value={search} onChange={e=>setSearch(e.target.value)} />
          {canEdit && <button className="btn-primary btn-sm rounded-lg" onClick={()=>{setFormType('installation'); setForm({ name:'', mobile:'', address:'', area:'', customer_id:'', business_type:activeTab, source:'offline', since: new Date().toISOString().split('T')[0], mention:'', total_amount:'', initial_amount:'', pending_amount:'', purifier_model_id:'', type:'installation', branch: branchFilter === 'all' ? 'branch_1' : branchFilter }); setSelectedCategory(''); setCategorySearch(''); setSelectedSpares([]); setAddModal(true)}}>+ Add customer</button>}
        </div>
      </div>

      {customerLoadError && <div role="alert" className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">{customerLoadError} Sales-linked customers are shown from their sale records where possible.</div>}
      {vendorSalesError && <div role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{vendorSalesError}</div>}

      {/* Status + Source filter + counts */}
      <div className="flex gap-2 mb-4 flex-wrap">
        {[
          { key:'all',       label:`All (${filtered.length})` },
          { key:'pending',   label:`Pending (${counts.pending})`,   cls:'text-amber-700 border-amber-200 bg-amber-50' },
          { key:'completed', label:`Completed (${counts.completed})`, cls:'text-green-700 border-green-200 bg-green-50' },
          { key:'rejected',  label:`Rejected (${counts.rejected})`,  cls:'text-red-700 border-red-200 bg-red-50' },
        ].map(tab=>(
          <button key={tab.key} onClick={()=>setFilter(tab.key)}
            className={`text-xs px-3 py-1.5 rounded-lg border transition-colors
              ${filterStatus===tab.key ? (tab.cls||'bg-brand text-white border-brand') : 'bg-white border-gray-200 text-gray-500 hover:bg-gray-50'}`}>
            {tab.label}
          </button>
        ))}
      </div>
      <div className="flex gap-2 mb-4 flex-wrap items-center">
        <label className="text-xs font-medium text-gray-600">Source:</label>
        {[
          { key:'all', label:`All (${filtered.length})` },
          { key:'online', label:`Online (${counts.online})`, cls:'text-blue-700 border-blue-200 bg-blue-50' },
          { key:'offline', label:`Offline (${counts.offline})`, cls:'text-gray-700 border-gray-200 bg-gray-50' },
        ].map(tab=>(
          <button key={tab.key} onClick={()=>setFilterSource(tab.key)}
            className={`text-xs px-3 py-1.5 rounded-lg border transition-colors
              ${filterSource===tab.key ? (tab.cls||'bg-brand text-white border-brand') : 'bg-white border-gray-200 text-gray-500 hover:bg-gray-50'}`}>
            {tab.label}
          </button>
        ))}
      </div>

      {/* Type filter */}
      <div className="flex gap-2 mb-4 flex-wrap items-center">
        <label className="text-xs font-medium text-gray-600">Customer Type:</label>
        {[
          { key:'all', label:'All' },
          { key:'installation', label:'Installation', cls:'text-purple-700 border-purple-200 bg-purple-50' },
          { key:'service', label:'Service', cls:'text-green-700 border-green-200 bg-green-50' },
          ...(canEdit ? [{ key:'sale', label:'Product sale', cls:'text-blue-700 border-blue-200 bg-blue-50' }] : []),
        ].map(tab=>(
          <button key={tab.key} onClick={()=>setFilterType(tab.key)}
            className={`text-xs px-3 py-1.5 rounded-lg border transition-colors
              ${filterType===tab.key ? (tab.cls||'bg-brand text-white border-brand') : 'bg-white border-gray-200 text-gray-500 hover:bg-gray-50'}`}>
            {tab.label}
          </button>
        ))}
      </div>

      {/* Date filter */}
      <div className="flex gap-2 mb-4 flex-wrap items-center">
        <label className="text-xs font-medium text-gray-600">Customer since:</label>
        <input 
          type="date" 
          className="input text-xs py-1.5 px-2 w-32" 
          placeholder="From date"
          value={filterFromDate}
          onChange={e => setFilterFromDate(e.target.value)}
          title="Filter from this date"
        />
        <span className="text-gray-400">to</span>
        <input 
          type="date" 
          className="input text-xs py-1.5 px-2 w-32" 
          placeholder="To date"
          value={filterToDate}
          onChange={e => setFilterToDate(e.target.value)}
          title="Filter until this date"
        />
        {(filterFromDate || filterToDate) && (
          <button 
            className="text-xs bg-gray-100 text-gray-600 hover:bg-gray-200 px-2 py-1.5 rounded-lg border border-gray-200"
            onClick={() => { setFilterFromDate(''); setFilterToDate('') }}
          >
            Clear dates
          </button>
        )}
      </div>

      {/* Sort options */}
      <div className="flex gap-2 mb-4 flex-wrap items-center">
        <label className="text-xs font-medium text-gray-600">Sort by:</label>
        <select 
          className="input text-xs py-1.5 px-2 w-40" 
          value={sortBy}
          onChange={e => setSortBy(e.target.value)}
        >
          <option value="customer_id">Customer ID</option>
          <option value="name">Name</option>
          <option value="since">Since (Date Joined)</option>
          <option value="mobile">Mobile</option>
          <option value="status">Status</option>
          <option value="pending">Pending Amount</option>
          <option value="last_service">Last Service</option>
          <option value="products">Products Purchased</option>
        </select>
        
        <button
          className={`text-xs px-3 py-1.5 rounded-lg border transition-colors ${
            sortDir === 'asc' 
              ? 'bg-brand text-white border-brand' 
              : 'bg-white border-gray-200 text-gray-600 hover:bg-gray-50'
          }`}
          onClick={() => setSortDir(sortDir === 'asc' ? 'desc' : 'asc')}
          title="Click to toggle sort direction"
        >
          {sortDir === 'asc' ? '↑ Ascending' : '↓ Descending'}
        </button>
      </div>

      {/* Desktop Table View */}
      <p className="hidden md:block text-xs text-gray-400 mb-1">Tip: drag the table left/right (or Shift + scroll) to see more columns</p>
      <div
        ref={tableScrollRef}
        onMouseDown={onTableDragStart}
        onMouseMove={onTableDragMove}
        onMouseUp={onTableDragEnd}
        onMouseLeave={onTableDragEnd}
        className="hidden md:block bg-white border border-gray-100 rounded-xl overflow-auto max-h-[72vh] cursor-grab active:cursor-grabbing [&_thead_th]:sticky [&_thead_th]:top-0 [&_thead_th]:z-10 [&_thead_th]:bg-gray-50"
      >
        <table className="w-full text-xs min-w-max">
          <thead><tr>
            <th className="th">Customer ID</th><th className="th">Name</th><th className="th">Since</th><th className="th">Mobile</th><th className="th">Area</th><th className="th">Address</th><th className="th">Type</th><th className="th">Purchased Products</th><th className="th">Product Sales</th><th className="th">Source</th>
            <th className="th">Last service</th><th className="th">Next service</th>
            <th className="th">Pending ₹</th><th className="th">Payment</th><th className="th">Status</th><th className="th"></th>
          </tr></thead>
          <tbody>
            {filtered.map(c=>{
              const pend   = (c.service_calls||[]).reduce((a,b)=>a+Number(b.pending_amount),0)
              const sorted = (c.service_calls||[]).sort((a,b)=>new Date(b.call_datetime)-new Date(a.call_datetime))
              const lastSvc = sorted[0] ? fmt12(sorted[0].call_datetime) : '—'
              const dueStatus = getServiceDueStatus(c.next_service_due_date)
              return(
                <tr key={c.id} className={`hover:bg-gray-50 ${c.status==='rejected'?'opacity-60':''}`}>
                  <td className="td">
                    <div className="text-sm font-bold text-blue-600 bg-blue-50 px-3 py-2 rounded border border-blue-200 min-w-[80px] text-center">{c.customer_id || '—'}</div>
                  </td>
                  <td className="td">
                    <div className="font-medium">{c.name}</div>
                  </td>
                  <td className="td text-gray-500">{c.since || (c.type === 'sale' ? c.created_at?.slice(0, 10) : '') || '—'}</td>
                  <td className="td">{c.mobile}</td>
                  <td className="td">{c.area}</td>
                  <td className="td">{c.address}</td>
                  <td className="td"><span className={`badge ${c.type==='installation'?'bg-purple-100 text-purple-700 border border-purple-200':c.type==='sale'?'bg-blue-100 text-blue-700 border border-blue-200':'bg-green-100 text-green-700 border border-green-200'}`}>{c.type==='installation'?'📦 Installation':c.type==='sale'?'🛒 Product sale':'🔧 Service'}</span></td>

                  <td className="td text-xs">
                    {(c.service_calls||[]).length > 0 ? (
                      <div className="space-y-1.5 max-w-[200px]">
                        {(c.service_calls||[]).map((s,idx)=>{
                          const items = (s.spares_replaced||'')
                            .replace(/^(installation|service)\s*:\s*/i,'')
                            .split(',').map(x=>x.trim()).filter(Boolean)
                          const first = (items[0] || 'Service').replace(/\s*\(x\d+\)\s*$/i,'')
                          const more = items.length > 1 ? ` +${items.length-1} more` : ''
                          return (
                            <div key={idx} className="border-l-2 border-blue-300 pl-2">
                              <div className="text-blue-600 font-semibold">{fmtM(s.total_amount)}</div>
                              <div className="truncate text-gray-700" title={s.spares_replaced || 'Service'}>{first}{more}</div>
                            </div>
                          )
                        })}
                        <button
                          className="text-blue-500 hover:underline font-medium"
                          onClick={()=>setProductsModal({ name:c.name, customer_id:c.customer_id, calls:(c.service_calls||[]) })}>
                          🛒 View products
                        </button>
                      </div>
                    ) : (
                      <span className="text-gray-400">—</span>
                    )}
                  </td>
                  <td className="td text-xs">
                    {(c.vendor_sales || []).length ? <>
                      <div className="font-semibold text-blue-700">{(c.vendor_sales || []).filter(sale => sale.status === 'completed').length} sales · {fmtM((c.vendor_sales || []).filter(sale => sale.status === 'completed').reduce((sum, sale) => sum + Number(sale.total_amount || 0), 0))}</div>
                      <button className="text-blue-500 hover:underline" onClick={() => openProfile(c.id)}>View sales</button>
                    </> : <span className="text-gray-400">—</span>}
                  </td>
                  <td className="td"><span className={`badge ${SOURCE_COLORS[c.source]||'badge-gray'}`}>{SOURCE_LABELS[c.source]||'Unknown'}</span></td>
                  <td className="td text-gray-400" style={{fontSize:'11px'}}>{lastSvc}</td>
                  <td className="td">
                    {!dueStatus ? <span className="text-gray-400 text-xs">No due date</span> : (
                      <div>
                        <div className="text-xs text-gray-600">{fmtD(c.next_service_due_date)}</div>
                        <span className={`badge ${dueStatus === 'overdue' ? 'badge-danger' : dueStatus === 'due' ? 'badge-warn' : 'badge-ok'}`}>
                          {dueStatus === 'overdue' ? '🔴 Overdue' : dueStatus === 'due' ? '🟡 Due today' : '🟢 Upcoming'}
                        </span>
                      </div>
                    )}
                  </td>
                  <td className="td">
                    {pend>0?<span className="font-medium text-red-500">{fmtM(pend)}</span>:<span className="badge badge-ok">Clear</span>}
                  </td>
                  <td className="td">
                    {(() => {
                      const total = (c.service_calls||[]).reduce((a,b)=>a+Number(b.total_amount||0),0)
                      if (total <= 0) return (c.vendor_sales || []).length
                        ? <span className="text-gray-400">Product sales shown separately</span>
                        : <span className="text-gray-300">—</span>
                      return pend>0
                        ? <span className="badge bg-amber-100 text-amber-700 border border-amber-200">EMI</span>
                        : <span className="badge bg-green-100 text-green-700 border border-green-200">Fully Paid</span>
                    })()}
                  </td>
                  <td className="td">
                    <div>
                      <span className={`badge ${STATUS_COLORS[c.status]||'badge-gray'}`}>{STATUS_LABELS[c.status]||c.status}</span>
                      {c.status_changed_at && <div className="text-gray-400 mt-0.5" style={{fontSize:'10px'}}>{fmt12(c.status_changed_at)}</div>}
                    </div>
                  </td>
                  <td className="td">
                    <div className="flex gap-1 flex-wrap">
                      <button className="text-blue-500 hover:underline text-xs" onClick={()=>openProfile(c.id)}>History</button>
                      {!c.is_sales_only && <button className="text-xs text-indigo-600 hover:underline disabled:opacity-50" disabled={billBusy===c.id} onClick={()=>downloadBill(c)}>
                        {billBusy===c.id ? '…' : '🧾 Bill'}
                      </button>}
                      {canEdit && !c.is_sales_only && (
                        <>
                          <button className="text-xs text-gray-400 hover:text-gray-700 hover:underline"
                            onClick={()=>setStatusModal({id:c.id,status:c.status,note:'',name:c.name})}>
                            Status
                          </button>
                          <button className="text-xs text-green-600 hover:underline"
                            onClick={()=>setEditModal({...c})}>
                            Edit
                          </button>
                          <button className="text-xs text-red-500 hover:underline"
                            onClick={()=>deleteCustomer(c.id, c.name)}>
                            Delete
                          </button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
        {filtered.length===0&&<p className="text-xs text-gray-400 text-center py-6">No customers found</p>}
      </div>

      {/* Mobile Card View */}
      <div className="md:hidden space-y-3">
        {filtered.length===0 ? (
          <p className="text-xs text-gray-400 text-center py-6 bg-white rounded-lg">No customers found</p>
        ) : (
          filtered.map(c=>{
            const pend   = (c.service_calls||[]).reduce((a,b)=>a+Number(b.pending_amount),0)
            const sorted = (c.service_calls||[]).sort((a,b)=>new Date(b.call_datetime)-new Date(a.call_datetime))
            const lastSvc = sorted[0] ? fmt12(sorted[0].call_datetime) : '—'
            const dueStatus = getServiceDueStatus(c.next_service_due_date)
            return(
              <div key={c.id} className={`bg-white border border-gray-100 rounded-lg p-4 ${c.status==='rejected'?'opacity-70':''}`}>
                {/* Header with name and status */}
                <div className="flex justify-between items-start mb-3">
                  <div className="flex-1">
                    <h3 className="font-semibold text-gray-800 text-sm">{c.name}</h3>
                    <p className="text-xs text-gray-600 mt-0.5">{c.mobile}</p>
                  </div>
                  <span className={`badge text-xs ${STATUS_COLORS[c.status]||'badge-gray'}`}>{STATUS_LABELS[c.status]||c.status}</span>
                </div>

                {/* Info grid */}
                <div className="grid grid-cols-2 gap-2 mb-3 pb-3 border-b border-gray-200">
                  <div className="text-xs">
                    <span className="text-gray-600">Area:</span>
                    <p className="font-medium text-gray-800">{c.area}</p>
                  </div>
                  <div className="text-xs">
                    <span className="text-gray-600">Since:</span>
                    <p className="font-medium text-gray-800">{c.since || (c.type === 'sale' ? c.created_at?.slice(0, 10) : '') || '—'}</p>
                  </div>
                  <div className="text-xs">
                    <span className="text-gray-600">Type:</span>
                    <p className={`font-medium ${c.type==='installation'?'text-purple-700':c.type==='sale'?'text-blue-700':'text-green-700'}`}>{c.type==='installation'?'📦 Installation':c.type==='sale'?'🛒 Product sale':'🔧 Service'}</p>
                  </div>
                  <div className="text-xs">
                    <span className="text-gray-600">Source:</span>
                    <p className="font-medium text-gray-800">{SOURCE_LABELS[c.source]||'Unknown'}</p>
                  </div>
                </div>

                {(c.vendor_sales || []).length > 0 && <div className="mb-3 pb-3 border-b border-gray-200 text-xs">
                  <p className="font-semibold text-gray-700">Product sales</p>
                  <p className="mt-1 text-blue-700">{(c.vendor_sales || []).filter(sale => sale.status === 'completed').length} completed · {fmtM((c.vendor_sales || []).filter(sale => sale.status === 'completed').reduce((sum, sale) => sum + Number(sale.total_amount || 0), 0))}</p>
                </div>}

                {/* Service and payment info */}
                <div className="mb-3 pb-3 border-b border-gray-200">
                  <p className="text-xs font-semibold text-gray-700 mb-2">Service Dates:</p>
                  <div className="space-y-1">
                    <div className="flex justify-between text-xs">
                      <span className="text-gray-500">Last service</span>
                      <span className="text-gray-600">{lastSvc}</span>
                    </div>
                    <div className="flex justify-between items-center text-xs">
                      <span className="text-gray-500">Next service</span>
                      {!dueStatus ? <span className="text-gray-400">No due date</span> : (
                        <span className="text-right">
                          <span className="block text-gray-600">{fmtD(c.next_service_due_date)}</span>
                          <span className={`badge ${dueStatus === 'overdue' ? 'badge-danger' : dueStatus === 'due' ? 'badge-warn' : 'badge-ok'}`}>
                            {dueStatus === 'overdue' ? '🔴 Overdue' : dueStatus === 'due' ? '🟡 Due today' : '🟢 Upcoming'}
                          </span>
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Pending amount */}
                <div className="mb-3">
                  <p className="text-xs font-semibold text-gray-700 mb-1">Pending Amount:</p>
                  <p className={`text-lg font-bold ${pend>0?'text-red-500':'text-green-600'}`}>
                    {pend>0?fmtM(pend):'Clear'}
                  </p>
                </div>

                {/* Action buttons */}
                <div className="flex gap-2 flex-wrap pt-3 border-t border-gray-200">
                  <button className="text-xs bg-blue-50 text-blue-700 border border-blue-200 rounded px-3 py-1.5 hover:bg-blue-100 font-medium" onClick={()=>openProfile(c.id)}>History</button>
                  {!c.is_sales_only && <button className="text-xs bg-indigo-50 text-indigo-700 border border-indigo-200 rounded px-3 py-1.5 hover:bg-indigo-100 font-medium disabled:opacity-50" disabled={billBusy===c.id} onClick={()=>downloadBill(c)}>
                    {billBusy===c.id ? 'Generating…' : '🧾 Download Bill'}
                  </button>}
                  {canEdit && !c.is_sales_only && (
                    <>
                      <button className="text-xs bg-gray-50 text-gray-700 border border-gray-200 rounded px-3 py-1.5 hover:bg-gray-100" onClick={()=>setStatusModal({id:c.id,status:c.status,note:'',name:c.name})}>Status</button>
                      <button className="text-xs bg-green-50 text-green-700 border border-green-200 rounded px-3 py-1.5 hover:bg-green-100 font-medium" onClick={()=>setEditModal({...c})}>Edit</button>
                      <button className="text-xs bg-red-50 text-red-700 border border-red-200 rounded px-3 py-1.5 hover:bg-red-100" onClick={()=>deleteCustomer(c.id, c.name)}>Delete</button>
                    </>
                  )}
                </div>
              </div>
            )
          })
        )}
      </div>

      {/* Purchased products detail modal */}
      {productsModal&&(
        <Modal title={`Purchased products — ${productsModal.name}${productsModal.customer_id ? ` (${productsModal.customer_id})` : ''}`} onClose={()=>setProductsModal(null)} size="lg">
          <div className="space-y-3">
            {(productsModal.calls||[]).length === 0 && (
              <p className="text-sm text-gray-400">No products recorded.</p>
            )}
            {(productsModal.calls||[])
              .slice()
              .sort((a,b)=>new Date(b.call_datetime)-new Date(a.call_datetime))
              .map((s,idx)=>{
                const isService = /^\s*service\s*:/i.test(s.spares_replaced||'')
                const items = (s.spares_replaced||'')
                  .replace(/^(installation|service)\s*:\s*/i,'')
                  .split(',').map(x=>x.trim()).filter(Boolean)
                return (
                  <div key={idx} className="border border-gray-200 rounded-lg p-3">
                    <div className="flex items-center justify-between mb-2">
                      <span className={`badge ${isService?'bg-green-100 text-green-700 border border-green-200':'bg-purple-100 text-purple-700 border border-purple-200'}`}>
                        {isService?'🔧 Service':'📦 Installation'}
                      </span>
                      <span className="text-blue-600 font-semibold text-sm">{fmtM(s.total_amount)}</span>
                    </div>
                    <div className="text-xs text-gray-400 mb-2">{fmt12(s.call_datetime)}</div>
                    {items.length > 0 ? (
                      <ul className="space-y-1">
                        {items.map((it,i)=>{
                          const qty  = (it.match(/\(x(\d+)\)/i)||[])[0] || ''
                          const name = it.replace(/\s*\(x\d+\)\s*$/i,'')
                          return (
                            <li key={i} className="flex justify-between items-center text-sm border-b border-gray-100 pb-1 last:border-0">
                              <span className="text-gray-700">{name}</span>
                              {qty && <span className="text-gray-400 text-xs whitespace-nowrap ml-2">{qty}</span>}
                            </li>
                          )
                        })}
                      </ul>
                    ) : (
                      <p className="text-sm text-gray-400">No items listed.</p>
                    )}
                  </div>
                )
              })}
          </div>
          <ModalFooter>
            <button className="btn" onClick={()=>setProductsModal(null)}>Close</button>
          </ModalFooter>
        </Modal>
      )}

      {/* Add customer modal */}
      {addModal&&(
        <Modal title={`Add ${activeTab.toUpperCase()} customer`} onClose={()=>{setAddModal(false); setSelectedCategory(''); setCategorySearch(''); setSelectedSpares([])}}>
          <div className="space-y-4">
            {/* Type Selection */}
            <div>
              <label className="label font-bold mb-2">Select Type</label>
              <div className="grid grid-cols-2 gap-2">
                <button 
                  onClick={() => setFormType('installation')}
                  className={`py-3 px-4 rounded-lg border-2 font-medium transition-colors text-sm
                    ${formType === 'installation' 
                      ? 'bg-blue-50 border-blue-500 text-blue-700' 
                      : 'bg-white border-gray-200 text-gray-600 hover:bg-gray-50'}`}
                >
                  📦 Installation
                  <div className="text-xs font-normal text-gray-500 mt-1">Buy new purifier system</div>
                </button>
                <button 
                  onClick={() => setFormType('service')}
                  className={`py-3 px-4 rounded-lg border-2 font-medium transition-colors text-sm
                    ${formType === 'service' 
                      ? 'bg-green-50 border-green-500 text-green-700' 
                      : 'bg-white border-gray-200 text-gray-600 hover:bg-gray-50'}`}
                >
                  🔧 Service
                  <div className="text-xs font-normal text-gray-500 mt-1">Existing customer for service</div>
                </button>
              </div>
            </div>

            {/* Basic Customer Info */}
            <div className="grid grid-cols-2 gap-3">
              <div><label className="label">Name</label><input className="input" value={form.name} onChange={e=>setForm(f=>({...f,name:e.target.value}))}/></div>
              <div><label className="label">Customer ID (Auto-generated)</label><input className="input" value={form.customer_id} onChange={e=>setForm(f=>({...f,customer_id:e.target.value}))} placeholder="Auto-generated"/></div>
              <div><label className="label">Mobile</label><input className="input" value={form.mobile} onChange={e=>setForm(f=>({...f,mobile:e.target.value}))}/></div>
              <div><label className="label">Area</label><input className="input" value={form.area} onChange={e=>setForm(f=>({...f,area:e.target.value}))}/></div>
              <div><label className="label">Source</label>
                <select className="input" value={form.source} onChange={e=>setForm(f=>({...f,source:e.target.value}))}>
                  <option value="offline">Offline</option>
                  <option value="online">Online</option>
                </select>
              </div>
              <div><label className="label">Customer since</label><input type="date" className="input" value={form.since} onChange={e=>setForm(f=>({...f,since:e.target.value}))}/></div>
              <div><label className="label">GST Number (optional)</label><input className="input" value={form.gst_number} onChange={e=>setForm(f=>({...f,gst_number:e.target.value}))} placeholder="e.g. 33ABCDE1234F1Z5"/></div>
              <div className="col-span-2"><label className="label">Address</label><input className="input" value={form.address} onChange={e=>setForm(f=>({...f,address:e.target.value}))}/></div>
            </div>


            {formType === 'installation' && (
              <div className="bg-blue-50 border border-blue-200 rounded-lg p-4 space-y-3">
                <div className="font-medium text-blue-900 text-sm">📦 Select Spare Parts from Inventory (with quantities)</div>
                
                {/* Category Selection Buttons */}
                <div>
                  <label className="label text-sm font-semibold mb-2">Choose Category:</label>
                  <div className="flex flex-wrap gap-2">
                    {(() => {
                      // Build category buttons from the categories actually present in inventory,
                      // so any category (e.g. "Fully Automatic Water Level Controller") shows up reliably.
                      const preferred = ['Cabinet', 'Filter', 'Fittings & Accessories', 'Pump & Electrical', 'Fully Automatic Water Level Controller']
                      const present = [...new Set(allLocationsStock.map(i => i.category).filter(Boolean))]
                      const cats = [
                        ...preferred.filter(c => present.includes(c)),
                        ...present.filter(c => !preferred.includes(c)).sort(),
                      ]
                      return cats.map(cat => (
                        <button
                          key={cat}
                          onClick={() => {setSelectedCategory(cat); setCategorySearch('')}}
                          className={`px-4 py-2 rounded-lg text-sm font-medium transition-all ${
                            selectedCategory === cat
                              ? 'bg-blue-600 text-white shadow-md'
                              : 'bg-white border-2 border-blue-300 text-blue-600 hover:bg-blue-50'
                          }`}
                        >
                          {cat}
                        </button>
                      ))
                    })()}
                  </div>
                </div>

                {/* Search Bar - Shows after category selection */}
                {selectedCategory && (
                  <div>
                    <input 
                      type="text" 
                      className="input w-full" 
                      placeholder={`Search in ${selectedCategory}...`}
                      value={categorySearch}
                      onChange={e => setCategorySearch(e.target.value)}
                    />
                  </div>
                )}

                {/* Inventory Table - Selected Category Only */}
                {selectedCategory && (
                  <div className="bg-white rounded-lg border border-blue-200 overflow-hidden">
                    <div className="bg-blue-100 px-3 py-2 font-semibold text-sm text-blue-900">{selectedCategory}</div>
                    
                    {(() => {
                      let categoryItems = allLocationsStock.filter(item => item.category === selectedCategory);
                      // Filter by search text if provided
                      if (categorySearch) {
                        categoryItems = categoryItems.filter(item => 
                          item.name.toLowerCase().includes(categorySearch.toLowerCase())
                        );
                      }
                      
                      return categoryItems.length > 0 ? (
                        <div className="overflow-x-auto">
                          <table className="w-full text-xs">
                            <thead>
                              <tr className="bg-blue-50 border-b border-blue-200">
                                <th className="px-3 py-2 text-left font-semibold text-gray-700">Item Name</th>
                                <th className="px-3 py-2 text-center font-semibold text-gray-700">Location</th>
                                <th className="px-3 py-2 text-center font-semibold text-gray-700">Qty</th>
                                <th className="px-3 py-2 text-center font-semibold text-gray-700">Select Qty</th>
                              </tr>
                            </thead>
                            <tbody>
                              {categoryItems.map((item) => {
                                const existing = selectedSpares.find(s => s.id === item.id);
                                const selectedQty = existing ? existing.qty : 0;
                                const locationLabel = item.branch === 'head_office' ? '📦 HEAD' : '🏢 BR1';
                                
                                const outOfStock = (Number(item.qty) || 0) <= 0;
                                return (
                                  <tr key={`${item.id}-${item.branch}`} className={`border-b border-gray-200 transition ${outOfStock ? 'opacity-50' : 'hover:bg-blue-50'}`}>
                                    <td className="px-3 py-2 text-gray-800 font-medium">{item.name}</td>
                                    <td className="px-3 py-2 text-center text-gray-600">{locationLabel}</td>
                                    <td className={`px-3 py-2 text-center font-semibold ${outOfStock ? 'text-red-500' : ''}`}>{item.qty}</td>
                                    <td className="px-3 py-2 text-center">
                                      {outOfStock ? (
                                        <span className="text-xs text-red-500 font-medium whitespace-nowrap">Out of stock</span>
                                      ) : (
                                      <input
                                        type="number"
                                        min="0"
                                        max={item.qty}
                                        value={selectedQty}
                                        onChange={e => {
                                          let newQty = parseInt(e.target.value) || 0;
                                          if (newQty > item.qty) newQty = item.qty; // can't exceed available stock
                                          if (newQty <= 0) {
                                            setSelectedSpares(s => s.filter(x => x.id !== item.id));
                                          } else {
                                            setSelectedSpares(s => {
                                              const exists = s.find(x => x.id === item.id);
                                              if (exists) {
                                                return s.map(x => x.id === item.id ? {...x, qty: newQty} : x);
                                              } else {
                                                return [...s, {id: item.id, name: item.name, qty: newQty, branch: item.branch, category: item.category}];
                                              }
                                            });
                                          }
                                        }}
                                        className="input w-12 text-center text-sm py-1"
                                        placeholder="0"
                                      />
                                      )}
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      ) : (
                        <div className="px-3 py-8 text-xs text-gray-400 text-center">No items found</div>
                      );
                    })()}
                  </div>
                )}

                {!selectedCategory && (
                  <div className="text-xs text-gray-500 text-center py-4">Select a category to view items</div>
                )}

                {/* Display Selected Spares Summary */}
                {selectedSpares.length > 0 && (
                  <div className="bg-white rounded-lg p-3 border border-blue-100">
                    <div className="text-xs font-bold text-gray-700 mb-2">✓ Selected Spares ({selectedSpares.length}):</div>
                    <div className="space-y-1 max-h-48 overflow-y-auto">
                      {selectedSpares.map((spare, idx) => (
                        <div key={idx} className="flex justify-between items-center text-sm px-2 py-1 bg-blue-50 rounded">
                          <span className="font-medium text-gray-800">{spare.name}</span>
                          <div className="flex gap-2 items-center">
                            <span className="bg-blue-100 text-blue-700 px-2 py-0.5 rounded text-xs font-semibold">{spare.qty}x</span>
                            <button
                              onClick={() => setSelectedSpares(s => s.filter(x => x.id !== spare.id))}
                              className="text-red-500 hover:text-red-700 text-xs hover:underline"
                            >
                              ✕ Remove
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Installation: Amount Fields */}
            {formType === 'installation' && canEdit && (
              <div className="bg-blue-50 border border-blue-200 rounded-lg p-3 space-y-3">
                <div className="font-medium text-blue-900 text-sm">💰 Purifier Installation Amount</div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="label">Total Amount ₹</label>
                    <input type="number" className="input" placeholder="0" value={form.total_amount} onChange={e=>setForm(f=>({...f,total_amount:e.target.value}))}/>
                  </div>
                  <div>
                    <label className="label">Initial Paid ₹</label>
                    <input type="number" className="input" placeholder="0" value={form.initial_amount} onChange={e=>setForm(f=>({...f,initial_amount:e.target.value}))}/>
                  </div>
                </div>
                <div className="text-xs text-blue-700 bg-white rounded p-2">
                  <strong>Pending:</strong> {fmtM(Math.max(0, (Number(form.total_amount) || 0) - (Number(form.initial_amount) || 0)))}
                </div>
              </div>
            )}

            {/* Service: Info */}
            {formType === 'service' && (
              <div className="bg-green-50 border border-green-200 rounded-lg p-3">
                <div className="text-sm text-green-900">
                  ✓ Technician will use components from bag inventory during service calls
                </div>
              </div>
            )}

            <div>
              <label className="label">Business Type</label>
              <div className="flex gap-2">
                <button onClick={()=>setForm(f=>({...f,business_type:'b2c'}))} className={`px-4 py-2 rounded-lg border text-sm ${form.business_type==='b2c'?'bg-brand text-white border-brand':'bg-white text-gray-600 border-gray-200'}`}>B2C</button>
                <button onClick={()=>setForm(f=>({...f,business_type:'b2b'}))} className={`px-4 py-2 rounded-lg border text-sm ${form.business_type==='b2b'?'bg-brand text-white border-brand':'bg-white text-gray-600 border-gray-200'}`}>B2B</button>
              </div>
            </div>

            <div>
              <label className="label">🏢 Branch</label>
              <div className="flex gap-2">
                <button onClick={()=>setForm(f=>({...f,branch:'head_office'}))} className={`flex-1 px-4 py-2 rounded-lg border text-sm font-medium ${form.branch==='head_office'?'bg-purple-500 text-white border-purple-500':'bg-white text-gray-600 border-gray-200 hover:bg-gray-50'}`}>
                  📦 Head Office
                </button>
                <button onClick={()=>setForm(f=>({...f,branch:'branch_1'}))} className={`flex-1 px-4 py-2 rounded-lg border text-sm font-medium ${form.branch==='branch_1'?'bg-green-500 text-white border-green-500':'bg-white text-gray-600 border-gray-200 hover:bg-gray-50'}`}>
                  🏢 Branch 1
                </button>
              </div>
            </div>
          </div>
          <ModalFooter>
            <button className="btn" onClick={()=>{setAddModal(false); setSelectedCategory(''); setCategorySearch(''); setSelectedSpares([])}}>Cancel</button>
            <button className="btn-primary rounded-lg px-4 py-1.5 text-sm" onClick={addCustomer}>Save</button>
          </ModalFooter>
        </Modal>
      )}

      {/* Edit customer modal */}
      {editModal&&(
        <Modal title={`Edit customer: ${editModal.name}`} onClose={()=>setEditModal(null)}>
          <div className="grid grid-cols-2 gap-3">
            <div><label className="label">Name</label><input className="input" value={editModal.name} onChange={e=>setEditModal(m=>({...m,name:e.target.value}))}/></div>
            <div><label className="label">Customer ID</label><input className="input" value={editModal.customer_id||''} onChange={e=>setEditModal(m=>({...m,customer_id:e.target.value}))}/></div>
            <div><label className="label">Mobile</label><input className="input" value={editModal.mobile} onChange={e=>setEditModal(m=>({...m,mobile:e.target.value}))}/></div>
            <div><label className="label">Area</label><input className="input" value={editModal.area} onChange={e=>setEditModal(m=>({...m,area:e.target.value}))}/></div>
            <div><label className="label">Source</label>
              <select className="input" value={editModal.source||'offline'} onChange={e=>setEditModal(m=>({...m,source:e.target.value}))}>
                <option value="offline">Offline</option>
                <option value="online">Online</option>
              </select>
            </div>
            <div><label className="label">Customer since</label><input type="date" className="input" value={editModal.since} onChange={e=>setEditModal(m=>({...m,since:e.target.value}))}/></div>
            <div><label className="label">GST Number (optional)</label><input className="input" value={editModal.gst_number||''} onChange={e=>setEditModal(m=>({...m,gst_number:e.target.value}))} placeholder="e.g. 33ABCDE1234F1Z5"/></div>
            <div className="col-span-2"><label className="label">Address</label><input className="input" value={editModal.address||''} onChange={e=>setEditModal(m=>({...m,address:e.target.value}))}/></div>
            {canEdit && (
              <>
                <div>
                  <label className="label">Total Amount ₹</label>
                  <input type="number" className="input" placeholder="0" value={editModal.total_amount||''} onChange={e=>{
                    const total = Number(e.target.value) || 0;
                    const initial = Number(editModal.initial_amount) || 0;
                    setEditModal(m=>({...m, total_amount: e.target.value, pending_amount: total - initial}));
                  }}/>
                </div>
                <div>
                  <label className="label">Initial Amount Paid ₹</label>
                  <input type="number" className="input" placeholder="0" value={editModal.initial_amount||''} onChange={e=>{
                    const initial = Number(e.target.value) || 0;
                    const total = Number(editModal.total_amount) || 0;
                    setEditModal(m=>({...m, initial_amount: e.target.value, pending_amount: total - initial}));
                  }}/>
                </div>
                <div className="col-span-2 bg-blue-50 border border-blue-200 rounded p-2 text-xs text-blue-700">
                  <div><strong>Pending Amount:</strong> {fmtM(Math.max(0, (Number(editModal.total_amount) || 0) - (Number(editModal.initial_amount) || 0)))}</div>
                  <div className="text-gray-600 mt-1">Auto-calculated: Total - Initial = Pending</div>
                </div>
              </>
            )}
            <div className="col-span-2">
              <label className="label">Business Type</label>
              <div className="flex gap-2">
                <button onClick={()=>setEditModal(m=>({...m,business_type:'b2c'}))} className={`px-4 py-2 rounded-lg border text-sm ${editModal.business_type==='b2c'?'bg-brand text-white border-brand':'bg-white text-gray-600 border-gray-200'}`}>B2C</button>
                <button onClick={()=>setEditModal(m=>({...m,business_type:'b2b'}))} className={`px-4 py-2 rounded-lg border text-sm ${editModal.business_type==='b2b'?'bg-brand text-white border-brand':'bg-white text-gray-600 border-gray-200'}`}>B2B</button>
              </div>
            </div>
            <div className="col-span-2">
              <label className="label">Customer Type</label>
              <div className="flex gap-2">
                <button onClick={()=>setEditModal(m=>({...m,type:'installation'}))} className={`px-4 py-2 rounded-lg border text-sm ${editModal.type==='installation'?'bg-purple-500 text-white border-purple-500':'bg-white text-gray-600 border-gray-200'}`}>📦 Installation</button>
                <button onClick={()=>setEditModal(m=>({...m,type:'service'}))} className={`px-4 py-2 rounded-lg border text-sm ${editModal.type==='service'?'bg-green-500 text-white border-green-500':'bg-white text-gray-600 border-gray-200'}`}>🔧 Service</button>
              </div>
            </div>
          </div>
          <ModalFooter>
            <button className="btn" onClick={()=>setEditModal(null)}>Cancel</button>
            <button className="btn-primary rounded-lg px-4 py-1.5 text-sm" onClick={editCustomer}>Update</button>
          </ModalFooter>
        </Modal>
      )}

      {/* Status change modal */}
      {statusModal&&(
        <Modal title={`Change status: ${statusModal.name}`} onClose={()=>setStatusModal(null)} size="sm">
          <div className="space-y-3">
            <div>
              <label className="label">New status</label>
              <div className="grid grid-cols-3 gap-2">
                {['pending','completed','rejected'].map(s=>(
                  <button key={s} onClick={()=>setStatusModal(m=>({...m,status:s}))}
                    className={`text-xs py-2 rounded-lg border font-medium transition-colors
                      ${statusModal.status===s
                        ? s==='completed'?'bg-green-500 text-white border-green-500':s==='rejected'?'bg-red-500 text-white border-red-500':'bg-amber-500 text-white border-amber-500'
                        : 'bg-white text-gray-500 border-gray-200 hover:bg-gray-50'}`}>
                    {STATUS_LABELS[s]}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label className="label">Note (optional)</label>
              <input className="input" placeholder="Reason for status change..." value={statusModal.note} onChange={e=>setStatusModal(m=>({...m,note:e.target.value}))}/>
            </div>
            <div className="bg-gray-50 rounded p-2 text-xs text-gray-500">
              Change will be saved with your name and current date &amp; time: <strong>{fmt12(new Date().toISOString())}</strong>
            </div>
          </div>
          <ModalFooter>
            <button className="btn" onClick={()=>setStatusModal(null)}>Cancel</button>
            <button className="btn-primary rounded-lg px-4 py-1.5 text-sm" onClick={saveStatus}>Save</button>
          </ModalFooter>
        </Modal>
      )}

      {/* Edit payment modal */}
      {payModal&&(
        <Modal title="Edit payment" onClose={()=>setPayModal(null)}>
          <div className="bg-gray-50 rounded-lg p-3 mb-3 text-xs space-y-0.5">
            <div><span className="text-gray-400">Date:</span> {fmt12(payModal.call_datetime)}</div>
            <div><span className="text-gray-400">Total:</span> <strong>{fmtM(payModal.total_amount)}</strong></div>
          </div>
          <div className="space-y-3">
            <div>
              <label className="label">Amount received ₹</label>
              <input type="number" className="input" value={payModal.received_amount} onChange={e=>setPayModal(m=>({...m,received_amount:e.target.value}))}/>
            </div>
            <div className="bg-gray-50 rounded-lg p-3 text-xs flex gap-5">
              <span>Total: <strong>{fmtM(payModal.total_amount)}</strong></span>
              <span>Received: <strong className="text-green-700">{fmtM(Number(payModal.received_amount)||0)}</strong></span>
              <span>Remaining: <strong className={Math.max(0,payModal.total_amount-(Number(payModal.received_amount)||0))>0?'text-red-500':'text-green-700'}>
                {fmtM(Math.max(0,payModal.total_amount-(Number(payModal.received_amount)||0)))}
              </strong></span>
            </div>
            <div>
              <label className="label">Payment mode</label>
              <select className="input" value={payModal.payment_mode} onChange={e=>setPayModal(m=>({...m,payment_mode:e.target.value}))}>
                <option>CASH</option><option>ONLINE</option><option>CHEQUE</option>
              </select>
            </div>
            {canSeeNotes&&(
              <div>
                <label className="label">Admin note</label>
                <textarea className="input resize-none" rows={2} value={payModal.admin_note} onChange={e=>setPayModal(m=>({...m,admin_note:e.target.value}))}/>
              </div>
            )}
          </div>
          <ModalFooter>
            <button className="btn" onClick={()=>setPayModal(null)}>Cancel</button>
            <button className="btn-primary rounded-lg px-4 py-1.5 text-sm" onClick={savePayment}>Save</button>
          </ModalFooter>
        </Modal>
      )}

      {/* Full profile modal */}
      {profile&&(
        <Modal title={`${profile.cust?.name} — Full Profile`} onClose={closeCustomerProfile} size="lg">
          <div className="grid grid-cols-3 gap-3 mb-4">
            {[
              {label:'Total spent',value:fmtM(profile.svcs.reduce((a,b)=>a+Number(b.total_amount||0),0)),color:'text-blue-600',bg:'bg-blue-50'},
              {label:'Service calls',value:profile.svcs.length,color:'text-gray-800',bg:'bg-gray-50'},
              {label:'Pending',value:fmtM(profile.svcs.reduce((a,b)=>a+Number(b.pending_amount||0),0)),color:profile.svcs.reduce((a,b)=>a+Number(b.pending_amount||0),0)>0?'text-red-500':'text-green-700',bg:profile.svcs.reduce((a,b)=>a+Number(b.pending_amount||0),0)>0?'bg-red-50':'bg-gray-50'},
            ].map(m=>(
              <div key={m.label} className={`${m.bg} rounded-lg p-3 text-center`}>
                <div className="text-xs text-gray-500 mb-1">{m.label}</div>
                <div className={`text-lg font-medium ${m.color}`}>{m.value}</div>
              </div>
            ))}
          </div>

          <div className="flex items-center gap-3 mb-3">
            <p className="text-xs text-gray-500 flex-1">{profile.cust?.address} · {profile.cust?.area} · {profile.cust?.mobile} · Since {profile.cust?.since}</p>
            <div>
              <span className={`badge ${STATUS_COLORS[profile.cust?.status]||'badge-gray'}`}>{STATUS_LABELS[profile.cust?.status]}</span>
              {profile.cust?.status_changed_at && <div className="text-gray-400 mt-0.5" style={{fontSize:'10px'}}>{fmt12(profile.cust.status_changed_at)}</div>}
            </div>
            {canEdit && !profile.cust?.is_sales_only&&(
              <button className="btn btn-sm" onClick={()=>setStatusModal({id:profile.cust.id,status:profile.cust.status,note:'',name:profile.cust.name})}>
                Change status
              </button>
            )}
          </div>

          {(profile.cust?.vendor_sales || []).length > 0 && <section className="mb-5 rounded-lg border border-blue-100 bg-blue-50/40 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <h3 className="section-title mb-0">Vendor product sales</h3>
              <div className="text-sm font-semibold text-blue-700">
                {(profile.cust.vendor_sales || []).filter(sale => sale.status === 'completed').length} completed · {fmtM((profile.cust.vendor_sales || []).filter(sale => sale.status === 'completed').reduce((sum, sale) => sum + Number(sale.total_amount || 0), 0))}
              </div>
            </div>
            <div className="overflow-x-auto rounded-lg bg-white">
              <table className="w-full text-xs min-w-[850px]">
                <thead><tr className="bg-gray-50 text-left"><th className="th">Sale ID</th><th className="th">Date</th><th className="th">Product</th><th className="th">Vendor</th><th className="th">Quantity</th><th className="th">Selling price</th><th className="th">Total</th><th className="th">Status</th></tr></thead>
                <tbody>{(profile.cust.vendor_sales || []).flatMap(sale => (sale.items || []).map(item => (
                  <tr key={item.id} className="border-t border-gray-100">
                    <td className="td font-mono">{sale.id.slice(0, 8).toUpperCase()}</td>
                    <td className="td whitespace-nowrap">{fmt12(sale.created_at)}</td>
                    <td className="td">{item.product_name}</td>
                    <td className="td">{item.vendor_name}</td>
                    <td className="td">{item.quantity}</td>
                    <td className="td">{fmtM(item.selling_price)}</td>
                    <td className="td font-medium">{fmtM(item.total_amount)}</td>
                    <td className="td"><span className={`badge ${sale.status === 'completed' ? 'badge-ok' : 'badge-gray'}`}>{sale.status}</span></td>
                  </tr>
                )))}</tbody>
              </table>
            </div>
          </section>}

          {/* Purifiers & "Components Used" sections removed — payments shown in Payment History above */}

          {/* Service Summary */}
          {(profile.cust?.last_service_date || profile.cust?.next_service_due_date) && (
            <div className="mb-4 bg-gradient-to-r from-blue-50 to-purple-50 border border-blue-200 rounded-lg p-4">
              <div className="section-title mb-3">Last Service Summary</div>
              <div className="grid grid-cols-2 gap-3">
                <div className="bg-white rounded p-2">
                  <div className="text-xs text-gray-500">Last Service Date</div>
                  <div className="text-sm font-bold text-blue-600">{fmt12(profile.cust.last_service_date)}</div>
                </div>
                <div className="bg-white rounded p-2">
                  <div className="text-xs text-gray-500">Days Since Service</div>
                  <div className="text-sm font-bold text-purple-600">
                    {profile.cust.last_service_date
                      ? `${Math.floor((new Date() - new Date(profile.cust.last_service_date)) / (1000 * 60 * 60 * 24))} days`
                      : '—'}
                  </div>
                </div>
                <div className="bg-white rounded p-2">
                  <div className="text-xs text-gray-500">Next Service Due</div>
                  <div className="text-sm font-bold text-indigo-600">
                    {fmtD(profile.cust.next_service_due_date)}
                  </div>
                </div>
              </div>
              {(() => {
                const dueStatus = getServiceDueStatus(profile.cust.next_service_due_date)
                return (
                  <div className="mt-3 p-2 rounded bg-white text-xs">
                    {!dueStatus ? (
                      <div className="text-gray-500 font-medium">Next service due date is not available</div>
                    ) : dueStatus === 'overdue' ? (
                      <div className="text-red-600 font-medium">🔴 Service overdue - follow-up required</div>
                    ) : dueStatus === 'due' ? (
                      <div className="text-amber-700 font-medium">🟡 Service is due today</div>
                    ) : (
                      <div className="text-green-700 font-medium">🟢 Service is due on {fmtD(profile.cust.next_service_due_date)}</div>
                    )}
                  </div>
                )
              })()}
            </div>
          )}

          {/* Payment History (EMI) */}
          <div className="section-title">Payment History ({(profile.payments||[]).length})</div>
          <div className="mb-4">
            {(profile.payments||[]).length === 0 ? (
              <p className="text-xs text-gray-400">No payments recorded yet</p>
            ) : (
              <div className="space-y-1.5">
                {(profile.payments||[]).map(p => (
                  <div key={p.id} className="flex items-center justify-between gap-2 bg-green-50 border border-green-100 rounded px-3 py-2 text-xs">
                    <div>
                      <span className="font-semibold text-green-700">{fmtM(p.amount)}</span>
                      <span className="text-gray-500"> · {p.mode || 'CASH'}{p.due_number ? ` · Due ${p.due_number}` : ''}</span>
                    </div>
                    <div className="text-gray-400 text-right">{fmt12(p.paid_at)}{p.collected_by_name ? ` · ${p.collected_by_name}` : ''}</div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="section-title">Service timeline ({profile.svcs.length})</div>
          <div className="pl-4 border-l-2 border-blue-100 space-y-3">
            {profile.svcs.length===0&&<p className="text-xs text-gray-400">No service history yet</p>}
            {profile.svcs.map(s=>{
              const isPending = Number(s.pending_amount)>0
              return(
                <div key={s.id} className="relative">
                  <div className={`absolute -left-5 top-1 w-2.5 h-2.5 rounded-full border-2 border-white ${s.status==='complete'?'bg-brand':'bg-amber-400'}`}/>
                  <div className="text-xs text-gray-400">{fmt12(s.call_datetime)} · {s.app_users?.name}</div>
                  <div className="text-xs font-medium">
                    {s.spares_replaced||'Service'} → <span className="text-blue-600">{fmtM(s.total_amount)}</span>
                    {isPending&&<span className="text-red-500"> ({fmtM(s.pending_amount)} pending)</span>}
                    {s.status==='complete'&&s.completed_at&&<span className="text-green-600 ml-1 font-normal">✓ paid {fmt12(s.completed_at)}</span>}
                  </div>
                  
                  {/* Components Details for this Service */}
                  {s.spares_replaced && (
                    <div className="mt-2 bg-orange-50 border border-orange-100 rounded p-2 text-xs">
                      <div className="font-semibold text-orange-900 mb-1">📦 Components Used:</div>
                      <div className="space-y-1">
                        {s.spares_replaced.split(',').map((item, idx) => {
                          const itemName = item.trim().replace(/\(x\d+\)$/, '').trim();
                          const matchedComponent = allLocationsStock.find(c => c.name && c.name.toLowerCase() === itemName.toLowerCase());
                          return (
                            <div key={idx} className="flex justify-between items-start bg-white rounded p-1.5 border border-orange-100">
                              <div>
                                <div className="font-medium text-gray-800">{item.trim()}</div>
                                {matchedComponent && (
                                  <div className="text-gray-600 mt-0.5 space-y-0.5">
                                    <div><span className="font-semibold">Category:</span> {matchedComponent.category}</div>
                                    <div><span className="font-semibold">Selling Price:</span> <span className="text-orange-600 font-bold">₹{matchedComponent.selling_price}</span></div>
                                    {matchedComponent.cost_price && <div><span className="font-semibold">Cost:</span> ₹{matchedComponent.cost_price}</div>}
                                  </div>
                                )}
                                {!matchedComponent && <div className="text-gray-400 italic text-xs mt-1">Component details not found in inventory</div>}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                  
                  {s.admin_note&&canSeeNotes&&<div className="mt-1 text-xs bg-amber-50 border-l-2 border-amber-400 px-2 py-1 text-gray-600">{s.admin_note}</div>}
                  {canEdit&&(
                    <div className="flex gap-2 mt-1 relative">
                      {isPending&&(
                        <>
                          <button className="text-xs bg-green-50 text-green-700 border border-green-200 rounded px-2 py-0.5 hover:bg-green-100"
                            onClick={()=>markFullyPaid(s.id,Number(s.total_amount),profile.cust.id,Number(s.received_amount),profile.cust?.name,profile.cust?.mobile)}>
                            Mark fully paid
                          </button>
                          <button className="text-xs bg-blue-50 text-blue-700 border border-blue-200 rounded px-2 py-0.5 hover:bg-blue-100"
                            onClick={()=>setPayModal({id:s.id,total_amount:Number(s.total_amount),received_amount:Number(s.received_amount),_prevReceived:Number(s.received_amount),pending_amount:Number(s.pending_amount),payment_mode:s.payment_mode||'CASH',admin_note:s.admin_note||'',call_datetime:s.call_datetime,cust_name:profile.cust?.name||'',cust_mobile:profile.cust?.mobile||''})}>
                            Edit payment
                          </button>
                        </>
                      )}
                      <button className="text-xs bg-purple-50 text-purple-700 border border-purple-200 rounded px-2 py-0.5 hover:bg-purple-100"
                        onClick={()=>{
                          // Parse existing spares
                          const existingSpares = s.spares_replaced 
                            ? s.spares_replaced.split(',').map(item => {
                                const match = item.trim().match(/^(.*?)\s*\(x(\d+)\)$/);
                                if (match) {
                                  const spareName = match[1].trim();
                                  const spare = allLocationsStock.find(sp => sp.name === spareName);
                                  return { 
                                    id: spare?.id || spareName, 
                                    name: spareName, 
                                    qty: parseInt(match[2]),
                                    branch: spare?.branch || 'branch_1'
                                  };
                                }
                                return null;
                              }).filter(Boolean)
                            : [];
                          setServiceSparesSelection(existingSpares);
                          setSparesEditModal({id: s.id, spares: s.spares_replaced});
                          setEditServiceCallMenu(null);
                        }}>
                        Edit spares
                      </button>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
          <ModalFooter><button className="btn" onClick={closeCustomerProfile}>Close</button></ModalFooter>
        </Modal>
      )}

      {/* Purifier add/edit modal */}
      {purifierModal&&(
        <Modal title={purifierModal.id?'Edit Spare Part':'Add Spare Part'} onClose={()=>setPurifierModal(null)} size="md">
          <div className="space-y-3">
            <div>
              <label className="label">Spare Part (from Inventory)</label>
              <div className="space-y-2 max-h-64 overflow-y-auto border border-gray-300 rounded p-2">
                {[...new Set(spareItems.map(i=>i.category))].sort().map(cat=>(
                  <div key={cat}>
                    <div className="font-semibold text-sm text-blue-600 mb-1">{cat}</div>
                    <div className="space-y-1 ml-2">
                      {spareItems.filter(i=>i.category===cat).map(item=>(
                        <label key={item.id} className="flex items-center gap-2 text-sm cursor-pointer hover:bg-blue-50 p-1 rounded">
                          <input type="radio" name="spare" value={item.id} checked={purifierModal.purifier_model_id===item.id} onChange={e=>setPurifierModal(m=>({...m,purifier_model_id:e.target.value,serial_no:`${item.name}`}))} />
                          <span>{item.name}</span>
                          <span className="text-xs text-gray-500">({item.qty} in stock)</span>
                        </label>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
            <div>
              <label className="label">Serial number</label>
              <input type="text" className="input" placeholder="e.g., SN-12345" value={purifierModal.serial_no} onChange={e=>setPurifierModal(m=>({...m,serial_no:e.target.value}))}/>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="label">Installed date</label>
                <input type="date" className="input" value={purifierModal.installed_date} onChange={e=>setPurifierModal(m=>({...m,installed_date:e.target.value}))}/>
              </div>
              <div>
                <label className="label">Service interval (days)</label>
                <input type="number" className="input" placeholder="90" value={purifierModal.interval_days} onChange={e=>setPurifierModal(m=>({...m,interval_days:parseInt(e.target.value)}))}/>
              </div>
            </div>
            <div>
              <label className="label">Total services</label>
              <input type="number" className="input" placeholder="4" value={purifierModal.total_services} onChange={e=>setPurifierModal(m=>({...m,total_services:parseInt(e.target.value)}))}/>
            </div>
            <div>
              <label className="label">Status</label>
              <select className="input" value={purifierModal.status} onChange={e=>setPurifierModal(m=>({...m,status:e.target.value}))}>
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
                <option value="servicing">Servicing</option>
              </select>
            </div>
            <div>
              <label className="label">Image URL (optional)</label>
              <input type="url" className="input" placeholder="https://..." value={purifierModal.image_url||''} onChange={e=>setPurifierModal(m=>({...m,image_url:e.target.value}))}/>
            </div>
          </div>
          <ModalFooter>
            <button className="btn" onClick={()=>setPurifierModal(null)}>Cancel</button>
            { purifierModal.id&&<button className="btn btn-danger" onClick={()=>deletePurifier(purifierModal.id)}>Delete</button>}
            <button className="btn-primary rounded-lg px-4 py-1.5 text-sm" onClick={savePurifier}>Save</button>
          </ModalFooter>
        </Modal>
      )}

      {/* Component management modal */}
      {componentModal&&(
        <Modal title="Manage Components" onClose={()=>setComponentModal(null)} size="md">
          <div className="space-y-4">
            {/* Standard Components */}
            <div>
              <label className="label font-bold text-sm">Standard Components</label>
            </div>
            
            {['Cabinet', 'Membrane', 'Pump', 'Pre Carbon', 'Sediment', 'Post Carbon'].map(category => (
              <div key={category} className="flex flex-col gap-2">
                <label className="label text-sm">{category}</label>
                <div className="flex gap-2">
                  <select 
                    className="input flex-1" 
                    value={componentModal[category.toLowerCase().replace(' ', '_')] || ''} 
                    onChange={e=>setComponentModal(m=>({...m,[category.toLowerCase().replace(' ', '_')]:e.target.value}))}>
                    <option value="">None</option>
                    {components.filter(c=>c.category===category).map(c=>(
                      <option key={c.id} value={c.id}>
                        {c.name} - ₹{c.selling_price}
                      </option>
                    ))}
                  </select>
                  {componentModal[category.toLowerCase().replace(' ', '_')] && (
                    <button 
                      className="btn btn-sm text-red-500 border-red-200 hover:bg-red-50"
                      onClick={()=>setComponentModal(m=>({...m,[category.toLowerCase().replace(' ', '_')]:''}))}>
                      Remove
                    </button>
                  )}
                </div>
              </div>
            ))}

            {/* Custom Components */}
            {componentCategories.filter(cat => !['Cabinet', 'Membrane', 'Pump', 'Pre Carbon', 'Sediment', 'Post Carbon'].includes(cat)).length > 0 && (
              <>
                <div className="border-t pt-4">
                  <label className="label font-bold text-sm">Custom Components</label>
                </div>
                {componentCategories.filter(cat => !['Cabinet', 'Membrane', 'Pump', 'Pre Carbon', 'Sediment', 'Post Carbon'].includes(cat)).map(category => (
                  <div key={category} className="flex flex-col gap-2">
                    <label className="label text-sm">{category}</label>
                    <div className="flex gap-2">
                      <select 
                        className="input flex-1" 
                        value={componentModal.customComponents[category] || ''} 
                        onChange={e=>setComponentModal(m=>({...m,customComponents:{...m.customComponents,[category]:e.target.value}}))}>
                        <option value="">None</option>
                        {components.filter(c=>c.category===category).map(c=>(
                          <option key={c.id} value={c.id}>
                            {c.name} - ₹{c.selling_price}
                          </option>
                        ))}
                      </select>
                      {componentModal.customComponents[category] && (
                        <button 
                          className="btn btn-sm text-red-500 border-red-200 hover:bg-red-50"
                          onClick={()=>setComponentModal(m=>({...m,customComponents:{...m.customComponents,[category]:''}}))}>
                          Remove
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </>
            )}
          </div>
          <ModalFooter>
            <button className="btn" onClick={()=>setComponentModal(null)}>Cancel</button>
            <button className="btn-primary rounded-lg px-4 py-1.5 text-sm" onClick={saveComponents}>Save</button>
          </ModalFooter>
        </Modal>
      )}

      {/* Edit Service Call Spares Modal */}
      {sparesEditModal&&(
        <Modal title="Edit Spares for Service Call" onClose={()=>{setSparesEditModal(null); setServiceSparesSelection([])}} size="lg">
          <div className="space-y-4">
            <div className="bg-blue-50 border border-blue-200 rounded-lg p-3 text-xs text-blue-700">
              💡 Select spare parts used in this service call
            </div>

            {/* Category Selection */}
            <div>
              <label className="label font-medium">Select Category</label>
              <select 
                className="input" 
                value={selectedCategory} 
                onChange={e=>setSelectedCategory(e.target.value)}>
                <option value="">— Choose Category —</option>
                {[...new Set(allLocationsStock.map(i=>i.category))].sort().map(cat=>(
                  <option key={cat} value={cat}>{cat}</option>
                ))}
              </select>
            </div>

            {/* Items List */}
            {selectedCategory && (
              <div className="bg-white border border-gray-300 rounded-lg overflow-hidden">
                {(() => {
                  const categoryItems = allLocationsStock.filter(item=>item.category===selectedCategory);
                  return categoryItems.length > 0 ? (
                    <div className="overflow-x-auto text-xs">
                      <table className="w-full">
                        <thead className="bg-gray-100 border-b">
                          <tr>
                            <th className="px-3 py-2 text-left font-semibold text-gray-700">Item Name</th>
                            <th className="px-3 py-2 text-center font-semibold text-gray-700">Branch</th>
                            <th className="px-3 py-2 text-center font-semibold text-gray-700">Available</th>
                            <th className="px-3 py-2 text-center font-semibold text-gray-700">Price</th>
                            <th className="px-3 py-2 text-center font-semibold text-gray-700">Qty Used</th>
                          </tr>
                        </thead>
                        <tbody>
                          {categoryItems.map(item => {
                            const selectedQty = serviceSparesSelection.find(s=>s.id===item.id)?.qty || 0;
                            const locationLabel = item.branch === 'head_office' ? '📦 Head Office' : '🏢 Branch 1';
                            return (
                              <tr key={item.id} className="border-b hover:bg-gray-50">
                                <td className="px-3 py-2 font-medium text-gray-800">{item.name}</td>
                                <td className="px-3 py-2 text-center text-gray-600">
                                  <span className={`inline-block px-2 py-1 rounded text-xs font-semibold ${item.branch === 'head_office' ? 'bg-blue-100 text-blue-700' : 'bg-green-100 text-green-700'}`}>
                                    {locationLabel}
                                  </span>
                                </td>
                                <td className="px-3 py-2 text-center text-gray-600">{item.qty}</td>
                                <td className="px-3 py-2 text-center font-semibold text-orange-600">₹{item.selling_price}</td>
                                <td className="px-3 py-2 text-center">
                                  <input 
                                    type="number" 
                                    min="0" 
                                    max="999" 
                                    value={selectedQty} 
                                    onChange={e => {
                                      const newQty = parseInt(e.target.value) || 0;
                                      if (newQty === 0) {
                                        setServiceSparesSelection(s => s.filter(x => x.id !== item.id));
                                      } else {
                                        setServiceSparesSelection(s => {
                                          const exists = s.find(x => x.id === item.id);
                                          if (exists) {
                                            return s.map(x => x.id === item.id ? {...x, qty: newQty} : x);
                                          } else {
                                            return [...s, {id: item.id, name: item.name, qty: newQty, branch: item.branch}];
                                          }
                                        });
                                      }
                                    }}
                                    className="input w-12 text-center text-sm py-1"
                                    placeholder="0"
                                  />
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <div className="px-3 py-8 text-xs text-gray-400 text-center">No items found in this category</div>
                  );
                })()}
              </div>
            )}

            {!selectedCategory && (
              <div className="text-xs text-gray-500 text-center py-4">Select a category to view items</div>
            )}

            {/* Display Selected Spares Summary */}
            {serviceSparesSelection.length > 0 && (
              <div className="bg-white rounded-lg p-3 border border-blue-100">
                <div className="text-xs font-bold text-gray-700 mb-2">✓ Selected Spares ({serviceSparesSelection.length}):</div>
                <div className="space-y-1 max-h-48 overflow-y-auto">
                  {serviceSparesSelection.map((spare, idx) => {
                    const branchLabel = spare.branch === 'head_office' ? '📦 Head Office' : '🏢 Branch 1';
                    return (
                      <div key={idx} className="flex justify-between items-center text-sm px-2 py-1.5 bg-blue-50 rounded border border-blue-200">
                        <div className="flex-1">
                          <div className="font-medium text-gray-800">{spare.name}</div>
                          <div className={`text-xs font-semibold mt-0.5 ${spare.branch === 'head_office' ? 'text-blue-600' : 'text-green-600'}`}>
                            {branchLabel}
                          </div>
                        </div>
                        <div className="flex gap-2 items-center">
                          <span className="bg-blue-100 text-blue-700 px-2 py-0.5 rounded text-xs font-semibold">{spare.qty}x</span>
                          <button
                            onClick={() => setServiceSparesSelection(s => s.filter(x => x.id !== spare.id))}
                            className="text-red-500 hover:text-red-700 text-xs hover:underline"
                          >
                            ✕ Remove
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Summary */}
            {serviceSparesSelection.length > 0 && (
              <div className="bg-orange-50 border border-orange-200 rounded-lg p-3 text-xs">
                <div className="font-semibold text-orange-900 mb-2">📋 Summary:</div>
                <div className="space-y-1 text-orange-800">
                  {serviceSparesSelection.map((spare, idx) => (
                    <div key={idx} className="flex justify-between">
                      <span>{spare.name} x{spare.qty}</span>
                      <span className="text-orange-600 font-semibold">
                        ₹{(allLocationsStock.find(s=>s.id===spare.id)?.selling_price || 0) * spare.qty}
                      </span>
                    </div>
                  ))}
                  <div className="border-t border-orange-300 pt-1 mt-1 flex justify-between font-bold">
                    <span>Total Value:</span>
                    <span className="text-orange-600">
                      ₹{serviceSparesSelection.reduce((sum, spare) => sum + ((allLocationsStock.find(s=>s.id===spare.id)?.selling_price || 0) * spare.qty), 0)}
                    </span>
                  </div>
                </div>
              </div>
            )}
          </div>
          <ModalFooter>
            <button className="btn" onClick={()=>{setSparesEditModal(null); setServiceSparesSelection([]);}}>Cancel</button>
            <button className="btn-primary rounded-lg px-4 py-1.5 text-sm" onClick={saveSparesToServiceCall}>Save Spares</button>
          </ModalFooter>
        </Modal>
      )}

    </div>
  )
}