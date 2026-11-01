// Admin & Manager Attendance Dashboard
import React, { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext.jsx';
import Toast from '../components/Toast.jsx';
import {
  getActiveTechnicians,
  getCompletedAttendanceToday,
  getAttendanceByDate,
  getAttendanceSummaryToday,
  formatTime,
  formatDate,
  formatDuration,
  formatTotalHours,
  calculateElapsedTime,
  getTodayDate,
} from '../lib/attendanceUtils.js';

const AttendanceDashboard = ({ userRole = 'admin' }) => {
  const { user } = useAuth();
  const actualUserRole = user?.role || userRole;
  const [view, setView] = useState('overview'); // 'overview', 'active', 'completed', 'daily'
  const [activeTechnicians, setActiveTechnicians] = useState([]);
  const [completedAttendance, setCompletedAttendance] = useState([]);
  const [dailyAttendance, setDailyAttendance] = useState([]);
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(false);
  const [toast, setToast] = useState(null);
  const [selectedDate, setSelectedDate] = useState(getTodayDate());
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedBranch, setSelectedBranch] = useState('ALL');
  const [selectedStatus, setSelectedStatus] = useState('ALL'); // 'ALL', 'Working', 'Completed'
  const [elapsedTimes, setElapsedTimes] = useState({});

  // Branches (you may need to fetch this from your database)
  const branches = ['ALL', 'HEAD_OFFICE', 'BRANCH_1', 'BRANCH_2', 'BRANCH_3'];

  // Load data on mount and set up refresh interval
  useEffect(() => {
    loadDashboardData();
    const interval = setInterval(loadDashboardData, 30000); // Refresh every 30 seconds
    return () => clearInterval(interval);
  }, []);

  // Update elapsed times every second
  useEffect(() => {
    const interval = setInterval(() => {
      setElapsedTimes((prev) => {
        const updated = { ...prev };
        activeTechnicians.forEach((tech) => {
          if (tech.start_time) {
            const elapsed = calculateElapsedTime(tech.start_time);
            updated[tech.id] = elapsed.formatted;
          }
        });
        return updated;
      });
    }, 1000);

    return () => clearInterval(interval);
  }, [activeTechnicians]);

  const loadDashboardData = async () => {
    setLoading(true);
    try {
      // Load all data in parallel
      const [active, completed, summary] = await Promise.all([
        getActiveTechnicians(),
        getCompletedAttendanceToday(),
        getAttendanceSummaryToday(),
      ]);

      setActiveTechnicians(active || []);
      setCompletedAttendance(completed || []);
      setSummary(summary);
    } catch (error) {
      setToast({
        message: `Error loading dashboard data: ${error.message}`,
        type: 'error',
      });
    } finally {
      setLoading(false);
    }
  };

  const loadDailyAttendance = async () => {
    setLoading(true);
    try {
      const data = await getAttendanceByDate(selectedDate);
      setDailyAttendance(data || []);
    } catch (error) {
      setToast({
        message: `Error loading daily attendance: ${error.message}`,
        type: 'error',
      });
    } finally {
      setLoading(false);
    }
  };

  const handleDateChange = async (date) => {
    setSelectedDate(date);
    // Reload data for new date
    setLoading(true);
    try {
      const data = await getAttendanceByDate(date);
      setDailyAttendance(data || []);
    } catch (error) {
      setToast({
        message: `Error loading attendance for selected date: ${error.message}`,
        type: 'error',
      });
    } finally {
      setLoading(false);
    }
  };

  // Filter active technicians by branch, search term, and status
  const filteredActiveTechnicians = activeTechnicians.filter((tech) => {
    const matchesBranch = selectedBranch === 'ALL' || tech.branch === selectedBranch;
    const matchesSearch =
      tech.technician_name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      tech.technician_id.toLowerCase().includes(searchTerm.toLowerCase());
    const matchesStatus = selectedStatus === 'ALL' || selectedStatus === 'Working';
    return matchesBranch && matchesSearch && matchesStatus;
  });

  // Filter completed attendance by branch, search term, and status
  const filteredCompletedAttendance = completedAttendance.filter((att) => {
    const matchesBranch = selectedBranch === 'ALL' || att.branch === selectedBranch;
    const matchesSearch =
      att.technician_name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      att.technician_id.toLowerCase().includes(searchTerm.toLowerCase());
    const matchesStatus = selectedStatus === 'ALL' || selectedStatus === 'Completed';
    return matchesBranch && matchesSearch && matchesStatus;
  });

  // Filter daily attendance by branch, search term, and status
  const filteredDailyAttendance = dailyAttendance.filter((att) => {
    const matchesBranch = selectedBranch === 'ALL' || att.branch === selectedBranch;
    const matchesSearch =
      att.technician_name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      att.technician_id.toLowerCase().includes(searchTerm.toLowerCase());
    const matchesStatus = selectedStatus === 'ALL' || att.status === selectedStatus;
    return matchesBranch && matchesSearch && matchesStatus;
  });

  const exportToCSV = (data, filename) => {
    const headers = ['Technician ID', 'Name', 'Branch', 'Date', 'Start', 'End', 'Duration', 'Status'];
    const rows = data.map((record) => [
      record.technician_id,
      record.technician_name,
      record.branch,
      formatDate(record.attendance_date),
      formatTime(record.start_time),
      record.end_time ? formatTime(record.end_time) : '—',
      record.total_minutes ? formatDuration(record.total_minutes) : '—',
      record.status,
    ]);

    const csvContent = [
      headers.join(','),
      ...rows.map((row) => row.map((cell) => `"${cell}"`).join(',')),
    ].join('\n');

    const blob = new Blob([csvContent], { type: 'text/csv' });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    window.URL.revokeObjectURL(url);
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-blue-50 to-indigo-100 py-8 px-4">
      <div className="max-w-7xl mx-auto">
        {/* Header */}
        <div className="text-center mb-8">
          <h1 className="text-4xl font-bold text-gray-800 mb-2">
            📊 Attendance Management Dashboard
          </h1>
          <p className="text-gray-600">
            {actualUserRole === 'admin' ? 'System Administrator' : 'Manager'} View
          </p>
        </div>

        {/* Summary Cards */}
        {summary && view === 'overview' && (
          <div className="grid md:grid-cols-4 gap-4 mb-8">
            <div className="bg-white rounded-lg shadow-lg p-6 border-t-4 border-blue-500">
              <div className="text-3xl font-bold text-blue-600">{summary.total_technicians}</div>
              <p className="text-gray-600 mt-2">Total Technicians</p>
              <p className="text-xs text-gray-400 mt-1">Registered in system</p>
            </div>

            <div className="bg-white rounded-lg shadow-lg p-6 border-t-4 border-green-500">
              <div className="flex items-baseline gap-2">
                <div className="text-3xl font-bold text-green-600">{summary.currently_working}</div>
                <span className="w-2 h-2 bg-green-500 rounded-full animate-pulse"></span>
              </div>
              <p className="text-gray-600 mt-2">Currently Working</p>
              <p className="text-xs text-gray-400 mt-1">Live sessions</p>
            </div>

            <div className="bg-white rounded-lg shadow-lg p-6 border-t-4 border-purple-500">
              <div className="text-3xl font-bold text-purple-600">{summary.completed}</div>
              <p className="text-gray-600 mt-2">Completed Today</p>
              <p className="text-xs text-gray-400 mt-1">Finished sessions</p>
            </div>

            <div className="bg-white rounded-lg shadow-lg p-6 border-t-4 border-orange-500">
              <div className="text-3xl font-bold text-orange-600">
                {formatDuration(Math.round(Number(summary.total_hours_worked || 0) * 60))}
              </div>
              <p className="text-gray-600 mt-2">Total Hours Today</p>
              <p className="text-xs text-gray-400 mt-1">Aggregated work time</p>
            </div>
          </div>
        )}

        {/* View Selector */}
        <div className="bg-white rounded-xl shadow-lg p-4 mb-8">
          <div className="grid md:grid-cols-4 gap-2">
            <button
              onClick={() => {
                setView('overview');
                loadDashboardData();
              }}
              className={`p-3 rounded-lg font-bold transition-all text-sm ${
                view === 'overview'
                  ? 'bg-blue-600 text-white shadow-lg'
                  : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
              }`}
            >
              📈 Overview
            </button>
            <button
              onClick={() => {
                setView('active');
                loadDashboardData();
              }}
              className={`p-3 rounded-lg font-bold transition-all text-sm ${
                view === 'active'
                  ? 'bg-green-600 text-white shadow-lg'
                  : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
              }`}
            >
              🟢 Currently Working
            </button>
            <button
              onClick={() => {
                setView('completed');
                loadDashboardData();
              }}
              className={`p-3 rounded-lg font-bold transition-all text-sm ${
                view === 'completed'
                  ? 'bg-purple-600 text-white shadow-lg'
                  : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
              }`}
            >
              ✅ Completed
            </button>
            <button
              onClick={() => {
                setView('daily');
                loadDailyAttendance();
              }}
              className={`p-3 rounded-lg font-bold transition-all text-sm ${
                view === 'daily'
                  ? 'bg-orange-600 text-white shadow-lg'
                  : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
              }`}
            >
              📅 Daily Report
            </button>
          </div>
        </div>

        {/* Filters */}
        <div className="bg-white rounded-xl shadow-lg p-6 mb-8">
          <h3 className="text-lg font-bold text-gray-800 mb-4">🔍 Filters</h3>
          <div className="grid md:grid-cols-5 gap-4">
            <div>
              <label className="block text-gray-700 font-semibold mb-2 text-sm">Branch</label>
              <select
                value={selectedBranch}
                onChange={(e) => setSelectedBranch(e.target.value)}
                className="w-full px-4 py-2 border-2 border-gray-200 rounded-lg focus:outline-none focus:border-blue-500 text-sm"
              >
                {branches.map((branch) => (
                  <option key={branch} value={branch}>
                    {branch === 'ALL' ? 'All Branches' : branch}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-gray-700 font-semibold mb-2 text-sm">Status</label>
              <select
                value={selectedStatus}
                onChange={(e) => setSelectedStatus(e.target.value)}
                className="w-full px-4 py-2 border-2 border-gray-200 rounded-lg focus:outline-none focus:border-blue-500 text-sm"
              >
                <option value="ALL">All Statuses</option>
                <option value="Working">Currently Working</option>
                <option value="Completed">Completed</option>
              </select>
            </div>

            <div>
              <label className="block text-gray-700 font-semibold mb-2 text-sm">Search</label>
              <input
                type="text"
                placeholder="Technician name or ID"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full px-4 py-2 border-2 border-gray-200 rounded-lg focus:outline-none focus:border-blue-500 text-sm"
              />
            </div>

            {view === 'daily' && (
              <div>
                <label className="block text-gray-700 font-semibold mb-2 text-sm">Date</label>
                <input
                  type="date"
                  value={selectedDate}
                  onChange={(e) => handleDateChange(e.target.value)}
                  className="w-full px-4 py-2 border-2 border-gray-200 rounded-lg focus:outline-none focus:border-blue-500 text-sm"
                />
              </div>
            )}

            <div className="flex items-end">
              <button
                onClick={() => {
                  setSearchTerm('');
                  setSelectedBranch('ALL');
                  setSelectedStatus('ALL');
                }}
                className="w-full px-4 py-2 bg-gray-500 text-white rounded-lg hover:bg-gray-600 transition-colors text-sm font-bold"
              >
                🔄 Reset Filters
              </button>
            </div>
          </div>
        </div>

        {/* Currently Working View */}
        {view === 'active' && (
          <div className="bg-white rounded-xl shadow-lg overflow-hidden">
            <div className="p-6 border-b border-gray-200 flex justify-between items-center">
              <h3 className="text-xl font-bold text-gray-800">
                🟢 Currently Working Technicians ({filteredActiveTechnicians.length})
              </h3>
              {filteredActiveTechnicians.length > 0 && (
                <button
                  onClick={() =>
                    exportToCSV(
                      filteredActiveTechnicians,
                      `active-technicians-${getTodayDate()}.csv`
                    )
                  }
                  className="px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 transition-colors text-sm font-bold"
                >
                  📥 Export CSV
                </button>
              )}
            </div>

            {loading ? (
              <div className="p-8 text-center">
                <div className="w-8 h-8 border-4 border-blue-500 border-t-transparent rounded-full animate-spin mx-auto"></div>
                <p className="text-gray-600 mt-4">Loading active technicians...</p>
              </div>
            ) : filteredActiveTechnicians.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead className="bg-gray-100 border-b border-gray-200">
                    <tr>
                      <th className="px-6 py-3 text-left text-sm font-bold text-gray-700">#</th>
                      <th className="px-6 py-3 text-left text-sm font-bold text-gray-700">Technician Name</th>
                      <th className="px-6 py-3 text-left text-sm font-bold text-gray-700">ID</th>
                      <th className="px-6 py-3 text-left text-sm font-bold text-gray-700">Branch</th>
                      <th className="px-6 py-3 text-left text-sm font-bold text-gray-700">Start Time</th>
                      <th className="px-6 py-3 text-left text-sm font-bold text-gray-700">Live Timer</th>
                      <th className="px-6 py-3 text-left text-sm font-bold text-gray-700">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredActiveTechnicians.map((tech, index) => (
                      <tr key={tech.id} className="border-b border-gray-200 hover:bg-gray-50 transition-colors">
                        <td className="px-6 py-4 text-sm text-gray-700 font-bold">{index + 1}</td>
                        <td className="px-6 py-4 text-sm font-semibold text-gray-800">{tech.technician_name}</td>
                        <td className="px-6 py-4 text-sm">
                          <span className="bg-blue-100 text-blue-700 px-3 py-1 rounded-full text-xs font-bold">
                            {tech.technician_id.substring(0, 8)}...
                          </span>
                        </td>
                        <td className="px-6 py-4 text-sm text-gray-700">{tech.branch}</td>
                        <td className="px-6 py-4 text-sm font-mono text-gray-800">{formatTime(tech.start_time)}</td>
                        <td className="px-6 py-4 text-sm font-mono font-bold">
                          <span className="bg-green-100 text-green-700 px-3 py-1 rounded text-lg">
                            {elapsedTimes[tech.id] || '00:00:00'}
                          </span>
                        </td>
                        <td className="px-6 py-4 text-sm">
                          <div className="flex items-center gap-2">
                            <span className="w-3 h-3 bg-green-500 rounded-full animate-pulse"></span>
                            <span className="bg-green-100 text-green-800 px-3 py-1 rounded-full font-semibold text-xs">
                              Working
                            </span>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="p-12 text-center">
                <p className="text-gray-500 text-lg">🟢 No technicians currently working</p>
              </div>
            )}
          </div>
        )}

        {/* Completed View */}
        {view === 'completed' && (
          <div className="bg-white rounded-xl shadow-lg overflow-hidden">
            <div className="p-6 border-b border-gray-200 flex justify-between items-center">
              <h3 className="text-xl font-bold text-gray-800">
                ✅ Completed Today ({filteredCompletedAttendance.length})
              </h3>
              {filteredCompletedAttendance.length > 0 && (
                <button
                  onClick={() =>
                    exportToCSV(
                      filteredCompletedAttendance,
                      `completed-attendance-${getTodayDate()}.csv`
                    )
                  }
                  className="px-4 py-2 bg-purple-600 text-white rounded-lg hover:bg-purple-700 transition-colors text-sm font-bold"
                >
                  📥 Export CSV
                </button>
              )}
            </div>

            {loading ? (
              <div className="p-8 text-center">
                <div className="w-8 h-8 border-4 border-blue-500 border-t-transparent rounded-full animate-spin mx-auto"></div>
                <p className="text-gray-600 mt-4">Loading completed attendance...</p>
              </div>
            ) : filteredCompletedAttendance.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead className="bg-gray-100 border-b border-gray-200">
                    <tr>
                      <th className="px-6 py-3 text-left text-sm font-bold text-gray-700">#</th>
                      <th className="px-6 py-3 text-left text-sm font-bold text-gray-700">Technician Name</th>
                      <th className="px-6 py-3 text-left text-sm font-bold text-gray-700">ID</th>
                      <th className="px-6 py-3 text-left text-sm font-bold text-gray-700">Branch</th>
                      <th className="px-6 py-3 text-left text-sm font-bold text-gray-700">Check-in Time</th>
                      <th className="px-6 py-3 text-left text-sm font-bold text-gray-700">Check-out Time</th>
                      <th className="px-6 py-3 text-left text-sm font-bold text-gray-700">Total Hours</th>
                      <th className="px-6 py-3 text-left text-sm font-bold text-gray-700">Duration</th>
                      <th className="px-6 py-3 text-left text-sm font-bold text-gray-700">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredCompletedAttendance.map((record, index) => (
                      <tr key={record.id} className="border-b border-gray-200 hover:bg-gray-50 transition-colors">
                        <td className="px-6 py-4 text-sm text-gray-700 font-bold">{index + 1}</td>
                        <td className="px-6 py-4 text-sm font-semibold text-gray-800">
                          {record.technician_name}
                        </td>
                        <td className="px-6 py-4 text-sm">
                          <span className="bg-blue-100 text-blue-700 px-3 py-1 rounded-full text-xs font-bold">
                            {record.technician_id.substring(0, 8)}...
                          </span>
                        </td>
                        <td className="px-6 py-4 text-sm text-gray-700">{record.branch}</td>
                        <td className="px-6 py-4 text-sm font-mono text-gray-800">
                          {formatTime(record.start_time)}
                        </td>
                        <td className="px-6 py-4 text-sm font-mono text-gray-800">
                          {formatTime(record.end_time)}
                        </td>
                        <td className="px-6 py-4 text-sm font-bold text-blue-600 bg-blue-50 rounded">
                          {formatTotalHours(record.total_minutes)}
                        </td>
                        <td className="px-6 py-4 text-sm font-bold text-green-600">
                          {formatDuration(record.total_minutes)}
                        </td>
                        <td className="px-6 py-4 text-sm">
                          <div className="flex items-center gap-2">
                            <span className="w-3 h-3 bg-green-500 rounded-full"></span>
                            <span className="bg-green-100 text-green-800 px-3 py-1 rounded-full font-semibold text-xs">
                              Completed
                            </span>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="p-12 text-center">
                <p className="text-gray-500 text-lg">📭 No completed attendance</p>
              </div>
            )}
          </div>
        )}

        {/* Daily Report View */}
        {view === 'daily' && (
          <div className="bg-white rounded-xl shadow-lg overflow-hidden">
            <div className="p-6 border-b border-gray-200 flex justify-between items-center">
              <h3 className="text-xl font-bold text-gray-800">
                📅 Daily Attendance Report - {formatDate(selectedDate)} ({filteredDailyAttendance.length})
              </h3>
              {filteredDailyAttendance.length > 0 && (
                <button
                  onClick={() =>
                    exportToCSV(
                      filteredDailyAttendance,
                      `daily-report-${selectedDate}.csv`
                    )
                  }
                  className="px-4 py-2 bg-orange-600 text-white rounded-lg hover:bg-orange-700 transition-colors text-sm font-bold"
                >
                  📥 Export CSV
                </button>
              )}
            </div>

            {loading ? (
              <div className="p-8 text-center">
                <div className="w-8 h-8 border-4 border-blue-500 border-t-transparent rounded-full animate-spin mx-auto"></div>
                <p className="text-gray-600 mt-4">Loading daily report...</p>
              </div>
            ) : filteredDailyAttendance.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead className="bg-gray-100 border-b border-gray-200">
                    <tr>
                      <th className="px-6 py-3 text-left text-sm font-bold text-gray-700">#</th>
                      <th className="px-6 py-3 text-left text-sm font-bold text-gray-700">Technician Name</th>
                      <th className="px-6 py-3 text-left text-sm font-bold text-gray-700">ID</th>
                      <th className="px-6 py-3 text-left text-sm font-bold text-gray-700">Branch</th>
                      <th className="px-6 py-3 text-left text-sm font-bold text-gray-700">Start Time</th>
                      <th className="px-6 py-3 text-left text-sm font-bold text-gray-700">End Time</th>
                      <th className="px-6 py-3 text-left text-sm font-bold text-gray-700">Live Timer / Duration</th>
                      <th className="px-6 py-3 text-left text-sm font-bold text-gray-700">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredDailyAttendance.map((record, index) => (
                      <tr key={record.id} className="border-b border-gray-200 hover:bg-gray-50 transition-colors">
                        <td className="px-6 py-4 text-sm text-gray-700 font-bold">{index + 1}</td>
                        <td className="px-6 py-4 text-sm font-semibold text-gray-800">{record.technician_name}</td>
                        <td className="px-6 py-4 text-sm">
                          <span className="bg-blue-100 text-blue-700 px-3 py-1 rounded-full text-xs font-bold">
                            {record.technician_id.substring(0, 8)}...
                          </span>
                        </td>
                        <td className="px-6 py-4 text-sm text-gray-700">{record.branch}</td>
                        <td className="px-6 py-4 text-sm font-mono text-gray-800">{formatTime(record.start_time)}</td>
                        <td className="px-6 py-4 text-sm font-mono text-gray-800">
                          {record.end_time ? formatTime(record.end_time) : '—'}
                        </td>
                        <td className="px-6 py-4 text-sm">
                          {record.status === 'Working' ? (
                            <span className="bg-yellow-100 text-yellow-700 px-3 py-1 rounded font-mono font-bold text-sm">
                              {elapsedTimes[record.id] || '00:00:00'}
                            </span>
                          ) : (
                            <span className="bg-green-100 text-green-700 px-3 py-1 rounded font-bold text-sm">
                              {record.total_minutes ? formatDuration(record.total_minutes) : '—'}
                            </span>
                          )}
                        </td>
                        <td className="px-6 py-4 text-sm">
                          {record.status === 'Working' ? (
                            <div className="flex items-center gap-2">
                              <span className="w-3 h-3 bg-yellow-500 rounded-full animate-pulse"></span>
                              <span className="bg-yellow-100 text-yellow-800 px-3 py-1 rounded-full font-semibold text-xs">
                                Working
                              </span>
                            </div>
                          ) : (
                            <div className="flex items-center gap-2">
                              <span className="w-3 h-3 bg-green-500 rounded-full"></span>
                              <span className="bg-green-100 text-green-800 px-3 py-1 rounded-full font-semibold text-xs">
                                Completed
                              </span>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="p-12 text-center">
                <p className="text-gray-500 text-lg">📭 No attendance records for this date</p>
              </div>
            )}
          </div>
        )}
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

export default AttendanceDashboard;
