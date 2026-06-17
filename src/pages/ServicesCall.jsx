import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { fmtD, fmt12, logAction } from '../lib/utils'
import Modal, { ModalFooter } from '../components/Modal'

export default function ServiceCalls() {
  const { user } = useAuth()
  const [enquiries, setEnquiries] = useState([])
  const [customers, setCustomers] = useState([])
  const [loading, setLoading] = useState(true)
  const [searchTerm, setSearchTerm] = useState('')
  const [currentPage, setCurrentPage] = useState(1)
  const itemsPerPage = 15
  
  // Selected customer and their enquiries
  const [selectedCustomer, setSelectedCustomer] = useState(null)
  const [customerEnquiries, setCustomerEnquiries] = useState([])
  const [showCustomerModal, setShowCustomerModal] = useState(false)
  
  // Modals for enquiry actions
  const [showCallModal, setShowCallModal] = useState(false)
  const [showConfirmModal, setShowConfirmModal] = useState(false)
  const [showServiceModal, setShowServiceModal] = useState(false)
  const [selectedEnquiry, setSelectedEnquiry] = useState(null)
  
  // Form states
  const [callStatus, setCallStatus] = useState('called_no_answer')
  const [callNotes, setCallNotes] = useState('')
  const [scheduledDate, setScheduledDate] = useState('')
  const [serviceDate, setServiceDate] = useState('')
  const [serviceAmount, setServiceAmount] = useState(0)
  const [receivedAmount, setReceivedAmount] = useState(0)
  const [sparesReplaced, setSparesReplaced] = useState('')

  useEffect(() => { 
    loadData()
    
    // Subscribe to real-time changes
    const subscription = supabase
      .channel('call_enquiries_updates')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'call_enquiries' },
        () => loadData()
      )
      .subscribe()
    
    return () => subscription.unsubscribe()
  }, [])

  async function loadData() {
    setLoading(true)
    
    // Try to auto-generate service call enquiries (optional - continues if fails)
    try {
      const { error } = await supabase.rpc('generate_call_enquiries')
      if (error) {
        console.warn('Auto-generation skipped (function may not be deployed yet)')
      }
    } catch (err) {
      // Silently fail - continue loading existing enquiries
      console.warn('Auto-generation unavailable')
    }
    
    // Load ALL enquiries (for counting per customer)
    let allEnquiries = []
    let page = 0
    let hasMore = true
    
    while (hasMore) {
      const start = page * 1000
      const end = start + 999
      const { data: enq } = await supabase
        .from('call_enquiries')
        .select('*')
        .order('due_date', { ascending: false })
        .range(start, end)
      
      if (!enq || enq.length === 0) {
        hasMore = false
      } else {
        allEnquiries = [...allEnquiries, ...enq]
        hasMore = enq.length === 1000
        page++
      }
    }
    
    // Load B2C customers
    const { data: cust } = await supabase
      .from('customers')
      .select('*')
      .eq('business_type', 'b2c')
      .eq('status', 'completed')
      .order('name', { ascending: true })
    
    setEnquiries(allEnquiries)
    setCustomers(cust || [])
    setCurrentPage(1)
    setLoading(false)
  }

  // Get pending enquiries for a customer
  function getCustomerEnquiries(customerId) {
    return enquiries.filter(e => 
      e.customer_id === customerId && 
      !['service_done', 'skipped'].includes(e.call_status)
    )
  }

  // Count pending enquiries for a customer
  function getPendingCount(customerId) {
    return getCustomerEnquiries(customerId).length
  }

  function openCustomerModal(customer) {
    setSelectedCustomer(customer)
    const custEnq = getCustomerEnquiries(customer.id)
    setCustomerEnquiries(custEnq)
    setShowCustomerModal(true)
  }

  function openCallModal(enq) {
    setSelectedEnquiry(enq)
    setCallStatus('called_no_answer')
    setCallNotes('')
    setShowCallModal(true)
  }

  async function recordCall() {
    if (!selectedEnquiry) return

    const updates = {
      call_status: callStatus,
      call_attempts: (selectedEnquiry.call_attempts || 0) + 1,
      last_called_at: new Date().toISOString(),
      last_called_by: user.name,
      notes: callNotes || selectedEnquiry.notes,
      updated_at: new Date().toISOString()
    }

    const { error } = await supabase
      .from('call_enquiries')
      .update(updates)
      .eq('id', selectedEnquiry.id)

    if (error) {
      alert('Error: ' + error.message)
    } else {
      await logAction(user, 'service_calls', `Call recorded: ${selectedEnquiry.customer_name} - ${callStatus}`)
      setShowCallModal(false)
      loadData()
    }
  }

  function openConfirmModal(enq) {
    setSelectedEnquiry(enq)
    setScheduledDate('')
    setShowConfirmModal(true)
  }

  async function confirmService() {
    if (!selectedEnquiry || !scheduledDate) {
      alert('Please select a scheduled date')
      return
    }

    const { error } = await supabase
      .from('call_enquiries')
      .update({
        call_status: 'confirmed',
        confirmed_at: new Date().toISOString(),
        confirmed_by: user.name,
        scheduled_date: scheduledDate,
        updated_at: new Date().toISOString()
      })
      .eq('id', selectedEnquiry.id)

    if (error) {
      alert('Error: ' + error.message)
    } else {
      await logAction(user, 'service_calls', `Service confirmed: ${selectedEnquiry.customer_name}`)
      setShowConfirmModal(false)
      loadData()
    }
  }

  function openServiceModal(enq) {
    setSelectedEnquiry(enq)
    setServiceDate(enq.scheduled_date || new Date().toISOString().split('T')[0])
    setServiceAmount(0)
    setReceivedAmount(0)
    setSparesReplaced('')
    setShowServiceModal(true)
  }

  async function completeService() {
    if (!selectedEnquiry || !serviceDate) {
      alert('Please fill service date')
      return
    }

    if (!serviceAmount || serviceAmount <= 0) {
      alert('Please enter service amount')
      return
    }

    try {
      const serviceCall = {
        customer_id: selectedEnquiry.customer_id,
        call_datetime: new Date(serviceDate + 'T12:00:00').toISOString(),
        total_amount: Number(serviceAmount) || 0,
        received_amount: Number(receivedAmount) || 0,
        pending_amount: (Number(serviceAmount) || 0) - (Number(receivedAmount) || 0),
        payment_mode: 'CASH',
        admin_note: `Via service call - ${selectedEnquiry.service_type}`,
        status: 'complete',
        completed_at: new Date().toISOString(),
        completed_by_name: user.name,
        spares_replaced: sparesReplaced,
        call_enquiry_id: selectedEnquiry.id,
        service_type: selectedEnquiry.service_type
      }

      const { data: newService, error: serviceError } = await supabase
        .from('service_calls')
        .insert([serviceCall])
        .select()
        .single()

      if (serviceError) {
        alert('Error: ' + serviceError.message)
        return
      }

      await supabase
        .from('call_enquiries')
        .update({
          call_status: 'service_done',
          service_call_id: newService.id,
          updated_at: new Date().toISOString()
        })
        .eq('id', selectedEnquiry.id)

      await supabase
        .from('customers')
        .update({
          last_service_date: new Date(serviceDate).toISOString()
        })
        .eq('id', selectedEnquiry.customer_id)

      await logAction(user, 'service_calls', `Service completed: ${selectedEnquiry.customer_name} - ₹${serviceAmount}`)
      setShowServiceModal(false)
      loadData()
    } catch (err) {
      alert('Error: ' + err.message)
    }
  }

  async function skipService(enq) {
    if (!confirm(`Skip service for ${enq.customer_name}?`)) return

    const { error } = await supabase
      .from('call_enquiries')
      .update({
        call_status: 'skipped',
        updated_at: new Date().toISOString()
      })
      .eq('id', enq.id)

    if (error) {
      alert('Error: ' + error.message)
    } else {
      await logAction(user, 'service_calls', `Service skipped: ${enq.customer_name}`)
      loadData()
    }
  }

  // Filter customers with pending enquiries
  const customersWithEnquiries = customers
    .map(c => ({
      ...c,
      pendingCount: getPendingCount(c.id)
    }))
    .filter(c => 
      c.pendingCount > 0 && 
      (c.name?.toLowerCase().includes(searchTerm.toLowerCase()) ||
       c.mobile?.includes(searchTerm))
    )

  const totalPages = Math.ceil(customersWithEnquiries.length / itemsPerPage)
  const startIndex = (currentPage - 1) * itemsPerPage
  const endIndex = startIndex + itemsPerPage
  const paginatedCustomers = customersWithEnquiries.slice(startIndex, endIndex)

  if (loading) {
    return <div className="text-center py-8 text-gray-500">Loading...</div>
  }

  return (
    <div>
      {/* Header */}
      <div className="flex items-center justify-between mb-4">
        <h1 className="page-title mb-0">Service Calls - Customers</h1>
        <div className="text-sm text-gray-600">
          {customersWithEnquiries.length} customers with pending services
        </div>
      </div>

      {/* Search */}
      <div className="card mb-4">
        <input
          type="text"
          placeholder="Search customer name or mobile..."
          className="input w-full"
          value={searchTerm}
          onChange={e => {
            setSearchTerm(e.target.value)
            setCurrentPage(1)
          }}
        />
      </div>

      {/* Desktop - Table View */}
      <div className="card overflow-auto hidden md:block">
        {paginatedCustomers.length === 0 ? (
          <div className="text-center py-8 text-gray-400">
            {searchTerm ? 'No customers match your search' : 'No customers with pending services'}
          </div>
        ) : (
          <>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Customer Name</th>
                  <th>Mobile</th>
                  <th>Area</th>
                  <th>Pending Services</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {paginatedCustomers.map(customer => (
                  <tr key={customer.id}>
                    <td className="font-medium">{customer.name}</td>
                    <td>{customer.mobile}</td>
                    <td className="text-sm text-gray-600">{customer.area}</td>
                    <td>
                      <span className={`badge ${customer.pendingCount > 0 ? 'bg-red-100 text-red-700 font-bold' : 'bg-gray-100'}`}>
                        {customer.pendingCount} service{customer.pendingCount !== 1 ? 's' : ''}
                      </span>
                    </td>
                    <td>
                      <button 
                        className="btn btn-sm bg-blue-500 text-white"
                        onClick={() => openCustomerModal(customer)}
                      >
                        View Services →
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            {/* Pagination */}
            {totalPages > 1 && (
              <div className="flex items-center justify-between p-4 border-t">
                <div className="text-sm text-gray-600">
                  Showing {startIndex + 1} to {Math.min(endIndex, customersWithEnquiries.length)} of {customersWithEnquiries.length}
                </div>
                <div className="flex gap-2">
                  <button
                    className="btn btn-sm"
                    onClick={() => setCurrentPage(Math.max(1, currentPage - 1))}
                    disabled={currentPage === 1}
                  >
                    ← Previous
                  </button>
                  <span className="flex items-center px-3 font-medium">{currentPage} / {totalPages}</span>
                  <button
                    className="btn btn-sm"
                    onClick={() => setCurrentPage(Math.min(totalPages, currentPage + 1))}
                    disabled={currentPage === totalPages}
                  >
                    Next →
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Mobile - Card View */}
      <div className="md:hidden space-y-3">
        {paginatedCustomers.length === 0 ? (
          <div className="card text-center py-8 text-gray-400">
            {searchTerm ? 'No customers match your search' : 'No customers with pending services'}
          </div>
        ) : (
          <>
            {paginatedCustomers.map(customer => (
              <div key={customer.id} className="card p-4 bg-red-50 border-l-4 border-red-500">
                <div className="flex justify-between items-start mb-2">
                  <div>
                    <div className="font-bold text-gray-900">{customer.name}</div>
                    <div className="text-sm text-gray-600">📞 {customer.mobile}</div>
                    <div className="text-sm text-gray-600">📍 {customer.area}</div>
                  </div>
                  <span className="badge bg-red-100 text-red-700 font-bold text-lg px-3 py-1">
                    {customer.pendingCount}
                  </span>
                </div>
                <button 
                  className="btn btn-sm bg-blue-500 text-white w-full"
                  onClick={() => openCustomerModal(customer)}
                >
                  View {customer.pendingCount} Service{customer.pendingCount !== 1 ? 's' : ''} →
                </button>
              </div>
            ))}

            {/* Mobile Pagination */}
            {totalPages > 1 && (
              <div className="card p-3">
                <div className="text-xs text-gray-600 mb-2">
                  {startIndex + 1}–{Math.min(endIndex, customersWithEnquiries.length)} of {customersWithEnquiries.length}
                </div>
                <div className="flex gap-2">
                  <button
                    className="btn btn-sm flex-1"
                    onClick={() => setCurrentPage(Math.max(1, currentPage - 1))}
                    disabled={currentPage === 1}
                  >
                    ← Prev
                  </button>
                  <button
                    className="btn btn-sm flex-1"
                    onClick={() => setCurrentPage(Math.min(totalPages, currentPage + 1))}
                    disabled={currentPage === totalPages}
                  >
                    Next →
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Customer Services Modal */}
      {showCustomerModal && selectedCustomer && (
        <Modal title={`Services - ${selectedCustomer.name}`} onClose={() => setShowCustomerModal(false)}>
          <div className="max-h-[70vh] overflow-y-auto space-y-2">
            {customerEnquiries.length === 0 ? (
              <div className="text-center py-4 text-gray-400">No pending services</div>
            ) : (
              customerEnquiries.map(enq => (
                <div key={enq.id} className="border rounded p-3 bg-gray-50">
                  <div className="grid grid-cols-2 gap-2 mb-2">
                    <div>
                      <div className="text-xs text-gray-500">Due Date</div>
                      <div className="font-bold">{fmtD(enq.due_date)}</div>
                    </div>
                    <div>
                      <div className="text-xs text-gray-500">Service Type</div>
                      <div className="font-bold">{enq.service_type?.replace('_', ' ')}</div>
                    </div>
                  </div>
                  <div className="mb-3 pb-3 border-b">
                    <div className="text-xs text-gray-500">Status</div>
                    <div className="font-semibold text-blue-600">{enq.call_status}</div>
                  </div>
                  <div className="flex gap-2 flex-wrap">
                    {enq.call_status === 'pending' && (
                      <button 
                        className="btn btn-xs bg-blue-500 text-white"
                        onClick={() => {
                          setShowCustomerModal(false)
                          openCallModal(enq)
                        }}
                      >
                        📞 Call
                      </button>
                    )}
                    {['called_no_answer', 'called_callback'].includes(enq.call_status) && (
                      <>
                        <button 
                          className="btn btn-xs bg-blue-500 text-white"
                          onClick={() => {
                            setShowCustomerModal(false)
                            openCallModal(enq)
                          }}
                        >
                          📞 Retry
                        </button>
                        <button 
                          className="btn btn-xs bg-green-500 text-white"
                          onClick={() => {
                            setShowCustomerModal(false)
                            openConfirmModal(enq)
                          }}
                        >
                          ✓ Confirm
                        </button>
                      </>
                    )}
                    {enq.call_status === 'confirmed' && (
                      <button 
                        className="btn btn-xs bg-green-600 text-white"
                        onClick={() => {
                          setShowCustomerModal(false)
                          openServiceModal(enq)
                        }}
                      >
                        ✓ Complete
                      </button>
                    )}
                    <button 
                      className="btn btn-xs bg-gray-400 text-white"
                      onClick={() => {
                        skipService(enq)
                        setShowCustomerModal(false)
                      }}
                    >
                      Skip
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
          <ModalFooter>
            <button className="btn flex-1" onClick={() => setShowCustomerModal(false)}>Close</button>
          </ModalFooter>
        </Modal>
      )}

      {/* Call Modal */}
      {showCallModal && selectedEnquiry && (
        <Modal title="Record Call" onClose={() => setShowCallModal(false)}>
          <div className="space-y-3 max-h-[60vh] overflow-y-auto">
            <div className="pb-2 border-b">
              <div className="font-bold">{selectedEnquiry.customer_name}</div>
              <div className="text-sm text-gray-600">📞 {selectedEnquiry.customer_mobile}</div>
              <div className="text-sm text-gray-600">📍 {selectedEnquiry.customer_area}</div>
            </div>
            <div>
              <label className="label">Call Result</label>
              <select className="input" value={callStatus} onChange={e => setCallStatus(e.target.value)}>
                <option value="called_no_answer">📵 No answer</option>
                <option value="called_callback">📞 Will call back</option>
                <option value="confirmed">✓ Service confirmed</option>
                <option value="skipped">− Customer declined</option>
              </select>
            </div>
            <div>
              <label className="label">Notes</label>
              <textarea
                className="input"
                rows={3}
                value={callNotes}
                onChange={e => setCallNotes(e.target.value)}
                placeholder="Call notes..."
              />
            </div>
          </div>
          <ModalFooter>
            <button className="btn flex-1" onClick={() => setShowCallModal(false)}>Cancel</button>
            <button className="btn btn-primary flex-1" onClick={recordCall}>Save</button>
          </ModalFooter>
        </Modal>
      )}

      {/* Confirm Modal */}
      {showConfirmModal && selectedEnquiry && (
        <Modal title="Confirm Service" onClose={() => setShowConfirmModal(false)}>
          <div className="space-y-3">
            <div className="pb-2 border-b">
              <div className="font-bold">{selectedEnquiry.customer_name}</div>
              <div className="text-sm text-gray-600">{selectedEnquiry.service_type?.replace('_', ' ')}</div>
            </div>
            <div>
              <label className="label">Scheduled Date</label>
              <input
                type="date"
                className="input w-full"
                value={scheduledDate}
                onChange={e => setScheduledDate(e.target.value)}
                min={new Date().toISOString().split('T')[0]}
              />
            </div>
          </div>
          <ModalFooter>
            <button className="btn flex-1" onClick={() => setShowConfirmModal(false)}>Cancel</button>
            <button className="btn btn-primary bg-green-500 flex-1" onClick={confirmService}>Confirm</button>
          </ModalFooter>
        </Modal>
      )}

      {/* Service Modal */}
      {showServiceModal && selectedEnquiry && (
        <Modal title="Complete Service" onClose={() => setShowServiceModal(false)}>
          <div className="space-y-3 max-h-[70vh] overflow-y-auto">
            <div className="pb-2 border-b">
              <div className="font-bold">{selectedEnquiry.customer_name}</div>
              <div className="text-sm text-gray-600">{selectedEnquiry.service_type?.replace('_', ' ')}</div>
            </div>
            <div>
              <label className="label">Service Date</label>
              <input
                type="date"
                className="input w-full"
                value={serviceDate}
                onChange={e => setServiceDate(e.target.value)}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="label">Total Amount (₹)</label>
                <input
                  type="number"
                  className="input w-full"
                  value={serviceAmount}
                  onChange={e => setServiceAmount(e.target.value)}
                />
              </div>
              <div>
                <label className="label">Received (₹)</label>
                <input
                  type="number"
                  className="input w-full"
                  value={receivedAmount}
                  onChange={e => setReceivedAmount(e.target.value)}
                />
              </div>
            </div>
            <div>
              <label className="label">Spares Replaced</label>
              <textarea
                className="input"
                rows={2}
                value={sparesReplaced}
                onChange={e => setSparesReplaced(e.target.value)}
                placeholder="Parts replaced..."
              />
            </div>
            {serviceAmount > 0 && (
              <div className="bg-yellow-50 p-3 rounded text-sm border border-yellow-200">
                <div className="font-bold">Pending: ₹{(Number(serviceAmount) - Number(receivedAmount)).toFixed(2)}</div>
              </div>
            )}
          </div>
          <ModalFooter>
            <button className="btn flex-1" onClick={() => setShowServiceModal(false)}>Cancel</button>
            <button className="btn btn-primary bg-green-600 flex-1" onClick={completeService}>Complete</button>
          </ModalFooter>
        </Modal>
      )}
    </div>
  )
}
