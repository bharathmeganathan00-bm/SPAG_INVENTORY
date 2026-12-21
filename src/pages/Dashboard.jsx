import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { useBusiness } from '../context/BusinessContext'
import { fmtM, fmt12, fmtD } from '../lib/utils'
import { useNavigate } from 'react-router-dom'
import Modal, { ModalFooter } from '../components/Modal'

const todayDateInIndia = () => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kolkata',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
}).format(new Date())

async function fetchAllRows(query) {
  const rows = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await query.range(from, from + 999)
    if (error) throw error
    rows.push(...(data || []))
    if (!data || data.length < 1000) return rows
  }
}

export default function Dashboard() {
  const { user }           = useAuth()
  const { business, inventoryLocation } = useBusiness()
  const navigate            = useNavigate()
  const [b2cStats, setB2c] = useState({ total:0, low:0, out:0, value:0 })
  const [b2bStats, setB2b] = useState({ total:0, low:0, out:0, value:0 })
  const [inventoryItems, setInventoryItems] = useState([])
  const [vendorProducts, setVendorProducts] = useState([])
  const [vendorNames, setVendorNames] = useState({})
  const [overdueEmiBills, setOverdueEmiBills] = useState([])
  const [overdueEmiTotal, setOverdueEmiTotal] = useState(0)
  const [dashboardError, setDashboardError] = useState('')
  const [targets, setTgts] = useState({ b2c:1500000, b2b:3500000 })
  const [activeJob, setJob]= useState(null)
  const [pendingJobs, setPending] = useState(0)
  const [pendingJobsList, setPendingJobsList] = useState([])
  const [pendingCustomers, setPendingCustomers] = useState([])
  const [totalPendingAmount, setTotalPendingAmount] = useState(0)
  const [showPendingModal, setShowPendingModal] = useState(false)
  const [outOfStockItems, setOutOfStockItems] = useState([])
  const isTech = user.role === 'technician'
  const isMgr  = user.role === 'manager'
  const canManage = ['admin', 'manager'].includes(user.role)

  useEffect(() => { loadAll() }, [user, inventoryLocation])

  async function loadPendingCustomers() {
    // Get all service calls with pending amounts
    const { data: serviceCalls } = await supabase
      .from('service_calls')
      .select('id, customer_id, pending_amount, call_datetime, total_amount')
      .gt('pending_amount', 0)
      .order('call_datetime', { ascending: true })

    if (!serviceCalls || serviceCalls.length === 0) {
      setPendingCustomers([])
      setTotalPendingAmount(0)
      return
    }

    // Get customer details
    const customerIds = [...new Set(serviceCalls.map(sc => sc.customer_id))]
    const { data: customers } = await supabase
      .from('customers')
      .select('id, name, mobile, area, business_type')
      .in('id', customerIds)

    const customerMap = {}
    ;(customers || []).forEach(c => {
      customerMap[c.id] = c
    })

    // Aggregate pending amounts by customer
    const customerPendingMap = {}
    ;(serviceCalls || []).forEach(sc => {
      if (!customerPendingMap[sc.customer_id]) {
        customerPendingMap[sc.customer_id] = {
          pending_amount: 0,
          oldest_date: sc.call_datetime,
          last_date: sc.call_datetime,
          call_count: 0
        }
      }
      customerPendingMap[sc.customer_id].pending_amount += Number(sc.pending_amount || 0)
      customerPendingMap[sc.customer_id].call_count += 1
      // Keep oldest date
      if (new Date(sc.call_datetime) < new Date(customerPendingMap[sc.customer_id].oldest_date)) {
        customerPendingMap[sc.customer_id].oldest_date = sc.call_datetime
      }
    })

    // Build final list with customer details - filter out customers without valid data
    const pendingList = Object.entries(customerPendingMap)
      .filter(([custId, data]) => customerMap[custId] && customerMap[custId].name && customerMap[custId].business_type === 'b2c') // EMI is B2C only — keep the dashboard in sync
      .map(([custId, data]) => ({
        ...customerMap[custId],
        id: custId,
        pending_amount: data.pending_amount,
        oldest_date: data.oldest_date,
        days_pending: Math.floor((new Date() - new Date(data.oldest_date)) / (1000 * 60 * 60 * 24)),
        call_count: data.call_count
      }))
      .sort((a, b) => {
        // First sort by days pending (descending - oldest first)
        if (b.days_pending !== a.days_pending) return b.days_pending - a.days_pending
        // Then by pending amount (ascending - lowest first)
        return a.pending_amount - b.pending_amount
      })

    const total = pendingList.reduce((sum, c) => sum + c.pending_amount, 0)
    setPendingCustomers(pendingList)
    setTotalPendingAmount(total)
  }

  async function loadAll() {
    setDashboardError('')
    const [s2c, s2b, tgts, vendorProductsResponse, vendorsResponse] = await Promise.all([
      supabase.from('stock').select('id,name,category,qty,min_qty,selling_price,branch').eq('business','b2c').eq('branch', inventoryLocation),
      supabase.from('stock').select('id,name,category,qty,min_qty,selling_price,branch').eq('business','b2b').eq('branch', inventoryLocation),
      supabase.from('app_settings').select('key,value').eq('tenant_id', user.tenant_id).in('key',['b2c_monthly_target','b2b_monthly_target']),
      canManage
        ? supabase.from('vendor_products').select('id,name,category,stock_quantity,selling_price,is_active,vendor_id').order('name')
        : Promise.resolve({ data: [], error: null }),
      canManage
        ? supabase.from('vendors').select('id,name').order('name')
        : Promise.resolve({ data: [], error: null }),
    ])
    const calc = arr => {
      const items = arr.data || []
      return {
        total: items.length,
        low:   items.filter(s=>s.qty>0&&s.qty<=s.min_qty).length,
        out:   items.filter(s=>s.qty===0).length,
        value: items.reduce((a,s)=>a+s.qty*s.selling_price,0),
      }
    }
    setB2c(calc(s2c)); setB2b(calc(s2b))
    setInventoryItems([
      ...(s2c.data || []).map(item => ({ ...item, business: 'b2c' })),
      ...(s2b.data || []).map(item => ({ ...item, business: 'b2b' })),
    ])
    if (vendorProductsResponse.error || vendorsResponse.error) {
      setDashboardError(`Unable to load vendor product inventory: ${vendorProductsResponse.error?.message || vendorsResponse.error?.message}`)
      setVendorProducts([])
      setVendorNames({})
    } else {
      setVendorProducts(vendorProductsResponse.data || [])
      setVendorNames(Object.fromEntries((vendorsResponse.data || []).map(vendor => [vendor.id, vendor.name])))
    }
    const tgtMap = {}
    ;(tgts.data||[]).forEach(r=>{ tgtMap[r.key]=Number(r.value) })
    setTgts({ b2c: tgtMap['b2c_monthly_target']||1500000, b2b: tgtMap['b2b_monthly_target']||3500000 })

    // Fetch out of stock items details
    const { data: outStockB2c } = await supabase.from('stock').select('product_name,qty').eq('business','b2c').eq('branch', inventoryLocation).eq('qty',0)
    const { data: outStockB2b } = await supabase.from('stock').select('product_name,qty').eq('business','b2b').eq('branch', inventoryLocation).eq('qty',0)
    const allOutStock = [...(outStockB2c || []), ...(outStockB2b || [])].slice(0, 5)
    setOutOfStockItems(allOutStock)

    if (canManage) {
      try {
        await loadOverdueEmiBills()
      } catch (emiError) {
        setDashboardError(current => [current, `Unable to load overdue EMI bills: ${emiError.message}`].filter(Boolean).join(' '))
        setOverdueEmiBills([])
        setOverdueEmiTotal(0)
      }
    } else {
      setOverdueEmiBills([])
      setOverdueEmiTotal(0)
    }

    // Fetch pending jobs details
    const { data: pendingJobsData } = await supabase
      .from('jobs')
      .select('id, customer_name, service_type, created_at')
      .eq('status', 'pending')
      .order('created_at', { ascending: true })
      .limit(5)
    setPendingJobsList(pendingJobsData || [])
    setPending(pendingJobsData?.length || 0)

    await loadPendingCustomers()

    if (isTech) {
      const { data: job } = await supabase.from('jobs').select('*').eq('assigned_to',user.id).eq('status','active').maybeSingle()
      setJob(job || null)
    }
  }

  async function loadOverdueEmiBills() {
    const schedules = await fetchAllRows(
      supabase.from('customer_sale_payment_schedules')
        .select('id,sale_id,installment_number,amount,paid_amount,due_date,payment_status')
        .in('payment_status', ['pending', 'partial'])
        .lt('due_date', todayDateInIndia())
        .order('due_date')
    )
    const saleIds = [...new Set(schedules.map(schedule => schedule.sale_id))]
    if (saleIds.length === 0) {
      setOverdueEmiBills([])
      setOverdueEmiTotal(0)
      return
    }

    const sales = []
    for (let offset = 0; offset < saleIds.length; offset += 200) {
      sales.push(...await fetchAllRows(
        supabase.from('sales')
          .select('id,customer_name,customer_mobile,status,payment_plan')
          .in('id', saleIds.slice(offset, offset + 200))
      ))
    }
    const eligibleSales = sales.filter(sale => sale.status === 'completed' && sale.payment_plan === 'emi')
    const eligibleIds = eligibleSales.map(sale => sale.id)
    if (eligibleIds.length === 0) {
      setOverdueEmiBills([])
      setOverdueEmiTotal(0)
      return
    }

    const saleItems = []
    for (let offset = 0; offset < eligibleIds.length; offset += 200) {
      saleItems.push(...await fetchAllRows(
        supabase.from('sale_items')
          .select('sale_id,product_name,quantity')
          .in('sale_id', eligibleIds.slice(offset, offset + 200))
      ))
    }
    const salesById = new Map(eligibleSales.map(sale => [sale.id, sale]))
    const itemsBySale = new Map()
    saleItems.forEach(item => {
      const items = itemsBySale.get(item.sale_id) || []
      items.push(item)
      itemsBySale.set(item.sale_id, items)
    })
    const overdue = schedules
      .filter(schedule => salesById.has(schedule.sale_id))
      .map(schedule => ({
        ...schedule,
        ...salesById.get(schedule.sale_id),
        productNames: (itemsBySale.get(schedule.sale_id) || [])
          .map(item => `${item.product_name} × ${item.quantity}`)
          .join(', '),
        balance: Math.max(0, Number(schedule.amount) - Number(schedule.paid_amount)),
      }))
    setOverdueEmiBills(overdue)
    setOverdueEmiTotal(overdue.reduce((sum, schedule) => sum + schedule.balance, 0))
  }

  const StatCard = ({ title, stats, target, color, business: biz }) => {
    const pct = Math.min(100, Math.round((stats.value/target)*100))
    const barCol = pct>=100?'#3B6D11':pct>=60?'#0B8284':'#E24B4A'
    return (
      <div className={`card border-l-4 ${biz==='b2c'?'border-blue-400':'border-emerald-400'}`}>
        <div className="flex items-center justify-between mb-3">
          <div>
            <span className={`badge ${biz==='b2c'?'badge-b2c':'badge-b2b'} mr-2`}>{biz.toUpperCase()}</span>
            <span className="font-medium text-sm">{title}</span>
          </div>
          <button className={`text-xs ${biz==='b2c'?'text-blue-500':'text-emerald-600'} hover:underline`}
            onClick={()=>navigate('/inventory')}>View →</button>
        </div>
        <div className="grid grid-cols-3 gap-3 mb-3">
          <div className="bg-gray-50 rounded-lg p-2 text-center">
            <div className="text-lg font-medium text-gray-800">{stats.total}</div>
            <div className="text-xs text-gray-400">Total items</div>
          </div>
          <div className="bg-amber-50 rounded-lg p-2 text-center">
            <div className="text-lg font-medium text-amber-700">{stats.low}</div>
            <div className="text-xs text-gray-400">Low stock</div>
          </div>
          <div className="bg-red-50 rounded-lg p-2 text-center">
            <div className="text-lg font-medium text-red-600">{stats.out}</div>
            <div className="text-xs text-gray-400">Out of stock</div>
          </div>
        </div>
        {isMgr && (
          <>
            <div className="flex items-center justify-between text-xs mb-1">
              <span className="text-gray-500">Stock value</span>
              <span className="font-medium">{fmtM(stats.value)}</span>
            </div>
            <div className="flex items-center gap-2">
              <div className="flex-1 h-2 bg-gray-100 rounded-full overflow-hidden">
                <div className="h-2 rounded-full transition-all" style={{width:pct+'%',background:barCol}}/>
              </div>
              <span className="text-xs text-gray-500">{pct}% of {fmtM(target)} target</span>
            </div>
          </>
        )}
      </div>
    )
  }

  const inventoryRows = [...inventoryItems]
    .sort((left, right) => left.qty - right.qty || left.name.localeCompare(right.name))
    .slice(0, 8)
  const vendorProductRows = [...vendorProducts]
    .sort((left, right) => left.stock_quantity - right.stock_quantity || left.name.localeCompare(right.name))
    .slice(0, 8)
  const activeVendorProducts = vendorProducts.filter(product => product.is_active)
  const vendorProductUnits = activeVendorProducts.reduce((total, product) => total + Number(product.stock_quantity || 0), 0)
  const vendorProductsOutOfStock = activeVendorProducts.filter(product => Number(product.stock_quantity) === 0).length
  const overdueDays = dueDate => Math.max(0, Math.floor(
    (Date.parse(`${todayDateInIndia()}T00:00:00Z`) - Date.parse(`${dueDate}T00:00:00Z`)) / 86400000
  ))

  return (
    <div className="p-2 sm:p-4">
      {/* Header - Responsive */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 sm:gap-4 mb-4">
        <h1 className="page-title mb-0 text-2xl sm:text-3xl">Dashboard</h1>
        <div className="text-xs text-gray-500 bg-gray-50 rounded-lg p-2 sm:p-3">
          <p className="mb-1">Welcome, <span className="font-medium">{user.name}</span></p>
          <span className={`badge role-${user.role} text-xs`}>{user.role.charAt(0).toUpperCase() + user.role.slice(1)}</span>
        </div>
      </div>

      {/* Technician view */}
      {isTech && (
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2 sm:gap-4 mb-4">
          <div className="card border-l-4 border-green-400">
            <div className="section-title">Active job</div>
            {activeJob ? (
              <>
                <div className="text-sm font-medium">{activeJob.customer_name}</div>
                <div className="text-xs text-gray-500">{activeJob.service_type}</div>
                <div className="text-xs text-green-600 mt-1">Started {fmt12(activeJob.start_time)}</div>
                <button className="mt-2 text-xs text-brand hover:underline" onClick={()=>navigate('/jobs')}>View service jobs →</button>
              </>
            ) : (
              <div className="text-xs text-gray-400">No active job</div>
            )}
          </div>
        </div>
      )}

      {/* Inventory stat cards */}
      {!isTech && (
        <div className={`mb-4 grid grid-cols-1 gap-2 sm:gap-4 ${canManage ? 'md:grid-cols-3' : 'md:grid-cols-2'}`}>
          <StatCard title="B2C Service Stock" stats={b2cStats} target={targets.b2c} business="b2c"/>
          <StatCard title="B2B Service Stock" stats={b2bStats} target={targets.b2b} business="b2b"/>
          {canManage && <div className="card border-l-4 border-teal-400">
            <div className="mb-3 flex items-center justify-between">
              <span className="font-medium text-sm">Vendor Product Catalog</span>
              <button className="text-xs text-teal-700 hover:underline" onClick={() => navigate('/vendor-products')}>View →</button>
            </div>
            <div className="grid grid-cols-3 gap-3 mb-3">
              <div className="rounded-lg bg-gray-50 p-2 text-center">
                <div className="text-lg font-medium text-gray-800">{activeVendorProducts.length}</div>
                <div className="text-xs text-gray-400">Active products</div>
              </div>
              <div className="rounded-lg bg-teal-50 p-2 text-center">
                <div className="text-lg font-medium text-teal-700">{vendorProductUnits}</div>
                <div className="text-xs text-gray-400">Units in stock</div>
              </div>
              <div className="rounded-lg bg-red-50 p-2 text-center">
                <div className="text-lg font-medium text-red-600">{vendorProductsOutOfStock}</div>
                <div className="text-xs text-gray-400">Out of stock</div>
              </div>
            </div>
            <div className="text-xs text-gray-500">Vendor catalog inventory is shown separately from B2C/B2B service stock.</div>
          </div>}
        </div>
      )}

      {dashboardError && canManage && <div role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{dashboardError}</div>}

      {!isTech && (
        <div className={`mb-4 grid grid-cols-1 gap-4 ${canManage ? 'xl:grid-cols-2' : ''}`}>
          <section className="card overflow-hidden">
            <div className="mb-3 flex items-center justify-between gap-2">
              <div>
                <h2 className="font-semibold text-slate-800">Inventory items</h2>
                <p className="text-xs text-gray-500">{inventoryItems.length} items at {inventoryLocation === 'head_office' ? 'Head Office' : 'Branch 1'}</p>
              </div>
              <button className="text-xs text-brand hover:underline" onClick={() => navigate('/inventory')}>View all →</button>
            </div>
            {inventoryRows.length === 0 ? <p className="rounded-lg bg-gray-50 p-4 text-center text-sm text-gray-500">No service-stock items found at this location.</p> : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[520px] text-xs">
                  <thead><tr className="bg-gray-50 text-left"><th className="th">Item</th><th className="th">Category</th><th className="th">Business</th><th className="th">Quantity</th><th className="th">Status</th></tr></thead>
                  <tbody>{inventoryRows.map(item => (
                    <tr key={item.id} className="border-t border-gray-100">
                      <td className="td font-medium">{item.name}</td>
                      <td className="td">{item.category}</td>
                      <td className="td uppercase">{item.business}</td>
                      <td className="td">{item.qty}</td>
                      <td className="td"><span className={`badge ${item.qty === 0 ? 'badge-danger' : item.qty <= item.min_qty ? 'badge-warn' : 'badge-ok'}`}>{item.qty === 0 ? 'Out of stock' : item.qty <= item.min_qty ? 'Low stock' : 'In stock'}</span></td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            )}
            {inventoryItems.length > inventoryRows.length && <p className="mt-2 text-center text-xs text-gray-500">Showing {inventoryRows.length} of {inventoryItems.length} items.</p>}
          </section>

          {canManage && <section className="card overflow-hidden">
            <div className="mb-3 flex items-center justify-between gap-2">
              <div>
                <h2 className="font-semibold text-slate-800">Vendor products</h2>
                <p className="text-xs text-gray-500">{vendorProducts.length} products · {vendorProductUnits} units in active stock</p>
              </div>
              <button className="text-xs text-brand hover:underline" onClick={() => navigate('/vendor-products')}>View all →</button>
            </div>
            {vendorProductRows.length === 0 ? <p className="rounded-lg bg-gray-50 p-4 text-center text-sm text-gray-500">No vendor products found.</p> : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[520px] text-xs">
                  <thead><tr className="bg-gray-50 text-left"><th className="th">Product</th><th className="th">Category</th><th className="th">Vendor</th><th className="th">Stock</th><th className="th">Status</th></tr></thead>
                  <tbody>{vendorProductRows.map(product => (
                    <tr key={product.id} className="border-t border-gray-100">
                      <td className="td font-medium">{product.name}</td>
                      <td className="td">{product.category}</td>
                      <td className="td">{vendorNames[product.vendor_id] || '—'}</td>
                      <td className="td">{product.stock_quantity}</td>
                      <td className="td"><span className={`badge ${product.is_active ? product.stock_quantity > 0 ? 'badge-ok' : 'badge-danger' : 'badge-gray'}`}>{product.is_active ? product.stock_quantity > 0 ? 'In stock' : 'Out of stock' : 'Inactive'}</span></td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            )}
            {vendorProducts.length > vendorProductRows.length && <p className="mt-2 text-center text-xs text-gray-500">Showing {vendorProductRows.length} of {vendorProducts.length} products.</p>}
          </section>}
        </div>
      )}

      {!isTech && canManage && (
        <section className="card mb-4 overflow-hidden border-l-4 border-red-400">
          <div className="mb-3 flex items-center justify-between gap-3">
            <div>
              <h2 className="font-semibold text-slate-800">Overdue EMI bills</h2>
              <p className="text-xs text-gray-500">{overdueEmiBills.length} overdue installment{overdueEmiBills.length === 1 ? '' : 's'} · {fmtM(overdueEmiTotal)} outstanding</p>
            </div>
            <button className="text-xs text-red-600 hover:underline" onClick={() => navigate('/emi')}>View EMI →</button>
          </div>
          {overdueEmiBills.length === 0 ? <p className="rounded-lg bg-gray-50 p-4 text-center text-sm text-gray-500">No overdue product-sale EMI installments.</p> : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-xs">
                <thead><tr className="bg-gray-50 text-left"><th className="th">Customer</th><th className="th">Product</th><th className="th">Installment</th><th className="th">Due date</th><th className="th">Overdue</th><th className="th">Balance</th></tr></thead>
                <tbody>{overdueEmiBills.slice(0, 8).map(bill => (
                  <tr key={bill.id} className="border-t border-gray-100">
                    <td className="td"><span className="font-medium">{bill.customer_name}</span><span className="block text-gray-500">{bill.customer_mobile}</span></td>
                    <td className="td">{bill.productNames || '—'}</td>
                    <td className="td">{bill.installment_number}</td>
                    <td className="td">{fmtD(bill.due_date)}</td>
                    <td className="td text-red-600">{overdueDays(bill.due_date)} days</td>
                    <td className="td font-semibold text-red-600">{fmtM(bill.balance)}</td>
                  </tr>
                ))}</tbody>
              </table>
              {overdueEmiBills.length > 8 && <p className="p-2 text-center text-xs text-gray-500">Showing 8 of {overdueEmiBills.length} overdue installments.</p>}
            </div>
          )}
        </section>
      )}

      {/* Pending jobs alert */}
      {!isTech && pendingJobs > 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 mt-4">
          <div className="flex items-center justify-between mb-3">
            <div>
              <div className="font-medium text-amber-900">{pendingJobs} job{pendingJobs>1?'s':''} pending</div>
              <div className="text-xs text-amber-700 mt-1">Waiting to be accepted by technicians</div>
            </div>
            <button className="btn btn-sm border-amber-300 text-amber-700" onClick={()=>navigate('/jobs')}>View all →</button>
          </div>
          {pendingJobsList.length > 0 && (
            <div className="space-y-2 mb-3 bg-white rounded-lg p-3">
              {pendingJobsList.slice(0, 3).map((job, i) => (
                <div key={i} className="flex items-start justify-between text-xs border-b last:border-b-0 pb-2 last:pb-0">
                  <div>
                    <div className="font-medium text-gray-800">{job.customer_name}</div>
                    <div className="text-gray-500">{job.service_type}</div>
                  </div>
                  <div className="text-gray-400 text-right">{fmt12(job.created_at)}</div>
                </div>
              ))}
              {pendingJobsList.length > 3 && <div className="text-xs text-center text-amber-600 pt-1 font-medium">+{pendingJobsList.length - 3} more</div>}
            </div>
          )}
        </div>
      )}

      {/* Pending customer payments */}
      {!isTech && totalPendingAmount > 0 && (
        <div className="bg-red-50 border border-red-200 rounded-xl p-4 flex flex-col sm:flex-row items-stretch justify-between gap-4 mt-3">
          <div className="flex-1">
            <div className="font-medium text-red-900">{fmtM(totalPendingAmount)} pending</div>
            <div className="text-xs text-red-700 mt-1">From <span className="font-medium">{pendingCustomers.length} customer{pendingCustomers.length>1?'s':''}</span></div>
            <button className="btn btn-sm border-red-300 text-red-600 mt-2" onClick={()=>navigate('/emi')}>View all →</button>
          </div>
          {pendingCustomers.length > 0 && (
            <div className="w-full sm:w-48 bg-white rounded-lg p-3 text-xs border border-red-100 space-y-1.5">
              <div className="font-medium text-gray-700 mb-2">Top pending</div>
              {pendingCustomers.slice(0, 3).map((c, i) => (
                <div key={i} className="flex items-center justify-between">
                  <div>
                    <div className="font-medium text-gray-800">{c.name}</div>
                    <div className="text-gray-500 text-xs">{c.days_pending} days</div>
                  </div>
                  <div className="text-red-600 font-medium">{fmtM(c.pending_amount)}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Low stock alert */}
      {!isTech && (b2cStats.out>0||b2bStats.out>0) && (
        <div className="bg-red-50 border border-red-200 rounded-xl p-4 mt-3">
          <div className="flex items-center justify-between mb-3">
            <div>
              <div className="font-medium text-red-900">{b2cStats.out + b2bStats.out} item{(b2cStats.out+b2bStats.out)>1?'s':''} out of stock</div>
              <div className="text-xs text-red-700 mt-1">Requires restocking</div>
            </div>
            <button className="btn btn-sm border-red-300 text-red-600" onClick={()=>navigate('/inventory')}>View inventory →</button>
          </div>
          {outOfStockItems.length > 0 && (
            <div className="bg-white rounded-lg p-3 space-y-2">
              <div className="text-xs font-medium text-gray-700 mb-2">Out of stock items</div>
              {outOfStockItems.map((item, i) => (
                <div key={i} className="flex items-center justify-between text-xs border-b last:border-b-0 pb-2 last:pb-0">
                  <div className="font-medium text-gray-800">{item.product_name}</div>
                  <span className="text-red-600 font-medium">0 qty</span>
                </div>
              ))}
              {b2cStats.out + b2bStats.out > 5 && <div className="text-xs text-center text-red-600 pt-1 font-medium">+{b2cStats.out + b2bStats.out - 5} more</div>}
            </div>
          )}
        </div>
      )}

      {/* Pending customers modal */}
      {showPendingModal && (
        <Modal title={`Pending Payments - ${fmtM(totalPendingAmount)}`} onClose={()=>setShowPendingModal(false)} size="lg">
          <div className="bg-white border border-gray-100 rounded-xl overflow-hidden overflow-x-auto">
            <table className="w-full text-xs min-w-max">
              <thead>
                <tr>
                  <th className="th">Name</th>
                  <th className="th">Mobile</th>
                  <th className="th">Area</th>
                  <th className="th">Pending</th>
                  <th className="th">Days pending</th>
                  <th className="th">Oldest date</th>
                  <th className="th">Calls</th>
                </tr>
              </thead>
              <tbody>
                {pendingCustomers.map(c => (
                  <tr key={c.id} className="hover:bg-gray-50 cursor-pointer" onClick={() => navigate('/customers')}>
                    <td className="td">
                      <div className="font-medium">{c.name}</div>
                    </td>
                    <td className="td">{c.mobile}</td>
                    <td className="td">{c.area}</td>
                    <td className="td">
                      <span className="font-medium text-red-500">{fmtM(c.pending_amount)}</span>
                    </td>
                    <td className="td">
                      <span className={`badge ${c.days_pending > 30 ? 'badge-danger' : c.days_pending > 14 ? 'badge-warn' : 'badge-blue'}`}>
                        {c.days_pending} days
                      </span>
                    </td>
                    <td className="td text-gray-500">{fmt12(c.oldest_date)}</td>
                    <td className="td text-gray-600">{c.call_count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {pendingCustomers.length === 0 && <p className="text-xs text-gray-400 text-center py-6">No pending payments</p>}
          </div>
          <ModalFooter>
            <button className="btn" onClick={()=>setShowPendingModal(false)}>Close</button>
          </ModalFooter>
        </Modal>
      )}
    </div>
  )
}
