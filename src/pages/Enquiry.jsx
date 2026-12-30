import { useEffect, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { useBusiness } from '../context/BusinessContext'
import { fmt12, fmtD, fmtM, logAction } from '../lib/utils'
import { format, startOfMonth, endOfMonth, subMonths, addMonths, startOfWeek, endOfWeek, isWithinInterval, parseISO } from 'date-fns'
import { Bar, Doughnut, Pie, Line } from 'react-chartjs-2'
import { Chart as ChartJS, CategoryScale, LinearScale, BarElement, Title, Tooltip, Legend, ArcElement, PointElement, LineElement } from 'chart.js'
import Modal, { ModalFooter } from '../components/Modal'

ChartJS.register(CategoryScale, LinearScale, BarElement, Title, Tooltip, Legend, ArcElement, PointElement, LineElement)

const STATUS_COLORS = {
  pending: 'badge-warn',
  assigned: 'badge-info',
  completed: 'badge-ok',
  rejected: 'badge-danger',
  need_to_followup: 'badge-blue'
}

const STATUS_LABELS = {
  pending: 'Pending',
  assigned: 'Assigned',
  completed: 'Completed',
  rejected: 'Rejected',
  need_to_followup: 'Need Follow-up'
}

const INQUIRY_TYPES = {
  new_installation: 'New Installation',
  spare: 'Spare',
  service_call: 'Service Call',
  // kept for older records
  service: 'Service',
  new_connection: 'New Connection',
}

// Stock categories that count as a "Spare" in the enquiry picker
const SPARE_CATEGORIES = ['Pump & Electrical', 'Fittings & Accessories', 'Filter']

// How the enquiry/lead reached us
const SOURCE_OPTIONS = [
  { value: 'reference', label: 'Reference' },
  { value: 'online',    label: 'Online' },
  { value: 'banner',    label: 'Banner' },
  { value: 'walk_in',   label: 'Walk in' },
]
const SOURCE_LABELS = Object.fromEntries(SOURCE_OPTIONS.map(s => [s.value, s.label]))

// Sum quantities per stock id from an items array → { stockId: qty }
const qtyMap = (items) => {
  const m = {}
  ;(items || []).forEach(i => { if (i.stock_id) m[i.stock_id] = (m[i.stock_id] || 0) + (Number(i.qty) || 1) })
  return m
}
// Difference between two qty maps → [{ stock_id, diff }] (diff>0 = deduct more, diff<0 = return)
const buildDeltas = (oldMap, newMap) => {
  const ids = new Set([...Object.keys(oldMap), ...Object.keys(newMap)])
  const deltas = []
  ids.forEach(id => {
    const diff = (newMap[id] || 0) - (oldMap[id] || 0)
    if (diff !== 0) deltas.push({ stock_id: id, diff })
  })
  return deltas
}

const BLANK_FORM = {
  customer_name: '',
  customer_mobile: '',
  customer_area: '',
  customer_address: '',     // optional
  wants_to_buy: true,       // true = buying a spare/cabinet now, false = lead only
  category: 'spare',        // 'spare' | 'cabinet' — which inventory list to show
  items: [],                // [{ stock_id, name, category, qty, price }]
  spare_amount: '',         // total amount to quote / charge
  inquiry_type: 'new_installation',
  source: 'walk_in',
  status: 'pending',
  enquiry_date: new Date().toISOString().split('T')[0], // settable enquiry date
  notes: '',                // free-text notes
  stock_deducted: false,    // whether stock was already reduced for this enquiry
}

export default function Enquiry() {
  const { user } = useAuth()
  const { business, inventoryLocation } = useBusiness()
  const [enquiries, setEnquiries] = useState([])
  const [timeFilter, setTimeFilter] = useState('month') // 'month', 'week', 'custom'
  const [monthDate, setMonthDate] = useState(new Date())
  const [fromDate, setFromDate] = useState('')
  const [toDate, setToDate] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [inquiryTypeFilter, setInquiryTypeFilter] = useState('all')
  const [searchTerm, setSearchTerm] = useState('')
  const [addModal, setAddModal] = useState(false)
  const [editingId, setEditingId] = useState(null) // null = adding, otherwise the enquiry id being edited
  const [form, setForm] = useState(BLANK_FORM)
  const areaInput = useRef(null)
  const [stockItems, setStockItems] = useState([]) // inventory for spare/cabinet selection
  const [stockSearch, setStockSearch] = useState('') // search bar inside the Add modal
  const [loading, setLoading] = useState(true)

  const resetForm = () => { setForm(BLANK_FORM); setStockSearch(''); setEditingId(null) }

  // --- Cart helpers for the inventory picker ---
  const addItem = (item) => setForm(f => {
    if ((Number(item.qty) || 0) <= 0) return f // out of stock — cannot be selected
    const exists = f.items.find(i => i.stock_id === item.id)
    if (exists) return { ...f, items: f.items.map(i => i.stock_id === item.id ? { ...i, qty: i.qty + 1 } : i) }
    return { ...f, items: [...f.items, { stock_id: item.id, name: item.name, category: item.category, qty: 1, price: item.selling_price || 0 }] }
  })
  const setItemQty = (stockId, val) => {
    const qty = Math.max(1, parseInt(val) || 1)
    setForm(f => ({ ...f, items: f.items.map(i => i.stock_id === stockId ? { ...i, qty } : i) }))
  }
  const removeItem = (stockId) => setForm(f => ({ ...f, items: f.items.filter(i => i.stock_id !== stockId) }))

  function openEditEnquiry(e) {
    const items = Array.isArray(e.items) ? e.items : []
    setForm({
      customer_name: e.customer_name || '',
      customer_mobile: e.customer_mobile || '',
      customer_area: e.customer_area || '',
      customer_address: e.customer_address || '',
      wants_to_buy: items.length > 0 || !!e.stock_id,
      category: 'spare',
      items,
      _origItems: items, // snapshot to diff stock changes on save
      spare_amount: e.spare_amount ? String(e.spare_amount) : '',
      inquiry_type: e.inquiry_type || 'new_installation',
      source: e.source || 'offline',
      status: e.status || 'pending',
      enquiry_date: e.created_at ? e.created_at.split('T')[0] : new Date().toISOString().split('T')[0],
      notes: e.notes || '',
      stock_deducted: !!e.stock_deducted,
    })
    setStockSearch('')
    setEditingId(e.id)
    setAddModal(true)
  }

  useEffect(() => {
    console.log('Enquiry component mounted, loading enquiries...')
    loadEnquiries()
  }, [inventoryLocation])

  useEffect(() => { loadStock() }, [business, inventoryLocation])

  async function loadStock() {
    let query = supabase.from('stock').select('id,name,category,qty,selling_price,branch,business')
    if (business) query = query.eq('business', business)
    const { data } = await query.order('category').order('name')
    setStockItems(data || [])
  }

  async function loadEnquiries() {
    console.log('loadEnquiries called')
    setLoading(true)

    try {
      // Load ALL enquiries without date restriction, filter in frontend
      let query = supabase.from('call_enquiries').select('*')
      
      const { data, error } = await query.order('created_at', { ascending: false })

      console.log('Query result:', { data, error })

      if (error) {
        console.error('Error loading enquiries:', error)
        setEnquiries([])
      } else {
        console.log('Setting enquiries:', data?.length || 0, 'records')
        setEnquiries(data || [])
      }
    } catch (err) {
      console.error('Exception in loadEnquiries:', err)
      setEnquiries([])
    } finally {
      setLoading(false)
    }
  }

  const filteredEnquiries = enquiries.filter(e => {
    const matchStatus = statusFilter === 'all' || e.status === statusFilter
    const matchType = inquiryTypeFilter === 'all' || e.inquiry_type === inquiryTypeFilter
    const matchSearch = !searchTerm || 
      e.customer_name?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      e.customer_mobile?.includes(searchTerm) ||
      e.product_type?.toLowerCase().includes(searchTerm.toLowerCase())
    return matchStatus && matchType && matchSearch
  })

  console.log('Enquiry render:', { total: enquiries.length, filtered: filteredEnquiries.length, statusFilter, inquiryTypeFilter, searchTerm })

  // Calculate stats
  const stats = {
    total: filteredEnquiries.length,
    pending: filteredEnquiries.filter(e => e.status === 'pending').length,
    assigned: filteredEnquiries.filter(e => e.status === 'assigned').length,
    completed: filteredEnquiries.filter(e => e.status === 'completed').length,
    rejected: filteredEnquiries.filter(e => e.status === 'rejected').length,
    need_to_followup: filteredEnquiries.filter(e => e.status === 'need_to_followup').length
  }

  const conversionRate = stats.total > 0 
    ? Math.round((stats.completed / stats.total) * 100)
    : 0

  // Group by status for doughnut chart
  const statusCounts = {
    'Pending': stats.pending,
    'Assigned': stats.assigned,
    'Follow-up': stats.need_to_followup,
    'Completed': stats.completed,
    'Rejected': stats.rejected
  }

  // Daily breakdown for bar chart (last 30 days from selected month)
  const dayMap = {}
  filteredEnquiries.forEach(e => {
    const day = e.created_at?.split('T')[0]
    if (day) {
      dayMap[day] = (dayMap[day] || 0) + 1
    }
  })

  const sortedDays = Object.keys(dayMap).sort()
  const barLabels = sortedDays.length > 0 
    ? sortedDays.slice(-15).map(d => format(parseISO(d), 'MMM dd'))
    : []
  const barData = sortedDays.length > 0 
    ? sortedDays.slice(-15).map(d => dayMap[d])
    : []

  // Inquiry type breakdown for pie chart
  const typeCounts = {
    'New Installation': filteredEnquiries.filter(e => e.inquiry_type === 'new_installation').length,
    'Service': filteredEnquiries.filter(e => e.inquiry_type === 'service').length,
    'New Connection': filteredEnquiries.filter(e => e.inquiry_type === 'new_connection').length,
    'Service Call': filteredEnquiries.filter(e => e.inquiry_type === 'service_call').length
  }

  // Conversion funnel - track progression through statuses
  const conversionFunnel = {
    'Total': stats.total,
    'Assigned': stats.assigned,
    'Follow-up': stats.need_to_followup,
    'Converted': stats.completed
  }

  // Apply stock changes for an enquiry. deltas: [{ stock_id, diff }]
  // diff > 0 reduces stock (item reserved), diff < 0 returns stock (released).
  async function applyStockDelta(deltas, custName) {
    for (const d of (deltas || [])) {
      if (!d.stock_id || !d.diff) continue
      try {
        const { data: stockItem, error: fetchError } = await supabase
          .from('stock').select('*').eq('id', d.stock_id).single()
        if (fetchError || !stockItem) {
          console.warn('Could not fetch stock item for enquiry stock change:', fetchError?.message)
          continue
        }
        const before = Number(stockItem.qty) || 0
        const after = before - d.diff // diff>0 reduces, diff<0 returns
        await supabase.from('stock').update({
          qty: after,
          last_updated_by: user.name,
          last_updated_at: new Date().toISOString()
        }).eq('id', d.stock_id)
        await supabase.from('stock_movements').insert({
          stock_id: d.stock_id,
          stock_name: stockItem.name,
          business: stockItem.business,
          branch: stockItem.branch,
          type: d.diff > 0 ? 'dispatch' : 'receive',
          qty_change: -d.diff, // negative when reducing, positive when returning
          qty_before: before,
          qty_after: after,
          selling_price: stockItem.selling_price || 0,
          note: `Enquiry ${d.diff > 0 ? 'reserved' : 'released'} for ${custName || ''}`,
          by_name: user.name,
          by_role: user.role
        })
      } catch (err) {
        console.warn('Enquiry stock change failed:', err.message)
      }
    }
  }

  // Items to deduct for a saved enquiry — supports old single-item rows
  const enquiryItems = (e) => (Array.isArray(e.items) && e.items.length)
    ? e.items
    : (e.stock_id ? [{ stock_id: e.stock_id, qty: 1 }] : [])

  // A Model (cabinet) purchase enquiry also becomes a real Customer record so it
  // shows up on the Customers page. Spare / plain enquiries never create a customer.
  // Stock is NOT deducted here — the enquiry itself already reserves it.
  async function createCustomerFromModelEnquiry(items, customerArea) {
    const total = parseFloat(form.spare_amount) || 0
    const branch = items[0]?.branch || inventoryLocation || 'branch_1'
    const productList = items.map(i => i.qty > 1 ? `${i.name} (x${i.qty})` : i.name).join(', ')
    const today = new Date().toISOString().split('T')[0]

    // Reuse an existing B2C customer with the same mobile instead of duplicating
    let custId = null, isNew = false
    const { data: existing } = await supabase.from('customers')
      .select('id').eq('business_type', 'b2c').eq('mobile', form.customer_mobile).limit(1)
    if (existing && existing.length) {
      custId = existing[0].id
    } else {
      const { data: created, error } = await supabase.from('customers').insert({
        name: form.customer_name,
        mobile: form.customer_mobile,
        address: form.customer_address || '',
        area: customerArea,
        business_type: 'b2c',
        // customers.source has a CHECK constraint (online/offline) — map the
        // enquiry source to an allowed value so the insert never silently fails.
        source: form.source === 'online' ? 'online' : 'offline',
        status: 'pending',
        since: today,
        type: 'installation',
        total_amount: total,
        initial_amount: 0,
        purifier_model_id: items[0]?.stock_id || null,
        branch,
      }).select()
      if (error) { console.warn('Could not create customer from enquiry:', error.message); return null }
      custId = created?.[0]?.id
      isNew = true
    }
    if (!custId) return null

    // Record the model purchase as a service call (feeds Customers + EMI + Bill)
    await supabase.from('service_calls').insert({
      customer_id: custId,
      call_datetime: new Date().toISOString(),
      total_amount: total,
      received_amount: 0,
      pending_amount: total,
      status: total > 0 ? 'pending' : 'complete',
      payment_mode: 'CASH',
      spares_replaced: `Installation: ${productList}`,
      branch,
    })

    // Link each model unit as a purifier
    for (const it of items) {
      const { error: pe } = await supabase.from('purifiers').insert({
        customer_id: custId,
        model: it.stock_id,
        serial_no: `SN-${Date.now()}-${Math.floor(Math.random()*1000)}`,
        installed_date: today,
        status: 'active',
      })
      if (pe) console.warn('purifier insert:', pe.message)
    }
    return isNew ? 'created' : 'linked'
  }

  async function handleSaveEnquiry() {
    if (!form.customer_name || !form.customer_mobile) {
      alert('Please fill in customer name and phone number')
      return
    }
    const customerArea = form.customer_area.trim()
    if (!editingId && !customerArea) {
      alert('Please enter the customer area')
      areaInput.current?.focus()
      return
    }
    if (form.wants_to_buy && form.items.length === 0) {
      alert('Please add at least one item from inventory')
      return
    }

    const buying = form.wants_to_buy
    const items = buying ? form.items : []
    const kinds = [...new Set(items.map(i => i.category === 'Cabinet' ? 'Model' : 'Spare'))]

    // Enquiry date the user set — keep the current time-of-day for ordering
    const nowTime = new Date().toTimeString().split(' ')[0]
    const enquiryCreatedAt = form.enquiry_date
      ? new Date(`${form.enquiry_date}T${nowTime}`).toISOString()
      : new Date().toISOString()

    // Stock is reserved as soon as items are on an active (non-rejected) enquiry.
    const shouldDeduct = buying && items.length > 0 && form.status !== 'rejected'
    const oldMap = (editingId && form.stock_deducted) ? qtyMap(form._origItems) : {}
    const newMap = shouldDeduct ? qtyMap(items) : {}
    const deltas = buildDeltas(oldMap, newMap)

    const payload = {
      phone: form.customer_mobile,
      customer_name: form.customer_name,
      customer_mobile: form.customer_mobile,
      customer_area: customerArea,
      customer_address: form.customer_address,
      inquiry_type: form.inquiry_type,
      source: form.source,
      status: form.status,
      product_type: buying ? items.map(i => i.qty > 1 ? `${i.name} (x${i.qty})` : i.name).join(', ') : null,
      spare_type: buying ? (kinds.join(', ') || null) : null,
      spare_amount: buying ? (parseFloat(form.spare_amount) || 0) : 0,
      items,
      stock_id: null,
      stock_deducted: shouldDeduct,
      notes: form.notes || '',
      created_at: enquiryCreatedAt,
    }

    // Older installations may lack the optional customer address column.
    const doSave = (p) => editingId
      ? supabase.from('call_enquiries').update(p).eq('id', editingId)
      : supabase.from('call_enquiries').insert([p])

    let { error } = await doSave(payload)
    if (error && ['PGRST204', '42703'].includes(error.code) && error.message?.includes('customer_address')) {
      const { customer_address, ...rest } = payload
      ;({ error } = await doSave(rest))
    }
    if (error) { console.error('Error saving enquiry:', error); alert(`Failed to ${editingId ? 'update' : 'save'} enquiry: ` + error.message); return }

    if (deltas.length) await applyStockDelta(deltas, form.customer_name)

    // Model purchase → also store as a Customer (only on new enquiries, not edits)
    let customerResult = null
    if (!editingId && buying && form.category === 'cabinet' && items.length) {
      customerResult = await createCustomerFromModelEnquiry(items, customerArea)
    }

    await logAction(user, 'enquiry', `${editingId ? 'Enquiry edited' : 'New enquiry added'} for ${form.customer_name}`)
    resetForm()
    setAddModal(false)
    await loadEnquiries()
    alert(
      editingId ? 'Enquiry updated'
      : customerResult === 'created' ? 'Enquiry added & customer created on the Customers page'
      : customerResult === 'linked'  ? 'Enquiry added & model added to the existing customer'
      : 'Enquiry added'
    )
  }

  async function handleUpdateEnquiry(enquiry, updates) {
    const { error } = await supabase.from('call_enquiries')
      .update(updates)
      .eq('id', enquiry.id)

    if (error) {
      console.error('Error updating enquiry:', error)
      alert('Failed to update enquiry')
      return
    }

    // Keep inventory in sync: active enquiries hold their stock, rejecting releases it.
    const items = enquiryItems(enquiry)
    if (items.length) {
      const newStatus = updates.status || enquiry.status
      const shouldDeduct = newStatus !== 'rejected'
      const wasDeducted = !!enquiry.stock_deducted
      if (shouldDeduct !== wasDeducted) {
        const map = qtyMap(items)
        await applyStockDelta(buildDeltas(wasDeducted ? map : {}, shouldDeduct ? map : {}), enquiry.customer_name)
        await supabase.from('call_enquiries').update({ stock_deducted: shouldDeduct }).eq('id', enquiry.id)
      }
    }

    await logAction(user, 'enquiry', `Enquiry for ${enquiry.customer_name} updated to ${STATUS_LABELS[updates.status] || updates.status}`)
    loadEnquiries()
  }

  async function handleDeleteEnquiry(enquiry) {
    if (!confirm(`Delete enquiry for ${enquiry.customer_name}?`)) return

    // Return any reserved stock before removing the enquiry
    if (enquiry.stock_deducted) {
      const items = enquiryItems(enquiry)
      if (items.length) await applyStockDelta(buildDeltas(qtyMap(items), {}), enquiry.customer_name)
    }

    const { error } = await supabase.from('call_enquiries')
      .delete()
      .eq('id', enquiry.id)

    if (error) {
      console.error('Error deleting enquiry:', error)
      alert('Failed to delete enquiry')
    } else {
      await logAction(user, 'enquiry', `Enquiry deleted for ${enquiry.customer_name} (${enquiry.customer_mobile || ''})`)
      loadEnquiries()
    }
  }

  const canEdit = user.role === 'admin' || user.role === 'manager'

  // Inventory items for the Add modal, split by chosen category and narrowed by the search bar
  const modalStock = stockItems
    .filter(s => form.category === 'cabinet' ? s.category === 'Cabinet' : SPARE_CATEGORIES.includes(s.category))
    .filter(s => !stockSearch || s.name?.toLowerCase().includes(stockSearch.toLowerCase()))

  return (
    <div>
      {/* Header */}
      <div className="flex items-center justify-between mb-4">
        <h1 className="page-title mb-0">Enquiries</h1>
        {canEdit && (
          <button
            onClick={() => { resetForm(); setAddModal(true) }}
            className="btn btn-primary"
          >
            + Add Enquiry
          </button>
        )}
      </div>

      {/* Time Filter */}
      <div className="card mb-4">
        <div className="flex items-center gap-3 flex-wrap">
          <div className="flex gap-2">
            <button
              onClick={() => setTimeFilter('month')}
              className={`btn btn-sm ${timeFilter === 'month' ? 'btn-primary' : 'btn-ghost'}`}
            >
              📅 Month
            </button>
            <button
              onClick={() => setTimeFilter('week')}
              className={`btn btn-sm ${timeFilter === 'week' ? 'btn-primary' : 'btn-ghost'}`}
            >
              📆 Week
            </button>
            <button
              onClick={() => setTimeFilter('custom')}
              className={`btn btn-sm ${timeFilter === 'custom' ? 'btn-primary' : 'btn-ghost'}`}
            >
              📊 Custom
            </button>
          </div>

          {timeFilter === 'month' && (
            <div className="flex gap-2 items-center">
              <button className="btn btn-sm" onClick={() => setMonthDate(m => subMonths(m, 1))}>←</button>
              <span className="text-sm font-medium min-w-[120px] text-center">
                {format(monthDate, 'MMMM yyyy')}
              </span>
              <button className="btn btn-sm" onClick={() => setMonthDate(m => addMonths(m, 1))}>→</button>
            </div>
          )}

          {timeFilter === 'week' && (
            <div className="flex gap-2 items-center">
              <button className="btn btn-sm" onClick={() => setMonthDate(m => subMonths(m, 1))}>←</button>
              <span className="text-sm font-medium">
                Week of {format(startOfWeek(monthDate), 'MMM dd')}
              </span>
              <button className="btn btn-sm" onClick={() => setMonthDate(m => addMonths(m, 1))}>→</button>
            </div>
          )}

          {timeFilter === 'custom' && (
            <div className="flex gap-2">
              <input
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="input input-sm"
              />
              <span>to</span>
              <input
                type="date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                className="input input-sm"
              />
            </div>
          )}
        </div>
      </div>

      {/* Stats Overview */}
      <div className="grid grid-cols-2 md:grid-cols-6 gap-3 mb-4">
        <div className="card text-center">
          <div className="text-2xl font-bold text-brand">{stats.total}</div>
          <div className="text-xs text-gray-500">Total Enquiries</div>
        </div>
        <div className="card text-center">
          <div className="text-2xl font-bold text-orange-500">{stats.pending}</div>
          <div className="text-xs text-gray-500">Pending</div>
        </div>
        <div className="card text-center">
          <div className="text-2xl font-bold text-blue-500">{stats.assigned}</div>
          <div className="text-xs text-gray-500">Assigned</div>
        </div>
        <div className="card text-center">
          <div className="text-2xl font-bold text-cyan-500">{stats.need_to_followup}</div>
          <div className="text-xs text-gray-500">Follow-up</div>
        </div>
        <div className="card text-center">
          <div className="text-2xl font-bold text-green-500">{stats.completed}</div>
          <div className="text-xs text-gray-500">Completed</div>
        </div>
        <div className="card text-center">
          <div className="text-2xl font-bold text-red-500">{conversionRate}%</div>
          <div className="text-xs text-gray-500">Conversion</div>
        </div>
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
        {/* Status Distribution */}
        <div className="card">
          <h3 className="font-semibold mb-3">Status Distribution</h3>
          <div style={{ maxWidth: '250px', margin: '0 auto' }}>
            <Doughnut
              data={{
                labels: Object.keys(statusCounts),
                datasets: [{
                  data: Object.values(statusCounts),
                  backgroundColor: ['#F59E0B', '#3B82F6', '#06B6D4', '#10B981', '#EF4444'],
                  borderColor: '#fff',
                  borderWidth: 2
                }]
              }}
              options={{
                responsive: true,
                maintainAspectRatio: true,
                plugins: { legend: { position: 'bottom', labels: { padding: 15 } } }
              }}
            />
          </div>
        </div>

        {/* Inquiry Type Distribution Pie Chart */}
        <div className="card">
          <h3 className="font-semibold mb-3">Inquiry Types Breakdown</h3>
          <div style={{ maxWidth: '250px', margin: '0 auto' }}>
            <Pie
              data={{
                labels: Object.keys(typeCounts),
                datasets: [{
                  data: Object.values(typeCounts),
                  backgroundColor: ['#8B5CF6', '#EC4899', '#F59E0B', '#3B82F6'],
                  borderColor: '#fff',
                  borderWidth: 2
                }]
              }}
              options={{
                responsive: true,
                maintainAspectRatio: true,
                plugins: { legend: { position: 'bottom', labels: { padding: 15, font: { size: 11 } } } }
              }}
            />
          </div>
        </div>
      </div>

      {/* Second Row Charts */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
        {/* Daily Enquiries Trend */}
        {barLabels.length > 0 && (
          <div className="card">
            <h3 className="font-semibold mb-3">Daily Enquiries Trend</h3>
            <Bar
              data={{
                labels: barLabels,
                datasets: [{
                  label: 'Enquiries',
                  data: barData,
                  backgroundColor: '#3B82F6',
                  borderColor: '#0B8284',
                  borderWidth: 1,
                  borderRadius: 4
                }]
              }}
              options={{
                responsive: true,
                maintainAspectRatio: true,
                plugins: { legend: { display: false } },
                scales: { y: { beginAtZero: true } }
              }}
            />
          </div>
        )}

        {/* Conversion Funnel Bar Chart */}
        {stats.total > 0 && (
          <div className="card">
            <h3 className="font-semibold mb-3">Conversion Funnel</h3>
            <Bar
              data={{
                labels: Object.keys(conversionFunnel),
                datasets: [{
                  label: 'Count',
                  data: Object.values(conversionFunnel),
                  backgroundColor: ['#3B82F6', '#06B6D4', '#0EA5E9', '#10B981'],
                  borderColor: ['#0B8284', '#49A6A7', '#0C3032', '#059669'],
                  borderWidth: 1,
                  borderRadius: 4
                }]
              }}
              options={{
                indexAxis: 'y',
                responsive: true,
                maintainAspectRatio: true,
                plugins: { legend: { display: false } },
                scales: { x: { beginAtZero: true } }
              }}
            />
          </div>
        )}
      </div>

      {/* Status Progress Detailed View */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
        {/* Status Percentage Bar */}
        <div className="card">
          <h3 className="font-semibold mb-4">Status Percentage</h3>
          <div className="space-y-3">
            {Object.entries(statusCounts).map(([status, count]) => {
              const percentage = stats.total > 0 ? Math.round((count / stats.total) * 100) : 0
              return (
                <div key={status}>
                  <div className="flex justify-between text-xs mb-1">
                    <span className="font-medium">{status}</span>
                    <span>{count} ({percentage}%)</span>
                  </div>
                  <div className="w-full bg-gray-200 rounded-full h-2">
                    <div
                      className="bg-blue-500 h-2 rounded-full"
                      style={{ width: `${percentage}%` }}
                    ></div>
                  </div>
                </div>
              )
            })}
          </div>
        </div>

        {/* Inquiry Type Percentage Bar */}
        <div className="card">
          <h3 className="font-semibold mb-4">Inquiry Type Percentage</h3>
          <div className="space-y-3">
            {Object.entries(typeCounts).map(([type, count]) => {
              const percentage = stats.total > 0 ? Math.round((count / stats.total) * 100) : 0
              return (
                <div key={type}>
                  <div className="flex justify-between text-xs mb-1">
                    <span className="font-medium">{type}</span>
                    <span>{count} ({percentage}%)</span>
                  </div>
                  <div className="w-full bg-gray-200 rounded-full h-2">
                    <div
                      className="bg-purple-500 h-2 rounded-full"
                      style={{ width: `${percentage}%` }}
                    ></div>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      </div>

      {/* Filters and Search */}
      <div className="card mb-4">
        <div className="flex flex-col gap-3">
          <input
            type="text"
            placeholder="Search by name, phone, or model..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="input input-sm"
          />
          <div className="flex gap-2 flex-wrap">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="input input-sm"
            >
              <option value="all">All Status</option>
              <option value="pending">Pending</option>
              <option value="assigned">Assigned</option>
              <option value="completed">Completed</option>
              <option value="rejected">Rejected</option>
            </select>
            <select
              value={inquiryTypeFilter}
              onChange={(e) => setInquiryTypeFilter(e.target.value)}
              className="input input-sm"
            >
              <option value="all">All Types</option>
              <option value="new_installation">New Installation</option>
              <option value="spare">Spare</option>
              <option value="service_call">Service Call</option>
            </select>
          </div>
        </div>
      </div>

      {/* Table */}
      <div className="card overflow-x-auto">
        <h3 className="font-semibold mb-3">
          Enquiries ({filteredEnquiries.length})
        </h3>
        {loading ? (
          <div className="text-center py-8 text-gray-500">Loading...</div>
        ) : filteredEnquiries.length === 0 ? (
          <div className="text-center py-8 text-gray-500">No enquiries found</div>
        ) : (
          <table className="w-full text-sm">
            <thead className="bg-gray-50">
              <tr>
                <th className="px-4 py-2 text-left">Customer</th>
                <th className="px-4 py-2 text-left">Phone</th>
                <th className="px-4 py-2 text-left">Model</th>
                <th className="px-4 py-2 text-left">Type</th>
                <th className="px-4 py-2 text-left">Status</th>
                <th className="px-4 py-2 text-left">Date</th>
                <th className="px-4 py-2 text-left">Spare</th>
                <th className="px-4 py-2 text-left">Price</th>
                <th className="px-4 py-2 text-left">Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredEnquiries.map(e => (
                <tr key={e.id} className="border-b hover:bg-gray-50">
                  <td className="px-4 py-2">{e.customer_name}</td>
                  <td className="px-4 py-2">{e.customer_mobile}</td>
                  <td className="px-4 py-2 text-xs text-gray-600">{e.product_type || '-'}</td>
                  <td className="px-4 py-2 text-xs">
                    <span className="px-2 py-1 bg-blue-100 text-blue-700 rounded">
                      {INQUIRY_TYPES[e.inquiry_type] || e.inquiry_type}
                    </span>
                  </td>
                  <td className="px-4 py-2">
                    <span className={`badge ${STATUS_COLORS[e.status]}`}>
                      {STATUS_LABELS[e.status]}
                    </span>
                  </td>
                  <td className="px-4 py-2 text-xs text-gray-600">
                    {e.created_at ? format(parseISO(e.created_at), 'MMM dd, yyyy') : '-'}
                  </td>
                  <td className="px-4 py-2 text-xs text-gray-600">{e.spare_type || '-'}</td>
                  <td className="px-4 py-2 text-xs text-gray-600">
                    {e.spare_amount ? `₹${e.spare_amount.toLocaleString()}` : '-'}
                  </td>
                  <td className="px-4 py-2">
                    {canEdit && (
                      <div className="flex items-center gap-2">
                        <select
                          value={e.status}
                          onChange={(ev) => handleUpdateEnquiry(e, { status: ev.target.value })}
                          className="input input-xs"
                        >
                          <option value="pending">Pending</option>
                          <option value="assigned">Assigned</option>
                          <option value="need_to_followup">Follow-up</option>
                          <option value="completed">Completed</option>
                          <option value="rejected">Rejected</option>
                        </select>
                        <button
                          onClick={() => openEditEnquiry(e)}
                          className="text-xs text-green-600 hover:underline whitespace-nowrap"
                        >
                          Edit
                        </button>
                        <button
                          onClick={() => handleDeleteEnquiry(e)}
                          className="text-xs text-red-600 hover:underline whitespace-nowrap"
                        >
                          Delete
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Add Enquiry Modal */}
      <Modal
        open={addModal}
        onClose={() => { setAddModal(false); resetForm() }}
        title={editingId ? 'Edit Enquiry' : 'Add New Enquiry'}
      >
        <div className="space-y-4">
          <input
            type="text"
            placeholder="Customer Name"
            value={form.customer_name}
            onChange={(e) => setForm({ ...form, customer_name: e.target.value })}
            className="input"
          />
          <input
            type="tel"
            placeholder="Phone Number"
            value={form.customer_mobile}
            onChange={(e) => setForm({ ...form, customer_mobile: e.target.value })}
            className="input"
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label>
              <span className="label">Area{!editingId && ' *'}</span>
              <input
                ref={areaInput}
                type="text"
                required={!editingId}
                placeholder="Enter area"
                value={form.customer_area}
                onChange={(e) => setForm({ ...form, customer_area: e.target.value })}
                className="input"
              />
            </label>
            <label>
              <span className="label">Address (optional)</span>
              <input
                type="text"
                placeholder="Enter address"
                value={form.customer_address}
                onChange={(e) => setForm({ ...form, customer_address: e.target.value })}
                className="input"
              />
            </label>
          </div>

          {/* Wants to buy toggle */}
          <div>
            <label className="label mb-1">Does the customer want to buy now?</label>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setForm({ ...form, wants_to_buy: true })}
                className={`flex-1 py-2 rounded-lg border-2 font-medium transition ${
                  form.wants_to_buy
                    ? 'bg-green-50 border-green-500 text-green-700'
                    : 'bg-white border-gray-200 text-gray-600 hover:bg-gray-50'
                }`}
              >
                🛒 Yes, buying now
              </button>
              <button
                type="button"
                onClick={() => setForm({ ...form, wants_to_buy: false, items: [], spare_amount: '' })}
                className={`flex-1 py-2 rounded-lg border-2 font-medium transition ${
                  !form.wants_to_buy
                    ? 'bg-amber-50 border-amber-500 text-amber-700'
                    : 'bg-white border-gray-200 text-gray-600 hover:bg-gray-50'
                }`}
              >
                📞 No, just enquiry
              </button>
            </div>
          </div>

          {/* Buy block — only when the customer is purchasing now */}
          {form.wants_to_buy && (
            <>
              {/* Category selector */}
              <div>
                <label className="label mb-1">Category</label>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setForm({ ...form, category: 'spare' })}
                    className={`flex-1 py-2 rounded-lg border-2 font-medium transition ${
                      form.category === 'spare'
                        ? 'bg-blue-50 border-blue-500 text-blue-700'
                        : 'bg-white border-gray-200 text-gray-600 hover:bg-gray-50'
                    }`}
                  >
                    🔧 Spare
                  </button>
                  <button
                    type="button"
                    onClick={() => setForm({ ...form, category: 'cabinet' })}
                    className={`flex-1 py-2 rounded-lg border-2 font-medium transition ${
                      form.category === 'cabinet'
                        ? 'bg-purple-50 border-purple-500 text-purple-700'
                        : 'bg-white border-gray-200 text-gray-600 hover:bg-gray-50'
                    }`}
                  >
                    🗄️ Model
                  </button>
                </div>
              </div>

              {/* Inventory picker with search */}
              <div>
                <label className="label mb-1">Select {form.category === 'cabinet' ? 'Model' : 'Spare'} from Inventory</label>
                <input
                  type="text"
                  placeholder="Search inventory..."
                  value={stockSearch}
                  onChange={(e) => setStockSearch(e.target.value)}
                  className="input mb-2"
                />
                <div className="border border-gray-200 rounded-lg max-h-48 overflow-y-auto divide-y divide-gray-100">
                  {modalStock.length === 0 ? (
                    <div className="px-3 py-4 text-xs text-gray-400 text-center">No matching inventory items</div>
                  ) : (
                    modalStock.map(item => {
                      const selected = form.items.some(i => i.stock_id === item.id)
                      const outOfStock = (Number(item.qty) || 0) <= 0
                      const branchLabel = item.branch === 'head_office' ? '📦 Head Office' : '🏢 Branch 1'
                      return (
                        <button
                          type="button"
                          key={item.id}
                          disabled={outOfStock}
                          onClick={() => { if (!outOfStock) addItem(item) }}
                          className={`w-full text-left px-3 py-2 flex items-center justify-between gap-2 text-sm transition ${
                            outOfStock ? 'bg-gray-50 opacity-60 cursor-not-allowed' : selected ? 'bg-blue-50' : 'hover:bg-gray-50'
                          }`}
                        >
                          <span className="flex items-center gap-2 min-w-0">
                            {outOfStock ? <span className="text-red-400">⊘</span> : selected ? <span className="text-blue-600">✓</span> : <span className="text-gray-300">＋</span>}
                            <span className={`font-medium truncate ${outOfStock ? 'text-gray-400' : 'text-gray-800'}`}>{item.name}</span>
                          </span>
                          <span className="text-xs whitespace-nowrap">
                            {outOfStock
                              ? <span className="text-red-500 font-medium">{branchLabel} · Out of stock</span>
                              : <span className="text-gray-500">{branchLabel} · Qty {item.qty} · ₹{item.selling_price}</span>}
                          </span>
                        </button>
                      )
                    })
                  )}
                </div>

                {/* Selected items cart */}
                {form.items.length > 0 && (
                  <div className="mt-2 space-y-1">
                    <div className="text-xs font-semibold text-gray-700">Selected ({form.items.length}):</div>
                    {form.items.map(it => (
                      <div key={it.stock_id} className="flex items-center justify-between gap-2 bg-blue-50 border border-blue-200 rounded px-2 py-1 text-sm">
                        <span className="truncate font-medium text-gray-800">{it.name}</span>
                        <span className="flex items-center gap-2 whitespace-nowrap">
                          <input
                            type="number"
                            min="1"
                            value={it.qty}
                            onChange={(e) => setItemQty(it.stock_id, e.target.value)}
                            className="input w-14 text-center py-0.5 text-xs"
                          />
                          <button
                            type="button"
                            onClick={() => removeItem(it.stock_id)}
                            className="text-red-500 hover:text-red-700 text-xs"
                            title="Remove"
                          >
                            ✕
                          </button>
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Amount */}
              <div>
                <label className="label mb-1">Amount (₹)</label>
                <input
                  type="number"
                  placeholder="Enter amount"
                  value={form.spare_amount}
                  onChange={(e) => setForm({ ...form, spare_amount: e.target.value })}
                  className="input"
                  min="0"
                  step="100"
                />
                {form.items.length > 0 && (
                  <p className="text-xs text-gray-500 mt-1">
                    Inventory list price: ₹{form.items.reduce((s, i) => s + (Number(i.price) || 0) * (Number(i.qty) || 1), 0).toLocaleString()}
                  </p>
                )}
              </div>
            </>
          )}

          {/* Inquiry Type */}
          <div>
            <label className="label mb-1">Inquiry Type</label>
            <select
              className="input"
              value={form.inquiry_type}
              onChange={(e) => setForm({ ...form, inquiry_type: e.target.value })}
            >
              <option value="new_installation">New Installation</option>
              <option value="spare">Spare</option>
              <option value="service_call">Service Call</option>
            </select>
          </div>

          {/* Source */}
          <div>
            <label className="label mb-1">Source</label>
            <select
              className="input"
              value={form.source}
              onChange={(e) => setForm({ ...form, source: e.target.value })}
            >
              {SOURCE_OPTIONS.map(s => (
                <option key={s.value} value={s.value}>{s.label}</option>
              ))}
            </select>
          </div>

          {/* Date */}
          <div>
            <label className="label mb-1">Date</label>
            <input
              type="date"
              className="input"
              value={form.enquiry_date}
              onChange={(e) => setForm({ ...form, enquiry_date: e.target.value })}
            />
          </div>

          {/* Status */}
          <div>
            <label className="label mb-1">Status</label>
            <select
              className="input"
              value={form.status}
              onChange={(e) => setForm({ ...form, status: e.target.value })}
            >
              <option value="pending">Pending</option>
              <option value="assigned">Assigned</option>
              <option value="need_to_followup">Follow-up</option>
              <option value="completed">Completed</option>
              <option value="rejected">Rejected</option>
            </select>
          </div>

          {/* Notes */}
          <div>
            <label className="label mb-1">Notes</label>
            <textarea
              className="input"
              rows="3"
              placeholder="Any notes about this enquiry…"
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
            />
          </div>
        </div>
        <ModalFooter>
          <button
            onClick={() => { setAddModal(false); resetForm() }}
            className="px-4 py-2 text-xs font-medium text-gray-700 bg-gray-200 hover:bg-gray-300 rounded-lg transition-colors"
          >
            Cancel
          </button>
          <button
            onClick={handleSaveEnquiry}
            className="px-4 py-2 text-xs font-medium bg-blue-600 text-white hover:bg-blue-700 rounded-lg transition-colors"
          >
            {editingId ? 'Save Changes' : 'Add Enquiry'}
          </button>
        </ModalFooter>
      </Modal>
    </div>
  )
}
