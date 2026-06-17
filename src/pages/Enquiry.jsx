import { useEffect, useState } from 'react'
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
  service: 'Service',
  new_connection: 'New Connection',
  service_call: 'Service Call'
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
  const [editModal, setEditModal] = useState(null)
  const [form, setForm] = useState({
    customer_name: '',
    customer_mobile: '',
    product_type: '',
    inquiry_type: 'new_installation',
    status: 'pending',
    spare_type: '',
    spare_amount: 0,
    notes: ''
  })
  const [loading, setLoading] = useState(true)

  useEffect(() => { 
    console.log('Enquiry component mounted, loading enquiries...')
    loadEnquiries() 
  }, [inventoryLocation])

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

  async function handleAddEnquiry() {
    if (!form.customer_name || !form.customer_mobile) {
      alert('Please fill in customer name and phone number')
      return
    }

    const { data, error } = await supabase.from('call_enquiries').insert([{
      phone: form.customer_mobile,
      customer_name: form.customer_name,
      customer_mobile: form.customer_mobile,
      product_type: form.product_type,
      inquiry_type: form.inquiry_type,
      status: form.status,
      spare_type: form.spare_type || null,
      spare_amount: parseFloat(form.spare_amount) || 0,
      notes: form.notes,
      created_at: new Date().toISOString()
    }])

    if (error) {
      console.error('Error adding enquiry:', error)
      alert('Failed to add enquiry')
    } else {
      await logAction(user, 'enquiry', `New enquiry added for ${form.customer_name}`)
      setForm({
        customer_name: '',
        customer_mobile: '',
        product_type: '',
        inquiry_type: 'new_installation',
        status: 'pending',
        spare_type: '',
        spare_amount: 0,
        notes: ''
      })
      setAddModal(false)
      loadEnquiries()
    }
  }

  async function handleUpdateEnquiry(enquiryId, updates) {
    const { error } = await supabase.from('call_enquiries')
      .update(updates)
      .eq('id', enquiryId)

    if (error) {
      console.error('Error updating enquiry:', error)
      alert('Failed to update enquiry')
    } else {
      await logAction(user, 'enquiry', `Enquiry ${enquiryId.slice(0, 8)} updated to ${updates.status}`)
      loadEnquiries()
    }
  }

  async function handleDeleteEnquiry(enquiryId) {
    if (!confirm('Delete this enquiry?')) return
    
    const { error } = await supabase.from('call_enquiries')
      .delete()
      .eq('id', enquiryId)

    if (error) {
      console.error('Error deleting enquiry:', error)
      alert('Failed to delete enquiry')
    } else {
      await logAction(user, 'enquiry', 'Enquiry deleted')
      loadEnquiries()
    }
  }

  const canEdit = user.role === 'admin' || user.role === 'manager'

  return (
    <div>
      {/* Header */}
      <div className="flex items-center justify-between mb-4">
        <h1 className="page-title mb-0">Enquiries</h1>
        {canEdit && (
          <button
            onClick={() => setAddModal(true)}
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
                  borderColor: '#185FA5',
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
                  borderColor: ['#185FA5', '#0891B2', '#0284C7', '#059669'],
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
              <option value="service">Service</option>
              <option value="new_connection">New Connection</option>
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
                      <select
                        value={e.status}
                        onChange={(ev) => handleUpdateEnquiry(e.id, { status: ev.target.value })}
                        className="input input-xs"
                      >
                        <option value="pending">Pending</option>
                        <option value="assigned">Assigned</option>
                        <option value="need_to_followup">Follow-up</option>
                        <option value="completed">Completed</option>
                        <option value="rejected">Rejected</option>
                      </select>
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
        onClose={() => {
          setAddModal(false)
          setForm({
            customer_name: '',
            customer_mobile: '',
            product_type: '',
            inquiry_type: 'new_installation',
            status: 'pending',
            spare_type: '',
            spare_amount: 0,
            notes: ''
          })
        }} 
        title="Add New Enquiry"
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
          <input
            type="text"
            placeholder="Model (Optional)"
            value={form.product_type}
            onChange={(e) => setForm({ ...form, product_type: e.target.value })}
            className="input"
          />
          <select
            value={form.inquiry_type}
            onChange={(e) => setForm({ ...form, inquiry_type: e.target.value })}
            className="input"
          >
            <option value="new_installation">New Installation</option>
            <option value="service_call">Service Call</option>
            <option value="service">Service</option>
            <option value="new_connection">New Connection</option>
          </select>
          <select
            value={form.status}
            onChange={(e) => setForm({ ...form, status: e.target.value })}
            className="input"
          >
            <option value="pending">Pending</option>
            <option value="assigned">Assigned</option>
            <option value="need_to_followup">Need Follow-up</option>
            <option value="completed">Completed</option>
            <option value="rejected">Rejected</option>
          </select>
          <input
            type="text"
            placeholder="Spare Type (Optional)"
            value={form.spare_type}
            onChange={(e) => setForm({ ...form, spare_type: e.target.value })}
            className="input"
          />
          <input
            type="number"
            placeholder="Spare Amount (₹) (Optional)"
            value={form.spare_amount}
            onChange={(e) => setForm({ ...form, spare_amount: e.target.value })}
            className="input"
            min="0"
            step="100"
          />
          <textarea
            placeholder="Notes (Optional)"
            value={form.notes}
            onChange={(e) => setForm({ ...form, notes: e.target.value })}
            className="input"
            rows="3"
          ></textarea>
        </div>
        <ModalFooter>
          <button
            onClick={() => {
              setAddModal(false)
              setForm({
                customer_name: '',
                customer_mobile: '',
                product_type: '',
                inquiry_type: 'new_installation',
                status: 'pending',
                spare_type: '',
                spare_amount: 0,
                notes: ''
              })
            }}
            className="px-4 py-2 text-xs font-medium text-gray-700 bg-gray-200 hover:bg-gray-300 rounded-lg transition-colors"
          >
            Cancel
          </button>
          <button
            onClick={handleAddEnquiry}
            className="px-4 py-2 text-xs font-medium bg-blue-600 text-white hover:bg-blue-700 rounded-lg transition-colors"
          >
            Add Enquiry
          </button>
        </ModalFooter>
      </Modal>
    </div>
  )
}
