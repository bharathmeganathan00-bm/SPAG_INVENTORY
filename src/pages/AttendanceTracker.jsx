// Attendance Tracker - View attendance history and analytics
import React, { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext.jsx';
import Toast from '../components/Toast.jsx';
import { supabase } from '../lib/supabase.js';
import {
  getTodayAttendance,
  getAttendanceByDateRange,
  getEmployeeAttendance,
  enrichAttendanceWithUserNames,
  formatTime,
  formatDate,
  formatDuration,
  calculateTotalMinutes,
} from '../lib/attendanceUtils.js';

const AttendanceTracker = () => {
  const { user } = useAuth();
  const [view, setView] = useState('today'); // 'today', 'date-range', 'employee'
  const [attendance, setAttendance] = useState([]);
  const [loading, setLoading] = useState(false);
  const [toast, setToast] = useState(null);
  const [technicians, setTechnicians] = useState([]);
  const [selectedTechnician, setSelectedTechnician] = useState('');
  const [leavePermissionData, setLeavePermissionData] = useState([]);

  // Form states
  const [startDate, setStartDate] = useState(
    new Date().toISOString().split('T')[0]
  );
  const [endDate, setEndDate] = useState(
    new Date().toISOString().split('T')[0]
  );
  const [employeeId, setEmployeeId] = useState('');

  // Fetch data on component mount
  useEffect(() => {
    fetchTechnicians();
    handleViewChange('today');
  }, []);

  const fetchTechnicians = async () => {
    try {
      const { data, error } = await supabase
        .from('users')
        .select('id, user_metadata->>full_name as name, email, role')
        .in('role', ['admin', 'technician', 'manager'])
        .order('user_metadata->>full_name', { ascending: true });

      if (error) throw error;
      console.log('Fetched personnel:', data);
      setTechnicians(data || []);
    } catch (error) {
      console.error('Error fetching personnel:', error);
    }
  };

  const fetchLeavePermissionData = async (technicianId, month) => {
    try {
      // Get month range
      const [year, monthNum] = month.split('-');
      const startOfMonth = `${year}-${monthNum}-01`;
      const endOfMonth = new Date(parseInt(year), parseInt(monthNum), 0).toISOString().split('T')[0];

      const { data, error } = await supabase
        .from('leave_requests')
        .select('*')
        .eq('technician_id', technicianId)
        .gte('requested_at', startOfMonth)
        .lte('requested_at', endOfMonth)
        .order('requested_at', { ascending: false });

      if (error) throw error;
      setLeavePermissionData(data || []);
    } catch (error) {
      console.error('Error fetching leave/permission data:', error);
    }
  };

  const handleTechnicianChange = (techId) => {
    console.log('Selected technician:', techId);
    setSelectedTechnician(techId);
    if (techId) {
      const currentMonth = new Date().toISOString().slice(0, 7); // YYYY-MM
      fetchLeavePermissionData(techId, currentMonth);
    } else {
      setLeavePermissionData([]);
    }
  };

  const handleViewChange = async (newView) => {
    setView(newView);
    setLoading(true);
    try {
      let data = [];
      switch (newView) {
        case 'today':
          data = await getTodayAttendance();
          break;
        case 'date-range':
          if (startDate && endDate) {
            data = await getAttendanceByDateRange(startDate, endDate);
          }
          break;
        case 'employee':
          if (employeeId.trim()) {
            data = await getEmployeeAttendance(employeeId);
          } else {
            setToast({
              message: 'Please enter employee ID',
              type: 'warning',
            });
            setView(view);
            setLoading(false);
            return;
          }
          break;
        default:
          break;
      }
      
      // Merge checkout data
      const mergedData = await mergeCheckoutData(data);
      setAttendance(mergedData);
    } catch (error) {
      setToast({
        message: error.message || 'Error fetching attendance',
        type: 'error',
      });
      setView(view);
    } finally {
      setLoading(false);
    }
  };

  const mergeCheckoutData = async (attendanceData) => {
    try {
      // Fetch all checkout logs
      const { data: checkoutLogs, error } = await supabase
        .from('checkout_logs')
        .select('*');

      if (error) {
        console.error('Error fetching checkout logs:', error);
        return attendanceData;
      }

      // Merge checkout data with attendance records
      const mergedData = attendanceData.map((attendance) => {
        const checkout = checkoutLogs?.find(
          (log) =>
            log.technician_id === attendance.employee_id &&
            new Date(log.check_in_time).toDateString() ===
              new Date(attendance.attendance_date).toDateString()
        );

        // Calculate total minutes from check-in and check-out times
        let totalMinutes = null;
        if (checkout?.check_in_time && checkout?.check_out_time) {
          totalMinutes = calculateTotalMinutes(checkout.check_in_time, checkout.check_out_time);
        }

        return {
          ...attendance,
          check_out_time: checkout?.check_out_time || null,
          total_hours: checkout?.total_hours || null,
          total_minutes: totalMinutes,
          checkout_type: checkout?.checkout_type || 'pending',
        };
      });

      return mergedData;
    } catch (error) {
      console.error('Error merging checkout data:', error);
      return attendanceData;
    }
  };

  const handleDateRangeSearch = async () => {
    if (!startDate || !endDate) {
      setToast({
        message: 'Please select both start and end dates',
        type: 'warning',
      });
      return;
    }

    if (new Date(startDate) > new Date(endDate)) {
      setToast({
        message: 'Start date cannot be after end date',
        type: 'warning',
      });
      return;
    }

    setLoading(true);
    try {
      const data = await getAttendanceByDateRange(startDate, endDate);
      const mergedData = await mergeCheckoutData(data);
      setAttendance(mergedData);
    } catch (error) {
      setToast({
        message: error.message || 'Error fetching attendance',
        type: 'error',
      });
    } finally {
      setLoading(false);
    }
  };

  const handleEmployeeSearch = async () => {
    if (!employeeId.trim()) {
      setToast({
        message: 'Please enter employee ID',
        type: 'warning',
      });
      return;
    }

    setLoading(true);
    try {
      const data = await getEmployeeAttendance(employeeId);
      const mergedData = await mergeCheckoutData(data);
      setAttendance(mergedData);
    } catch (error) {
      setToast({
        message: error.message || 'Error fetching attendance',
        type: 'error',
      });
    } finally {
      setLoading(false);
    }
  };

  // Calculate statistics
  const filteredAttendance = selectedTechnician 
    ? attendance.filter(a => {
        const match = a.employee_id === selectedTechnician;
        console.log(`Checking ${a.employee_id} === ${selectedTechnician}: ${match}`);
        return match;
      })
    : attendance;

  console.log('Total attendance records:', attendance.length);
  console.log('Filtered attendance records:', filteredAttendance.length);
  console.log('Selected technician ID:', selectedTechnician);

  const stats = {
    totalRecords: filteredAttendance.length,
    uniqueEmployees: new Set(filteredAttendance.map((a) => a.employee_id)).size,
    uniqueDates: new Set(filteredAttendance.map((a) => a.attendance_date)).size,
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-blue-50 to-indigo-100 py-8 px-4">
      <div className="max-w-6xl mx-auto">
        {/* Header */}
        <div className="text-center mb-8">
          <h1 className="text-4xl font-bold text-gray-800 mb-2">
            📊 Attendance Tracker
          </h1>
          <p className="text-gray-600">View and analyze attendance records</p>
        </div>

        {/* View Selector */}
        <div className="bg-white rounded-xl shadow-lg p-6 mb-8">
          <div className="grid md:grid-cols-3 gap-4">
            <button
              onClick={() => handleViewChange('today')}
              className={`p-4 rounded-lg font-bold transition-all ${
                view === 'today'
                  ? 'bg-blue-600 text-white shadow-lg'
                  : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
              }`}
            >
              📅 Today
            </button>
            <button
              onClick={() => setView('date-range')}
              className={`p-4 rounded-lg font-bold transition-all ${
                view === 'date-range'
                  ? 'bg-blue-600 text-white shadow-lg'
                  : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
              }`}
            >
              📆 Date Range
            </button>
            <button
              onClick={() => setView('employee')}
              className={`p-4 rounded-lg font-bold transition-all ${
                view === 'employee'
                  ? 'bg-blue-600 text-white shadow-lg'
                  : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
              }`}
            >
              👤 Employee
            </button>
          </div>
        </div>

        {/* Search Filters */}
        {view === 'date-range' && (
          <div className="bg-white rounded-xl shadow-lg p-6 mb-8">
            <h3 className="text-xl font-bold text-gray-800 mb-4">
              Search by Date Range
            </h3>
            <div className="grid md:grid-cols-3 gap-4">
              <div>
                <label className="block text-gray-700 font-semibold mb-2">
                  Start Date
                </label>
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="w-full px-4 py-2 border-2 border-gray-200 rounded-lg focus:outline-none focus:border-blue-500"
                />
              </div>
              <div>
                <label className="block text-gray-700 font-semibold mb-2">
                  End Date
                </label>
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="w-full px-4 py-2 border-2 border-gray-200 rounded-lg focus:outline-none focus:border-blue-500"
                />
              </div>
              <div className="flex items-end">
                <button
                  onClick={handleDateRangeSearch}
                  disabled={loading}
                  className="w-full px-4 py-2 bg-blue-600 text-white rounded-lg font-bold hover:bg-blue-700 transition-colors disabled:bg-gray-400"
                >
                  {loading ? 'Searching...' : 'Search'}
                </button>
              </div>
            </div>
          </div>
        )}

        {view === 'employee' && (
          <div className="bg-white rounded-xl shadow-lg p-6 mb-8">
            <h3 className="text-xl font-bold text-gray-800 mb-4">
              Search by Employee
            </h3>
            <div className="flex gap-4">
              <div className="flex-1">
                <input
                  type="text"
                  placeholder="Enter Employee ID (e.g., EMP001)"
                  value={employeeId}
                  onChange={(e) => setEmployeeId(e.target.value)}
                  className="w-full px-4 py-2 border-2 border-gray-200 rounded-lg focus:outline-none focus:border-blue-500"
                />
              </div>
              <button
                onClick={handleEmployeeSearch}
                disabled={loading}
                className="px-6 py-2 bg-blue-600 text-white rounded-lg font-bold hover:bg-blue-700 transition-colors disabled:bg-gray-400"
              >
                {loading ? 'Searching...' : 'Search'}
              </button>
            </div>
          </div>
        )}

        {/* Technician Filter & Leave/Permission */}
        <div className="bg-white rounded-xl shadow-lg p-6 mb-8">
          <h3 className="text-xl font-bold text-gray-800 mb-4">📋 Filter by Technician / Personnel</h3>
          <div className="grid md:grid-cols-2 gap-4 mb-6">
            <div>
              <label className="block text-gray-700 font-semibold mb-2">Select Person</label>
              <select
                value={selectedTechnician}
                onChange={(e) => handleTechnicianChange(e.target.value)}
                className="w-full px-4 py-2 border-2 border-gray-200 rounded-lg focus:outline-none focus:border-blue-500"
              >
                <option value="">-- All Personnel --</option>
                {technicians.map((tech) => (
                  <option key={tech.id} value={tech.id}>
                    {tech.name || tech.email} ({tech.role})
                  </option>
                ))}
              </select>
            </div>
            {selectedTechnician && (
              <div className="bg-blue-100 border-l-4 border-blue-500 p-3 rounded">
                <p className="text-sm text-blue-900 font-semibold">
                  ✓ Filtering: {technicians.find(t => t.id === selectedTechnician)?.name || 'Selected'}
                </p>
                <p className="text-xs text-blue-700 mt-1">
                  Found {filteredAttendance.length} records
                </p>
                <p className="text-xs text-blue-600 mt-1 font-mono">
                  ID: {selectedTechnician}
                </p>
              </div>
            )}
          </div>

          {/* Leave & Permission Requests */}
          {selectedTechnician && leavePermissionData.length > 0 && (
            <div className="bg-blue-50 border-l-4 border-blue-500 p-4 rounded mt-6">
              <h4 className="font-bold text-blue-900 mb-3">📅 Leave & Permission Requests (This Month)</h4>
              <div className="space-y-2">
                {leavePermissionData.map((request) => (
                  <div key={request.id} className="bg-white p-3 rounded border border-blue-200 text-sm">
                    <div className="flex justify-between items-start">
                      <div>
                        <span className={`badge ${request.request_type === 'permission' ? 'bg-yellow-100 text-yellow-700' : 'bg-purple-100 text-purple-700'} px-2 py-1 rounded-full text-xs font-bold`}>
                          {request.request_type === 'permission' ? '⏱️ Permission' : '📅 Leave'}
                        </span>
                        <p className="mt-1 text-gray-700">
                          {request.request_type === 'permission' 
                            ? `${request.permission_hours}h ${request.permission_minutes}m - ${request.permission_reason}`
                            : `${request.leave_date} - ${request.leave_reason}`
                          }
                        </p>
                      </div>
                      <span className={`badge text-xs font-bold px-2 py-1 rounded ${
                        request.status === 'approved' ? 'bg-green-100 text-green-700' :
                        request.status === 'rejected' ? 'bg-red-100 text-red-700' :
                        'bg-orange-100 text-orange-700'
                      }`}>
                        {request.status === 'approved' ? '✓ Approved' : request.status === 'rejected' ? '✗ Rejected' : '⏳ Pending'}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Debug Info: Show available employee IDs */}
          {attendance.length > 0 && (
            <div className="bg-gray-50 border border-gray-200 p-4 rounded mt-6 text-xs text-gray-600">
              <p className="font-bold mb-2">🔍 Debug: Available Employee IDs in Data</p>
              <div className="flex flex-wrap gap-2">
                {Array.from(new Set(attendance.map(a => a.employee_id))).map(empId => (
                  <span 
                    key={empId} 
                    className={`px-2 py-1 rounded font-mono ${
                      selectedTechnician === empId 
                        ? 'bg-blue-200 text-blue-800 font-bold' 
                        : 'bg-gray-200 text-gray-700'
                    }`}
                  >
                    {empId}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Statistics */}
        {filteredAttendance.length > 0 && (
          <div className="grid md:grid-cols-4 gap-4 mb-8">
            {selectedTechnician && (
              <div className="bg-blue-50 rounded-lg shadow-lg p-6 border-l-4 border-blue-500">
                <div className="text-2xl font-bold text-blue-600">
                  {filteredAttendance.length}
                </div>
                <p className="text-gray-600 mt-2 text-sm">Records for Selected</p>
              </div>
            )}
            <div className="bg-white rounded-lg shadow-lg p-6 text-center">
              <div className="text-4xl font-bold text-blue-600">
                {stats.totalRecords}
              </div>
              <p className="text-gray-600 mt-2">Total Records</p>
            </div>
            <div className="bg-white rounded-lg shadow-lg p-6 text-center">
              <div className="text-4xl font-bold text-green-600">
                {stats.uniqueEmployees}
              </div>
              <p className="text-gray-600 mt-2">Unique Employees</p>
            </div>
            <div className="bg-white rounded-lg shadow-lg p-6 text-center">
              <div className="text-4xl font-bold text-purple-600">
                {stats.uniqueDates}
              </div>
              <p className="text-gray-600 mt-2">Unique Dates</p>
            </div>
          </div>
        )}

        {/* Attendance Table */}
        <div className="bg-white rounded-xl shadow-lg overflow-hidden">
          <div className="p-6 border-b border-gray-200">
            <h3 className="text-xl font-bold text-gray-800">
              {view === 'today' && 'Today\'s Attendance'}
              {view === 'date-range' && `Attendance: ${formatDate(startDate)} to ${formatDate(endDate)}`}
              {view === 'employee' && `Attendance History - Employee: ${employeeId}`}
            </h3>
          </div>

          {loading ? (
            <div className="p-8 text-center">
              <div className="w-8 h-8 border-4 border-blue-500 border-t-transparent rounded-full animate-spin mx-auto"></div>
              <p className="text-gray-600 mt-4">Loading attendance records...</p>
            </div>
          ) : filteredAttendance.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead className="bg-gray-100 border-b border-gray-200">
                  <tr>
                    <th className="px-6 py-3 text-left text-sm font-bold text-gray-700">
                      #
                    </th>
                    <th className="px-6 py-3 text-left text-sm font-bold text-gray-700">
                      Employee Name
                    </th>
                    <th className="px-6 py-3 text-left text-sm font-bold text-gray-700">
                      Employee ID
                    </th>
                    <th className="px-6 py-3 text-left text-sm font-bold text-gray-700">
                      Check-in Time
                    </th>
                    <th className="px-6 py-3 text-left text-sm font-bold text-gray-700">
                      Check-out Time
                    </th>
                    <th className="px-6 py-3 text-left text-sm font-bold text-gray-700">
                      Total Hours
                    </th>
                    <th className="px-6 py-3 text-left text-sm font-bold text-gray-700">
                      Checkout Type
                    </th>
                    <th className="px-6 py-3 text-left text-sm font-bold text-gray-700">
                      Date
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {filteredAttendance.map((record, index) => (
                    <tr
                      key={record.id}
                      className="border-b border-gray-200 hover:bg-gray-50 transition-colors"
                    >
                      <td className="px-6 py-4 text-sm text-gray-700">
                        {index + 1}
                      </td>
                      <td className="px-6 py-4 text-sm font-semibold text-gray-800">
                        {record.employee_name}
                      </td>
                      <td className="px-6 py-4 text-sm text-gray-700">
                        <span className="bg-blue-100 text-blue-700 px-3 py-1 rounded-full">
                          {record.employee_id}
                        </span>
                      </td>
                      <td className="px-6 py-4 text-sm font-mono text-green-600">
                        {formatTime(record.check_in_time)}
                      </td>
                      <td className="px-6 py-4 text-sm font-mono text-red-600">
                        {record.check_out_time ? formatTime(record.check_out_time) : '⏳ Pending'}
                      </td>
                      <td className="px-6 py-4 text-sm font-semibold text-blue-600">
                        {record.total_minutes ? formatDuration(record.total_minutes) : record.total_hours ? `${record.total_hours.toFixed(2)}h` : '—'}
                      </td>
                      <td className="px-6 py-4 text-sm">
                        <span className={`px-3 py-1 rounded-full font-semibold ${
                          record.checkout_type === 'normal' ? 'bg-green-100 text-green-700' :
                          record.checkout_type === 'permission' ? 'bg-yellow-100 text-yellow-700' :
                          record.checkout_type === 'leave' ? 'bg-purple-100 text-purple-700' :
                          'bg-gray-100 text-gray-700'
                        }`}>
                          {record.checkout_type === 'normal' ? '✓ Normal' :
                           record.checkout_type === 'permission' ? '⏱️ Permission' :
                           record.checkout_type === 'leave' ? '📅 Leave' :
                           'Pending'}
                        </span>
                      </td>
                      <td className="px-6 py-4 text-sm text-gray-700">
                        {formatDate(record.attendance_date)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="p-12 text-center">
              <p className="text-gray-500 text-lg">📭 No attendance records found</p>
              <p className="text-gray-400 text-sm mt-2">
                Try adjusting your search criteria.
              </p>
            </div>
          )}
        </div>

        {/* Export Info */}
        <div className="mt-8 bg-blue-50 border-l-4 border-blue-500 rounded-lg p-6">
          <h4 className="font-bold text-blue-900 mb-2">💡 Features</h4>
          <ul className="text-blue-800 text-sm space-y-1">
            <li>✓ View check-in and check-out times</li>
            <li>✓ Track total hours worked per employee</li>
            <li>✓ See checkout type: Normal, Permission, or Leave</li>
            <li>✓ Use "Today" view for real-time monitoring</li>
            <li>✓ Use "Date Range" for weekly or monthly reports</li>
            <li>✓ Use "Employee" view to track individual attendance</li>
            <li>✓ Records are sorted by most recent first</li>
          </ul>
        </div>
      </div>

      {/* Toast Notification */}
      {toast && (
        <Toast
          message={toast.message}
          type={toast.type}
          onClose={() => setToast(null)}
        />
      )}
    </div>
  );
};

export default AttendanceTracker;
