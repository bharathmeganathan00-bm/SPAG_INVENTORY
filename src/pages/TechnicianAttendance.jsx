// Technician Attendance Tracking - Enhanced QR Scanner + Live Timer + History
import React, { useState, useEffect, useRef } from 'react';
import Toast from '../components/Toast.jsx';
import QRCodeScanner from '../components/QRCodeScanner.jsx';
import {
  getTodayTechnicianAttendance,
  getTechnicianAttendanceByDateRange,
  getTechnicianStats,
  startAttendanceQR,
  endAttendanceQR,
  getActiveTechnicianSession,
  calculateTotalMinutes,
  formatTime,
  formatDate,
  formatDuration,
  formatTotalHours,
  getTodayDate,
} from '../lib/attendanceUtils.js';

const TechnicianAttendance = ({ technicianId, technicianName, branch = 'HEAD_OFFICE' }) => {
  const [view, setView] = useState('scanner'); // 'scanner' or 'history'
  const [todayAttendance, setTodayAttendance] = useState([]);
  const [historyAttendance, setHistoryAttendance] = useState([]);
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(false);
  const [toast, setToast] = useState(null);
  const [activeSession, setActiveSession] = useState(null);
  const [elapsedTime, setElapsedTime] = useState('00:00:00');
  const [showStartScanner, setShowStartScanner] = useState(false);
  const [showEndScanner, setShowEndScanner] = useState(false);
  const [scannerLoading, setScannerLoading] = useState(false);
  const [startDate, setStartDate] = useState(
    new Date(Date.now() - 6 * 24 * 60 * 60 * 1000).toISOString().split('T')[0]
  );
  const [endDate, setEndDate] = useState(getTodayDate());
  const timerIntervalRef = useRef(null);
  const [validationError, setValidationError] = useState('');

  // Load today's attendance on mount
  useEffect(() => {
    if (technicianId) {
      loadTodayAttendance();
      checkActiveSession();
    }
  }, [technicianId]);

  // Timer effect
  useEffect(() => {
    if (activeSession?.start_time && !activeSession?.end_time) {
      timerIntervalRef.current = setInterval(() => {
        const now = new Date();
        const start = new Date(activeSession.start_time);
        const diff = now - start;

        const hours = Math.floor(diff / (1000 * 60 * 60));
        const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
        const seconds = Math.floor((diff % (1000 * 60)) / 1000);

        const timeString = `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
        setElapsedTime(timeString);
      }, 1000);
    }

    return () => {
      if (timerIntervalRef.current) clearInterval(timerIntervalRef.current);
    };
  }, [activeSession]);

  const checkActiveSession = async () => {
    try {
      const data = await getTodayTechnicianAttendance(technicianId);
      setTodayAttendance(data);

      const active = data.find(a => a.status === 'Working');
      if (active) {
        setActiveSession(active);
      }
    } catch (error) {
      console.error('Error checking active session:', error);
    }
  };

  const loadTodayAttendance = async () => {
    setLoading(true);
    try {
      const data = await getTodayTechnicianAttendance(technicianId);
      setTodayAttendance(data);
      
      const active = data.find(a => a.status === 'Working');
      if (active) {
        setActiveSession(active);
      }
    } catch (error) {
      setToast({
        message: 'Error loading today attendance',
        type: 'error',
      });
    } finally {
      setLoading(false);
    }
  };

  const loadHistory = async () => {
    setLoading(true);
    try {
      const data = await getTechnicianAttendanceByDateRange(technicianId, startDate, endDate);
      setHistoryAttendance(data);

      // Load stats
      const statsData = await getTechnicianStats(technicianId, startDate, endDate);
      setStats(statsData);
    } catch (error) {
      setToast({
        message: 'Error loading attendance history',
        type: 'error',
      });
    } finally {
      setLoading(false);
    }
  };

  const handleStartQRScanned = async (qrData) => {
    setScannerLoading(true);
    setValidationError('');
    
    try {
      // Validation: Check if already have active session
      if (activeSession && !activeSession.end_time) {
        throw new Error('⚠️ You already have an active session. End it before starting a new one.');
      }

      // Validation: Check for duplicate START same day
      const todaySession = todayAttendance.find(
        a => a.status === 'Working' || (
          new Date(a.attendance_date).toDateString() === new Date().toDateString() &&
          a.status === 'Completed'
        )
      );
      
      if (todaySession && todaySession.status === 'Working') {
        throw new Error('⚠️ You already have an active session today.');
      }

      const result = await startAttendanceQR(technicianId, technicianName, branch);
      setActiveSession(result);
      setShowStartScanner(false);
      setElapsedTime('00:00:00');
      
      setToast({
        message: `✅ Attendance started at ${formatTime(result.start_time)} - ⏱️ Timing Started!`,
        type: 'success',
      });

      await loadTodayAttendance();
    } catch (error) {
      const errorMsg = error.message || 'Error starting attendance';
      setValidationError(errorMsg);
      setToast({
        message: errorMsg,
        type: 'error',
      });
    } finally {
      setScannerLoading(false);
    }
  };

  const handleEndQRScanned = async (qrData) => {
    setScannerLoading(true);
    setValidationError('');
    
    try {
      // Validation: Prevent END scan before START scan
      if (!activeSession || activeSession.end_time) {
        throw new Error('⚠️ No active session to end. Start attendance first.');
      }

      const result = await endAttendanceQR(technicianId);
      
      // Ensure total_minutes is available (fallback calculation if database trigger didn't calculate it)
      let totalMinutes = result.total_minutes;
      if (!totalMinutes && result.start_time && result.end_time) {
        totalMinutes = calculateTotalMinutes(result.start_time, result.end_time);
      }

      setActiveSession(null);
      setElapsedTime('00:00:00');
      setShowEndScanner(false);

      const duration = formatDuration(totalMinutes);
      setToast({
        message: `✅ Attendance completed! Total work time: ${duration}`,
        type: 'success',
      });

      await loadTodayAttendance();
    } catch (error) {
      const errorMsg = error.message || 'Error ending attendance';
      setValidationError(errorMsg);
      setToast({
        message: errorMsg,
        type: 'error',
      });
    } finally {
      setScannerLoading(false);
    }
  };

  const handleAttendanceUpdate = (record, action) => {
    // Reload today's attendance after QR scan
    loadTodayAttendance();

    if (action === 'START') {
      setToast({
        message: `✅ Attendance started at ${new Date().toLocaleTimeString()}`,
        type: 'success',
      });
    } else if (action === 'END') {
      const minutes = record.total_minutes || 0;
      setToast({
        message: `✅ Attendance completed. Total: ${formatDuration(minutes)}`,
        type: 'success',
      });
    }
  };

  const handleInstantCheckOut = async () => {
    setScannerLoading(true);
    setValidationError('');
    
    try {
      // Validation: Prevent END before START
      if (!activeSession || activeSession.end_time) {
        throw new Error('⚠️ No active session to end. Start attendance first.');
      }

      const result = await endAttendanceQR(technicianId);
      
      // Ensure total_minutes is available (fallback calculation if database trigger didn't calculate it)
      let totalMinutes = result.total_minutes;
      if (!totalMinutes && result.start_time && result.end_time) {
        totalMinutes = calculateTotalMinutes(result.start_time, result.end_time);
      }

      setActiveSession(null);
      setElapsedTime('00:00:00');
      setShowEndScanner(false);

      const duration = formatDuration(totalMinutes);
      setToast({
        message: `✅ Attendance completed! Total work time: ${duration}`,
        type: 'success',
      });

      await loadTodayAttendance();
    } catch (error) {
      const errorMsg = error.message || 'Error ending attendance';
      setValidationError(errorMsg);
      setToast({
        message: errorMsg,
        type: 'error',
      });
    } finally {
      setScannerLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-blue-50 to-indigo-100 py-8 px-4">
      <div className="max-w-6xl mx-auto">
        {/* Header */}
        <div className="text-center mb-8">
          <h1 className="text-4xl font-bold text-gray-800 mb-2">
            ⏱️ Technician Attendance Tracker
          </h1>
          <p className="text-gray-600">
            {technicianName} • {branch}
          </p>
        </div>

        {/* View Selector */}
        <div className="bg-white rounded-xl shadow-lg p-4 mb-8">
          <div className="grid md:grid-cols-2 gap-4">
            <button
              onClick={() => {
                setView('scanner');
                loadTodayAttendance();
              }}
              className={`p-4 rounded-lg font-bold transition-all ${
                view === 'scanner'
                  ? 'bg-blue-600 text-white shadow-lg'
                  : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
              }`}
            >
              📱 QR Scanner
            </button>
            <button
              onClick={() => {
                setView('history');
                loadHistory();
              }}
              className={`p-4 rounded-lg font-bold transition-all ${
                view === 'history'
                  ? 'bg-blue-600 text-white shadow-lg'
                  : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
              }`}
            >
              📊 History & Stats
            </button>
          </div>
        </div>

        {/* QR Scanner View */}
        {view === 'scanner' && (
          <div className="space-y-8">
            {/* Live Status Card - Shows when active session */}
            {activeSession && !activeSession.end_time && (
              <div className="bg-gradient-to-r from-green-50 to-blue-50 border-4 border-green-500 rounded-xl shadow-2xl p-8">
                <div className="text-center">
                  {/* Status Badge with Pulse Animation */}
                  <div className="inline-flex items-center gap-2 mb-6 px-4 py-2 bg-green-100 rounded-full">
                    <span className="w-4 h-4 bg-green-500 rounded-full animate-pulse"></span>
                    <span className="text-lg font-bold text-green-700">Currently Working</span>
                  </div>

                  {/* Live Timer - Large Display */}
                  <div className="my-8">
                    <div className="text-8xl font-mono font-bold text-green-600 tracking-widest mb-4 animate-pulse">
                      {elapsedTime}
                    </div>
                    <p className="text-gray-600 text-lg">Elapsed Time (Live)</p>
                  </div>

                  {/* Session Information Grid */}
                  <div className="grid md:grid-cols-4 gap-4 my-8 bg-white rounded-lg p-6 shadow-md">
                    <div className="border-r border-gray-200 pr-4">
                      <p className="text-gray-600 text-sm font-semibold">📅 Date</p>
                      <p className="font-bold text-gray-800 text-lg mt-1">{formatDate(activeSession.attendance_date)}</p>
                    </div>
                    <div className="border-r border-gray-200 px-4">
                      <p className="text-gray-600 text-sm font-semibold">🕐 Start Time</p>
                      <p className="font-mono font-bold text-gray-800 text-lg mt-1">{formatTime(activeSession.start_time)}</p>
                    </div>
                    <div className="border-r border-gray-200 px-4">
                      <p className="text-gray-600 text-sm font-semibold">📍 Branch</p>
                      <p className="font-bold text-gray-800 text-lg mt-1">{activeSession.branch}</p>
                    </div>
                    <div className="px-4">
                      <p className="text-gray-600 text-sm font-semibold">🔄 Status</p>
                      <p className="font-bold text-green-700 text-lg mt-1">Active</p>
                    </div>
                  </div>

                  {/* Action Message */}
                  <div className="bg-green-100 border-2 border-green-500 rounded-lg p-4 mt-6">
                    <p className="text-green-800 font-semibold text-lg">
                      📍 Scan QR code in the END SCANNER section below when done
                    </p>
                  </div>

                  {/* Instant Checkout Button */}
                  <button
                    onClick={handleInstantCheckOut}
                    disabled={scannerLoading}
                    className="w-full mt-6 px-8 py-4 bg-red-600 text-white font-bold rounded-lg hover:bg-red-700 active:scale-95 transition-all text-lg shadow-lg disabled:bg-gray-400 disabled:cursor-not-allowed"
                  >
                    {scannerLoading ? '⏳ Processing...' : '🔴 Instant Checkout'}
                  </button>
                </div>
              </div>
            )}

            {/* START and END Scanner Sections - Side by Side */}
            <div className="grid md:grid-cols-2 gap-6">
              {/* START QR SCANNER - Green Card */}
              <div className="bg-white rounded-xl shadow-lg p-8 border-4 border-green-200">
                <div className="text-center">
                  <div className="text-5xl mb-4">🟢</div>
                  <h3 className="text-2xl font-bold text-green-700 mb-2">START Attendance</h3>
                  <p className="text-gray-600 mb-8 text-sm">Scan QR to begin your shift</p>

                  {validationError && (
                    <div className="mb-6 bg-red-100 border-2 border-red-500 rounded-lg p-3">
                      <p className="text-red-800 font-semibold text-sm">{validationError}</p>
                    </div>
                  )}

                  {!showStartScanner ? (
                    <button
                      onClick={() => {
                        setShowStartScanner(true);
                        setValidationError('');
                      }}
                      disabled={activeSession && !activeSession.end_time}
                      className="w-full px-8 py-4 bg-green-600 text-white font-bold rounded-lg hover:bg-green-700 active:scale-95 transition-all text-lg shadow-lg disabled:bg-gray-400 disabled:cursor-not-allowed"
                    >
                      {activeSession && !activeSession.end_time ? '✓ Already Checked In' : '📱 Open Scanner'}
                    </button>
                  ) : (
                    <>
                      <div className="mb-6 bg-black rounded-lg overflow-hidden">
                        {scannerLoading ? (
                          <div className="p-12 text-center">
                            <div className="w-8 h-8 border-4 border-green-500 border-t-transparent rounded-full animate-spin mx-auto"></div>
                            <p className="text-white mt-4">Processing...</p>
                          </div>
                        ) : (
                          <QRCodeScanner
                            technicianId={technicianId}
                            technicianName={technicianName}
                            branch={branch}
                            onQRScanned={handleStartQRScanned}
                          />
                        )}
                      </div>
                      <button
                        onClick={() => setShowStartScanner(false)}
                        className="w-full px-6 py-3 bg-gray-300 text-gray-700 font-bold rounded-lg hover:bg-gray-400 transition-colors"
                      >
                        ✕ Close
                      </button>
                    </>
                  )}
                </div>
              </div>

              {/* END QR SCANNER - Red Card */}
              <div className="bg-white rounded-xl shadow-lg p-8 border-4 border-red-200">
                <div className="text-center">
                  <div className="text-5xl mb-4">🔴</div>
                  <h3 className="text-2xl font-bold text-red-700 mb-2">END Attendance</h3>
                  <p className="text-gray-600 mb-8 text-sm">Scan QR to finish your shift</p>

                  {!showEndScanner ? (
                    <button
                      onClick={() => {
                        setShowEndScanner(true);
                        setValidationError('');
                      }}
                      disabled={!activeSession || activeSession.end_time}
                      className="w-full px-8 py-4 bg-red-600 text-white font-bold rounded-lg hover:bg-red-700 active:scale-95 transition-all text-lg shadow-lg disabled:bg-gray-400 disabled:cursor-not-allowed"
                    >
                      {!activeSession || activeSession.end_time ? '⚠️ No Active Session' : '📱 Open Scanner'}
                    </button>
                  ) : (
                    <>
                      <div className="mb-6 bg-black rounded-lg overflow-hidden">
                        {scannerLoading ? (
                          <div className="p-12 text-center">
                            <div className="w-8 h-8 border-4 border-red-500 border-t-transparent rounded-full animate-spin mx-auto"></div>
                            <p className="text-white mt-4">Processing...</p>
                          </div>
                        ) : (
                          <QRCodeScanner
                            technicianId={technicianId}
                            technicianName={technicianName}
                            branch={branch}
                            onQRScanned={handleEndQRScanned}
                          />
                        )}
                      </div>
                      <button
                        onClick={() => setShowEndScanner(false)}
                        className="w-full px-6 py-3 bg-gray-300 text-gray-700 font-bold rounded-lg hover:bg-gray-400 transition-colors"
                      >
                        ✕ Close
                      </button>
                    </>
                  )}
                </div>
              </div>
            </div>

            {/* Instructions Card */}
            <div className="bg-blue-50 border-l-4 border-blue-500 rounded-lg p-6">
              <h4 className="font-bold text-blue-900 mb-4 text-lg">📋 How to Mark Attendance:</h4>
              <div className="grid md:grid-cols-2 gap-6">
                <div>
                  <h5 className="font-semibold text-green-700 mb-2">🟢 START Shift:</h5>
                  <ol className="text-blue-800 text-sm space-y-1 list-decimal list-inside">
                    <li>Click "Open Scanner" in START card</li>
                    <li>Point camera at QR code</li>
                    <li>Wait for detection ✓</li>
                    <li>Live timer starts automatically</li>
                  </ol>
                </div>
                <div>
                  <h5 className="font-semibold text-red-700 mb-2">🔴 END Shift:</h5>
                  <ol className="text-blue-800 text-sm space-y-1 list-decimal list-inside">
                    <li>Click "Open Scanner" in END card</li>
                    <li>Point camera at QR code</li>
                    <li>Wait for detection ✓</li>
                    <li>Timer stops, total recorded</li>
                  </ol>
                </div>
              </div>
            </div>

            {/* Completed Sessions Display */}
            {todayAttendance.length > 0 && (
              <div className="bg-white rounded-xl shadow-lg p-6">
                <h3 className="text-xl font-bold text-gray-800 mb-6">✅ Today's Completed Sessions</h3>
                <div className="space-y-3">
                  {todayAttendance.map((session, index) => (
                    session.status === 'Completed' && (
                      <div
                        key={session.id}
                        className="p-4 rounded-lg border-l-4 bg-green-50 border-green-500 hover:shadow-md transition-shadow"
                      >
                        <div className="flex justify-between items-start">
                          <div>
                            <p className="font-bold text-gray-800 mb-3">✅ Session {index + 1}</p>
                            <div className="text-sm space-y-2 grid md:grid-cols-2 gap-4">
                              <div>
                                <p className="text-gray-600 font-semibold">Check-in Time</p>
                                <p className="text-gray-800 font-mono text-lg">{formatTime(session.start_time)}</p>
                              </div>
                              <div>
                                <p className="text-gray-600 font-semibold">Check-out Time</p>
                                <p className="text-gray-800 font-mono text-lg">{formatTime(session.end_time)}</p>
                              </div>
                              <div className="col-span-2">
                                <p className="text-gray-600 font-semibold">📅 Date</p>
                                <p className="text-gray-800">{formatDate(session.attendance_date)}</p>
                              </div>
                            </div>
                          </div>
                          <div className="text-right bg-green-100 px-4 py-3 rounded-lg border-2 border-green-400">
                            <p className="text-2xl font-bold text-green-700">{formatTotalHours(session.total_minutes)}</p>
                            <p className="text-xs text-green-600 font-semibold mt-1">Total Hours</p>
                            <p className="text-xs text-gray-600 mt-2">{formatDuration(session.total_minutes)}</p>
                          </div>
                        </div>
                      </div>
                    )
                  ))}
                </div>
              </div>
            )}

            {/* No Sessions Info */}
            {todayAttendance.length === 0 && !activeSession && (
              <div className="bg-white rounded-xl shadow-lg p-12 text-center">
                <p className="text-gray-500 text-lg">📭 No attendance records yet</p>
                <p className="text-gray-400 text-sm mt-2">
                  Use the START scanner above to mark your attendance
                </p>
              </div>
            )}
          </div>
        )}

        {/* History & Stats View */}
        {view === 'history' && (
          <div className="space-y-8">
            {/* Date Range Filter */}
            <div className="bg-white rounded-xl shadow-lg p-6">
              <h3 className="text-xl font-bold text-gray-800 mb-4">
                📅 Select Date Range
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
                    onClick={loadHistory}
                    disabled={loading}
                    className="w-full px-4 py-2 bg-blue-600 text-white rounded-lg font-bold hover:bg-blue-700 transition-colors disabled:bg-gray-400"
                  >
                    {loading ? 'Loading...' : 'Search'}
                  </button>
                </div>
              </div>
            </div>

            {/* Statistics Cards */}
            {stats && (
              <div className="grid md:grid-cols-4 gap-4">
                <div className="bg-white rounded-lg shadow-lg p-6 text-center">
                  <div className="text-3xl font-bold text-blue-600">
                    {stats.totalDays}
                  </div>
                  <p className="text-gray-600 mt-2">Days Worked</p>
                </div>
                <div className="bg-white rounded-lg shadow-lg p-6 text-center">
                  <div className="text-3xl font-bold text-green-600">
                    {stats.totalHours}
                  </div>
                  <p className="text-gray-600 mt-2">Total Hours</p>
                </div>
                <div className="bg-white rounded-lg shadow-lg p-6 text-center">
                  <div className="text-3xl font-bold text-purple-600">
                    {stats.avgHours}
                  </div>
                  <p className="text-gray-600 mt-2">Avg Hours/Day</p>
                </div>
                <div className="bg-white rounded-lg shadow-lg p-6 text-center">
                  <div className="text-3xl font-bold text-orange-600">
                    {historyAttendance.length}
                  </div>
                  <p className="text-gray-600 mt-2">Sessions</p>
                </div>
              </div>
            )}

            {/* History Table */}
            <div className="bg-white rounded-xl shadow-lg overflow-hidden">
              <div className="p-6 border-b border-gray-200">
                <h3 className="text-xl font-bold text-gray-800">
                  📋 Attendance Records
                </h3>
              </div>

              {loading ? (
                <div className="p-8 text-center">
                  <div className="w-8 h-8 border-4 border-blue-500 border-t-transparent rounded-full animate-spin mx-auto"></div>
                  <p className="text-gray-600 mt-4">Loading records...</p>
                </div>
              ) : historyAttendance.length > 0 ? (
                <div className="overflow-x-auto">
                  <table className="w-full">
                    <thead className="bg-gray-100 border-b border-gray-200">
                      <tr>
                        <th className="px-6 py-3 text-left text-sm font-bold text-gray-700">
                          Date
                        </th>
                        <th className="px-6 py-3 text-left text-sm font-bold text-gray-700">
                          Start Time
                        </th>
                        <th className="px-6 py-3 text-left text-sm font-bold text-gray-700">
                          End Time
                        </th>
                        <th className="px-6 py-3 text-left text-sm font-bold text-gray-700">
                          Duration
                        </th>
                        <th className="px-6 py-3 text-left text-sm font-bold text-gray-700">
                          Status
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {historyAttendance.map((record) => (
                        <tr
                          key={record.id}
                          className="border-b border-gray-200 hover:bg-gray-50 transition-colors"
                        >
                          <td className="px-6 py-4 text-sm text-gray-700">
                            {formatDate(record.attendance_date)}
                          </td>
                          <td className="px-6 py-4 text-sm font-mono text-gray-800">
                            {formatTime(record.start_time)}
                          </td>
                          <td className="px-6 py-4 text-sm font-mono text-gray-800">
                            {record.end_time ? formatTime(record.end_time) : '—'}
                          </td>
                          <td className="px-6 py-4 text-sm font-bold text-green-600">
                            {record.total_minutes
                              ? formatDuration(record.total_minutes)
                              : '—'}
                          </td>
                          <td className="px-6 py-4 text-sm">
                            <span
                              className={`px-3 py-1 rounded-full font-semibold ${
                                record.status === 'Completed'
                                  ? 'bg-green-100 text-green-800'
                                  : record.status === 'Working'
                                    ? 'bg-yellow-100 text-yellow-800'
                                    : 'bg-gray-100 text-gray-800'
                              }`}
                            >
                              {record.status}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="p-12 text-center">
                  <p className="text-gray-500 text-lg">📭 No records found</p>
                  <p className="text-gray-400 text-sm mt-2">
                    Try adjusting your date range.
                  </p>
                </div>
              )}
            </div>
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

export default TechnicianAttendance;
