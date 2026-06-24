import React, { useState, useEffect } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import Modal, { ModalFooter } from '../components/Modal'
import { fmt12 } from '../lib/utils'

export default function LeavePermission() {
  const { user } = useAuth()
  const [requests, setRequests] = useState([])
  const [requestModal, setRequestModal] = useState(false)
  const [filterStatus, setFilterStatus] = useState('all')
  const [requestType, setRequestType] = useState('permission') // 'leave' or 'permission'
  
  // Permission fields
  const [permissionHours, setPermissionHours] = useState(0)
  const [permissionMinutes, setPermissionMinutes] = useState(0)
  const [permissionReason, setPermissionReason] = useState('')
  
  // Leave fields
  const [leaveDate, setLeaveDate] = useState(new Date().toISOString().split('T')[0])
  const [leaveEndDate, setLeaveEndDate] = useState(new Date().toISOString().split('T')[0])
  const [leaveReason, setLeaveReason] = useState('')
  
  const [approvalModal, setApprovalModal] = useState(null)
  const [rejectionReason, setRejectionReason] = useState('')
  
  const isTechnician = user?.role === 'technician'
  const isAdmin = user?.role === 'admin'
  const isManager = user?.role === 'manager'
  const canSubmitRequest = user?.role === 'technician' || user?.role === 'admin'
  const canApprove = user?.role === 'manager' || user?.role === 'admin'

  useEffect(() => {
    loadRequests()
  }, [user])

  async function loadRequests() {
    // Approvers (admin / manager) see every request so they can review them.
    // A technician (submit-only) sees just their own requests.
    let query = supabase.from('leave_requests').select('*')

    if (!canApprove) {
      query = query.eq('technician_id', user.id)
    }

    const { data } = await query.order('requested_at', { ascending: false })
    setRequests(data || [])
  }

  async function submitRequest() {
    if (requestType === 'permission') {
      if (permissionHours === 0 && permissionMinutes === 0) {
        alert('Please enter hours or minutes')
        return
      }
      if (!permissionReason.trim()) {
        alert('Please enter reason')
        return
      }
    } else {
      if (!leaveDate || !leaveEndDate || !leaveReason.trim()) {
        alert('Please fill all fields')
        return
      }
      if (leaveEndDate < leaveDate) {
        alert('Leave end date cannot be before the start date')
        return
      }
    }

    try {
      const payload = {
        technician_id: user.id,
        technician_name: user.name || user.email || 'Unknown User',
        request_type: requestType,
        status: 'pending'
      }

      if (requestType === 'permission') {
        payload.permission_hours = parseInt(permissionHours)
        payload.permission_minutes = parseInt(permissionMinutes)
        payload.permission_reason = permissionReason
      } else {
        payload.leave_date = leaveDate
        payload.leave_end_date = leaveEndDate
        payload.leave_reason = leaveReason
      }

      let { error } = await supabase.from('leave_requests').insert(payload)
      // If the multi-day leave_end_date column hasn't been added yet, retry without it
      if (error && /leave_end_date|column/i.test(error.message || '')) {
        const { leave_end_date, ...noEnd } = payload
        ;({ error } = await supabase.from('leave_requests').insert(noEnd))
      }

      if (error) throw error

      // Log to update_log
      await supabase.from('update_log').insert({
        category: 'leave',
        description: `${user.name || user.email} submitted ${requestType} request`,
        by_id: user.id,
        by_name: user.name || user.email,
        by_role: user.role,
        logged_at: new Date().toISOString()
      })

      alert('Request submitted successfully!')
      resetForm()
      setRequestModal(false)
      loadRequests()
    } catch (err) {
      alert('Error: ' + err.message)
    }
  }

  async function approveRequest(id) {
    try {
      const { error } = await supabase.from('leave_requests')
        .update({
          status: 'approved',
          approved_by_id: user.id,
          approved_by_name: user.name || user.email,
          approved_at: new Date().toISOString()
        })
        .eq('id', id)
      
      if (error) throw error
      
      // Log to update_log
      await supabase.from('update_log').insert({
        category: 'leave',
        description: `${user.name || user.email} approved a leave/permission request`,
        by_id: user.id,
        by_name: user.name || user.email,
        by_role: user.role,
        logged_at: new Date().toISOString()
      })
      
      alert('Request approved!')
      setApprovalModal(null)
      loadRequests()
    } catch (err) {
      alert('Error: ' + err.message)
    }
  }

  async function rejectRequest(id) {
    if (!rejectionReason.trim()) {
      alert('Please enter rejection reason')
      return
    }

    try {
      const { error } = await supabase.from('leave_requests')
        .update({
          status: 'rejected',
          approved_by_id: user.id,
          approved_by_name: user.name || user.email,
          approved_at: new Date().toISOString(),
          rejection_reason: rejectionReason
        })
        .eq('id', id)
      
      if (error) throw error
      
      // Log to update_log
      await supabase.from('update_log').insert({
        category: 'leave',
        description: `${user.name || user.email} rejected a leave/permission request`,
        by_id: user.id,
        by_name: user.name || user.email,
        by_role: user.role,
        logged_at: new Date().toISOString()
      })
      
      alert('Request rejected!')
      setApprovalModal(null)
      setRejectionReason('')
      loadRequests()
    } catch (err) {
      alert('Error: ' + err.message)
    }
  }

  function resetForm() {
    setRequestType('permission')
    setPermissionHours(0)
    setPermissionMinutes(0)
    setPermissionReason('')
    setLeaveDate(new Date().toISOString().split('T')[0])
    setLeaveEndDate(new Date().toISOString().split('T')[0])
    setLeaveReason('')
  }

  const filtered = requests
    .filter(r => filterStatus === 'all' ? true : r.status === filterStatus)

  const STATUS_COLORS = {
    pending: 'badge-warn',
    approved: 'badge-ok',
    rejected: 'badge-danger'
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <h1 className="page-title mb-0">Leave & Permission</h1>
        {canSubmitRequest && (
          <button 
            className="btn-primary btn-sm rounded-lg"
            onClick={() => setRequestModal(true)}
          >
            + New Request
          </button>
        )}
      </div>

      {/* Filters */}
      <div className="flex gap-2">
        <select 
          className="input w-32"
          value={filterStatus}
          onChange={e => setFilterStatus(e.target.value)}
        >
          <option value="all">All Status</option>
          <option value="pending">Pending</option>
          <option value="approved">Approved</option>
          <option value="rejected">Rejected</option>
        </select>
      </div>

      {/* Table */}
      <div className="bg-white border border-gray-100 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="bg-blue-50">
                <th className="th">Technician</th>
                <th className="th">Type</th>
                <th className="th">Details</th>
                <th className="th">Reason</th>
                <th className="th">Status</th>
                <th className="th">Requested</th>
                {canApprove && <th className="th">Action</th>}
              </tr>
            </thead>
            <tbody>
              {filtered.map(r => (
                <tr key={r.id} className="hover:bg-gray-50">
                  <td className="td font-medium">{r.technician_name}</td>
                  <td className="td">
                    <span className={r.request_type === 'permission' ? 'text-blue-600' : 'text-purple-600'}>
                      {r.request_type === 'permission' ? '⏱️ Permission' : '📅 Leave'}
                    </span>
                  </td>
                  <td className="td">
                    {r.request_type === 'permission' ? (
                      <span className="font-mono bg-blue-50 px-2 py-1 rounded">
                        {r.permission_hours}h {r.permission_minutes}m
                      </span>
                    ) : (
                      <span className="font-mono bg-purple-50 px-2 py-1 rounded">
                        {r.leave_end_date && r.leave_end_date !== r.leave_date
                          ? `${r.leave_date} → ${r.leave_end_date}`
                          : r.leave_date}
                      </span>
                    )}
                  </td>
                  <td className="td text-gray-600">{r.request_type === 'permission' ? r.permission_reason : r.leave_reason}</td>
                  <td className="td">
                    <span className={`badge ${STATUS_COLORS[r.status]}`}>
                      {r.status === 'pending' ? '⏳ Pending' : r.status === 'approved' ? '✓ Approved' : '✗ Rejected'}
                    </span>
                  </td>
                  <td className="td text-gray-500 text-xs">{fmt12(r.requested_at)}</td>
                  {canApprove && (
                    <td className="td">
                      {r.status === 'pending' && r.technician_id !== user.id ? (
                        <button
                          className="btn btn-sm text-blue-600"
                          onClick={() => setApprovalModal(r)}
                        >
                          Review
                        </button>
                      ) : (
                        <span className="text-gray-300">—</span>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {filtered.length === 0 && <p className="text-xs text-gray-400 text-center py-8">No requests found</p>}
      </div>

      {/* New Request Modal */}
      {requestModal && canSubmitRequest && (
        <Modal 
          title="New Leave/Permission Request" 
          onClose={() => { setRequestModal(false); resetForm() }}
          size="md"
        >
          <div className="space-y-4">
            {/* Request Type */}
            <div>
              <label className="label mb-2">Request Type</label>
              <div className="flex gap-2">
                <button
                  onClick={() => { setRequestType('permission'); setLeaveReason('') }}
                  className={`flex-1 py-2 rounded-lg border-2 font-medium transition ${
                    requestType === 'permission'
                      ? 'bg-blue-50 border-blue-500 text-blue-700'
                      : 'bg-white border-gray-200 text-gray-600 hover:bg-gray-50'
                  }`}
                >
                  ⏱️ Permission (Hours/Minutes)
                </button>
                <button
                  onClick={() => { setRequestType('leave'); setPermissionReason('') }}
                  className={`flex-1 py-2 rounded-lg border-2 font-medium transition ${
                    requestType === 'leave'
                      ? 'bg-purple-50 border-purple-500 text-purple-700'
                      : 'bg-white border-gray-200 text-gray-600 hover:bg-gray-50'
                  }`}
                >
                  📅 Leave (Full Day)
                </button>
              </div>
            </div>

            {/* Permission Fields */}
            {requestType === 'permission' && (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="label">Hours</label>
                    <input 
                      type="number" 
                      className="input"
                      min="0"
                      max="8"
                      value={permissionHours}
                      onChange={e => setPermissionHours(e.target.value)}
                      placeholder="0"
                    />
                  </div>
                  <div>
                    <label className="label">Minutes</label>
                    <input 
                      type="number" 
                      className="input"
                      min="0"
                      max="59"
                      value={permissionMinutes}
                      onChange={e => setPermissionMinutes(e.target.value)}
                      placeholder="0"
                    />
                  </div>
                </div>
                <div>
                  <label className="label">Reason</label>
                  <textarea 
                    className="input"
                    rows="3"
                    value={permissionReason}
                    onChange={e => setPermissionReason(e.target.value)}
                    placeholder="e.g., Doctor appointment, emergency work, etc."
                  />
                </div>
              </>
            )}

            {/* Leave Fields */}
            {requestType === 'leave' && (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="label">From Date</label>
                    <input
                      type="date"
                      className="input"
                      value={leaveDate}
                      onChange={e => {
                        const v = e.target.value
                        setLeaveDate(v)
                        if (leaveEndDate < v) setLeaveEndDate(v) // keep the range valid
                      }}
                    />
                  </div>
                  <div>
                    <label className="label">To Date</label>
                    <input
                      type="date"
                      className="input"
                      min={leaveDate}
                      value={leaveEndDate}
                      onChange={e => setLeaveEndDate(e.target.value)}
                    />
                  </div>
                </div>
                {leaveDate && leaveEndDate && leaveEndDate >= leaveDate && (
                  <p className="text-xs text-gray-500">
                    Total: {Math.round((new Date(leaveEndDate) - new Date(leaveDate)) / 86400000) + 1} full day(s)
                  </p>
                )}
                <div>
                  <label className="label">Reason</label>
                  <textarea 
                    className="input"
                    rows="3"
                    value={leaveReason}
                    onChange={e => setLeaveReason(e.target.value)}
                    placeholder="e.g., Personal, Medical, Family emergency, etc."
                  />
                </div>
              </>
            )}
          </div>

          <ModalFooter>
            <button className="btn" onClick={() => { setRequestModal(false); resetForm() }}>Cancel</button>
            <button className="btn-primary rounded-lg px-4 py-1.5 text-sm" onClick={submitRequest}>Submit Request</button>
          </ModalFooter>
        </Modal>
      )}

      {/* Approval Modal */}
      {approvalModal && canApprove && (
        <Modal 
          title={`Review Request: ${approvalModal.technician_name}`}
          onClose={() => { setApprovalModal(null); setRejectionReason('') }}
          size="md"
        >
          <div className="space-y-3 bg-gray-50 p-3 rounded mb-4">
            <div>
              <span className="text-xs text-gray-600">Type:</span>
              <p className="font-medium">{approvalModal.request_type === 'permission' ? '⏱️ Permission' : '📅 Leave'}</p>
            </div>
            {approvalModal.request_type === 'permission' ? (
              <>
                <div>
                  <span className="text-xs text-gray-600">Duration:</span>
                  <p className="font-mono font-medium">{approvalModal.permission_hours}h {approvalModal.permission_minutes}m</p>
                </div>
                <div>
                  <span className="text-xs text-gray-600">Reason:</span>
                  <p className="text-sm">{approvalModal.permission_reason}</p>
                </div>
              </>
            ) : (
              <>
                <div>
                  <span className="text-xs text-gray-600">Date:</span>
                  <p className="font-mono font-medium">
                    {approvalModal.leave_end_date && approvalModal.leave_end_date !== approvalModal.leave_date
                      ? `${approvalModal.leave_date} → ${approvalModal.leave_end_date}`
                      : approvalModal.leave_date}
                  </p>
                </div>
                <div>
                  <span className="text-xs text-gray-600">Reason:</span>
                  <p className="text-sm">{approvalModal.leave_reason}</p>
                </div>
              </>
            )}
          </div>

          {/* Rejection Reason */}
          <div>
            <label className="label">Rejection Reason (if declining)</label>
            <textarea 
              className="input"
              rows="2"
              value={rejectionReason}
              onChange={e => setRejectionReason(e.target.value)}
              placeholder="Optional: Explain why you're rejecting this request"
            />
          </div>

          <ModalFooter>
            <button 
              className="btn text-red-600"
              onClick={() => rejectRequest(approvalModal.id)}
            >
              ✗ Reject
            </button>
            <button 
              className="btn-primary rounded-lg px-4 py-1.5 text-sm"
              onClick={() => approveRequest(approvalModal.id)}
            >
              ✓ Approve
            </button>
          </ModalFooter>
        </Modal>
      )}
    </div>
  )
}
