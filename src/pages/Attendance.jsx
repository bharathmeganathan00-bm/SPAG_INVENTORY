// Attendance marking page - For QR-based check-in (Role-Based with Scanner)
import React, { useState, useEffect, useRef } from 'react';
import { useAuth } from '../context/AuthContext.jsx';
import { supabase } from '../lib/supabase'
import Toast from '../components/Toast.jsx';
import jsQR from 'jsqr';
import {
  markAttendance,
  getTodayAttendance,
  checkAttendanceAlreadyMarked,
  formatTime,
  formatDate,
  getTodayDate,
} from '../lib/attendanceUtils.js';

const Attendance = () => {
  const { user } = useAuth(); // Get logged-in user
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  
  const [loading, setLoading] = useState(false);
  const [todayAttendance, setTodayAttendance] = useState([]);
  const [toast, setToast] = useState(null);
  const [successMessage, setSuccessMessage] = useState('');
  const [alreadyMarked, setAlreadyMarked] = useState(false);
  const [scanMode, setScanMode] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [checkInTime, setCheckInTime] = useState(null);
  const [canCheckOut, setCanCheckOut] = useState(false);
  const [checkOutMode, setCheckOutMode] = useState(null); // 'normal', 'permission', 'leave'

  // Fetch today's attendance and check if user already marked on component mount
  useEffect(() => {
    if (user) {
      checkUserAttendanceStatus();
      fetchTodayAttendance();
      checkCheckOutEligibility();
    }
  }, [user]);

  // Handle camera start/stop
  useEffect(() => {
    if (scanMode && !scanning) {
      startCamera();
    }
    return () => {
      if (scanning) stopCamera();
    };
  }, [scanMode]);

  // Scan QR code from video
  useEffect(() => {
    if (scanning && videoRef.current && canvasRef.current) {
      const canvas = canvasRef.current;
      const video = videoRef.current;
      const ctx = canvas.getContext('2d');
      
      const scanQRCode = () => {
        if (video.readyState === video.HAVE_ENOUGH_DATA) {
          canvas.width = video.videoWidth;
          canvas.height = video.videoHeight;
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          
          const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
          const code = jsQR(imageData.data, canvas.width, canvas.height);
          
          if (code) {
            // QR code detected
            handleQRCodeScanned(code.data);
            setScanning(false);
            setScanMode(false);
            stopCamera();
            return;
          }
        }
        requestAnimationFrame(scanQRCode);
      };
      
      scanQRCode();
    }
  }, [scanning, videoRef, canvasRef]);

  const checkUserAttendanceStatus = async () => {
    try {
      const isMarked = await checkAttendanceAlreadyMarked(user.id);
      setAlreadyMarked(isMarked);
    } catch (error) {
      console.error('Error checking attendance status:', error);
    }
  };

  const checkCheckOutEligibility = async () => {
    try {
      // Check if user has checked in today and 9+ hours have passed
      const today = getTodayDate();
      const { data } = await supabase
        .from('checkout_logs')
        .select('*')
        .eq('technician_id', user.id)
        .gte('check_in_time', today + 'T00:00:00')
        .lt('check_in_time', today + 'T23:59:59')
        .order('check_in_time', { ascending: false })
        .limit(1);
      
      if (data && data.length > 0 && !data[0].check_out_time) {
        setCheckInTime(new Date(data[0].check_in_time));
        
        // Calculate hours worked
        const hoursWorked = (new Date() - new Date(data[0].check_in_time)) / (1000 * 60 * 60);
        if (hoursWorked >= 9) {
          setCanCheckOut(true);
        }
      }
    } catch (error) {
      console.error('Error checking checkout eligibility:', error);
    }
  };

  const startCamera = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: 'environment',
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
      });
      
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        setScanning(true);
        setToast({
          message: '📸 Camera opened. Point at QR code...',
          type: 'info',
        });
      }
    } catch (error) {
      setToast({
        message: 'Camera access denied. Check permissions.',
        type: 'error',
      });
      setScanMode(false);
      console.error('Camera error:', error);
    }
  };

  const stopCamera = () => {
    const stream = videoRef.current?.srcObject;
    if (stream) {
      stream.getTracks().forEach((track) => track.stop());
      setScanning(false);
    }
  };

  const handleQRCodeScanned = async (qrData) => {
    try {
      // QR typically contains URL like: http://localhost:5173/attendance
      // We'll just mark attendance for the logged-in user
      console.log('QR Scanned:', qrData);
      
      setToast({
        message: '✅ QR detected! Marking attendance...',
        type: 'info',
      });
      
      // Automatically mark attendance for current user
      await handleMarkAttendance();
    } catch (error) {
      setToast({
        message: 'Error processing QR code',
        type: 'error',
      });
      console.error('QR processing error:', error);
    }
  };

  const fetchTodayAttendance = async () => {
    try {
      const data = await getTodayAttendance();
      setTodayAttendance(data);
    } catch (error) {
      console.error('Error fetching attendance:', error);
    }
  };

  const handleMarkAttendance = async () => {
    // Use logged-in user's details
    const employeeName = user.user_metadata?.full_name || user.email || 'Tech Person';
    const employeeId = user.id;

    setLoading(true);
    try {
      await markAttendance(employeeName, employeeId);
      
      // Also create checkout_logs entry for check_in_time
      const { error: checkoutError } = await supabase.from('checkout_logs').insert({
        technician_id: employeeId,
        technician_name: employeeName,
        check_in_time: new Date().toISOString(),
        checkout_type: 'normal'
      });

      if (checkoutError) console.error('Checkout log error:', checkoutError);
            // Log to update_log
      await supabase.from('update_log').insert({
        category: 'attendance',
        description: `${user.name || user.email} checked in (Mark Attendance)`,
        by_id: employeeId,
        by_name: user.name || user.email,
        by_role: user.role,
        logged_at: new Date().toISOString()
      })
            // Show success message
      setSuccessMessage(true);
      setAlreadyMarked(true);
      
      // Show success toast
      setToast({
        message: '✅ Check-in successful! Have a great day!',
        type: 'success',
      });

      // Refresh attendance list
      await fetchTodayAttendance();

      // Hide success message after 3 seconds
      setTimeout(() => setSuccessMessage(false), 3000);
    } catch (error) {
      if (error.message === 'Attendance already marked today') {
        setToast({
          message: 'Attendance already marked today',
          type: 'warning',
        });
        setAlreadyMarked(true);
      } else {
        setToast({
          message: error.message || 'Error marking attendance',
          type: 'error',
        });
      }
    } finally {
      setLoading(false);
    }
  };

  const handleCheckOut = async (type = 'normal') => {
    if (!checkInTime) {
      setToast({ message: 'No check-in found for today', type: 'error' });
      return;
    }

    setLoading(true);
    try {
      const employeeId = user.id;
      const checkOutTime = new Date();
      const totalHours = (checkOutTime - checkInTime) / (1000 * 60 * 60);

      const { error } = await supabase.from('checkout_logs').insert({
        technician_id: employeeId,
        technician_name: user.user_metadata?.full_name || user.email,
        check_in_time: checkInTime.toISOString(),
        check_out_time: checkOutTime.toISOString(),
        total_hours: parseFloat(totalHours.toFixed(2)),
        checkout_type: type
      });

      if (error) throw error;

      // Log to update_log
      const checkoutTypeLabel = type === 'normal' ? 'Normal Checkout' : type === 'permission' ? 'Permission Checkout' : 'Leave Checkout';
      await supabase.from('update_log').insert({
        category: 'attendance',
        description: `${user.name || user.email} checked out (${checkoutTypeLabel}) - ${totalHours.toFixed(2)} hours`,
        by_id: employeeId,
        by_name: user.name || user.email,
        by_role: user.role,
        logged_at: new Date().toISOString()
      })

      setToast({
        message: `✓ Check-out successful! Total hours: ${totalHours.toFixed(2)}`,
        type: 'success',
      });

      setCanCheckOut(false);
      setCheckOutMode(null);
      setCheckInTime(null);
      setAlreadyMarked(false);
      await checkCheckOutEligibility();
    } catch (error) {
      setToast({
        message: error.message || 'Error marking checkout',
        type: 'error',
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-blue-50 to-indigo-100 py-4 sm:py-8 px-3 sm:px-4">
      <div className="max-w-4xl mx-auto">
        {/* Header - Responsive */}
        <div className="text-center mb-6 sm:mb-8">
          <div className="flex justify-center mb-3 sm:mb-4">
            <div className="w-16 sm:w-20 h-16 sm:h-20 bg-white rounded-full shadow-lg flex items-center justify-center">
              <span className="text-2xl sm:text-4xl">🏢</span>
            </div>
          </div>
          <h1 className="text-2xl sm:text-4xl font-bold text-gray-800 mb-1 sm:mb-2">Smart Attendance</h1>
          <p className="text-gray-600 text-base sm:text-lg">Office Check-in System</p>
          <p className="text-gray-500 mt-2 text-xs sm:text-sm">
            📅 {formatDate(getTodayDate())}
          </p>
        </div>

        {/* Logged-in User Info - Responsive */}
        <div className="bg-white rounded-2xl shadow-lg p-4 sm:p-8 mb-6 sm:mb-8">
          <div className="text-center">
            <div className="w-12 sm:w-16 h-12 sm:h-16 bg-blue-500 text-white rounded-full flex items-center justify-center mx-auto mb-3 sm:mb-4 text-lg sm:text-2xl">
              👤
            </div>
            <h2 className="text-lg sm:text-2xl font-bold text-gray-800">
              {user?.user_metadata?.full_name || user?.email || 'Tech Person'}
            </h2>
            <p className="text-gray-600 mt-2 text-xs sm:text-sm">User ID: <span className="font-mono text-blue-600">{user?.id.substring(0, 8)}</span></p>
            <p className="text-gray-500 text-xs sm:text-sm mt-1">Logged in as: <strong>{user?.role || 'technician'}</strong></p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-8">
          {/* Quick Mark Attendance */}
          <div>
            <div className="bg-white rounded-2xl shadow-lg p-4 sm:p-8">
              <h2 className="text-2xl font-bold text-gray-800 mb-6">Mark Attendance</h2>
              
              {scanMode ? (
                // Scanner Mode
                <div>
                  <div className="relative bg-black rounded-lg overflow-hidden mb-4">
                    <video
                      ref={videoRef}
                      autoPlay
                      playsInline
                      className="w-full h-80 object-cover"
                    />
                    <canvas ref={canvasRef} className="hidden" />
                    
                    {/* Scanner Frame */}
                    <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                      <div className="relative w-64 h-64">
                        <div className="absolute top-0 left-0 w-12 h-12 border-l-4 border-t-4 border-green-400"></div>
                        <div className="absolute top-0 right-0 w-12 h-12 border-r-4 border-t-4 border-green-400"></div>
                        <div className="absolute bottom-0 left-0 w-12 h-12 border-l-4 border-b-4 border-green-400"></div>
                        <div className="absolute bottom-0 right-0 w-12 h-12 border-r-4 border-b-4 border-green-400"></div>
                        <div className="absolute inset-0 bg-gradient-to-b from-transparent via-green-400 to-transparent opacity-30 animate-pulse"></div>
                      </div>
                    </div>
                    
                    <div className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-black to-transparent p-4 text-center">
                      <p className="text-white text-sm">Point camera at QR code</p>
                    </div>
                  </div>
                  
                  <button
                    onClick={() => {
                      stopCamera();
                      setScanMode(false);
                    }}
                    className="w-full py-3 rounded-lg font-bold text-white bg-red-600 hover:bg-red-700 transition-all"
                  >
                    ✕ Close Scanner
                  </button>
                </div>
              ) : alreadyMarked ? (
                <div className="text-center py-8">
                  <div className="text-6xl mb-4">✓</div>
                  <p className="text-xl font-bold text-green-600 mb-2">Checked In Today</p>
                  <p className="text-gray-600">Your attendance has been recorded.</p>
                  {canCheckOut && (
                    <div className="mt-6 space-y-3">
                      <p className="text-amber-600 font-semibold">✓ You can now check out (9+ hours worked)</p>
                      <button
                        onClick={() => setCheckOutMode('normal')}
                        className="w-full py-3 rounded-lg font-bold text-white bg-emerald-600 hover:bg-emerald-700"
                      >
                        📤 Check Out (Normal)
                      </button>
                      <button
                        onClick={() => setCheckOutMode('permission')}
                        className="w-full py-3 rounded-lg font-bold text-white bg-orange-600 hover:bg-orange-700"
                      >
                        ⏱️ Check Out (Permission)
                      </button>
                      <button
                        onClick={() => setCheckOutMode('leave')}
                        className="w-full py-3 rounded-lg font-bold text-white bg-purple-600 hover:bg-purple-700"
                      >
                        📅 Check Out (Leave)
                      </button>
                    </div>
                  )}
                  {!canCheckOut && (
                    <p className="text-gray-500 text-sm mt-4">You'll be able to check out after 9 hours of work.</p>
                  )}
                </div>
              ) : (
                <div>
                  <p className="text-gray-600 mb-6 text-center text-sm">
                    Scan QR code to mark your attendance
                  </p>
                  
                  {/* Scanner Button Only */}
                  <button
                    onClick={() => setScanMode(true)}
                    disabled={loading}
                    className="w-full py-6 rounded-xl font-bold text-white bg-blue-600 hover:bg-blue-700 active:scale-95 transition-all flex items-center justify-center gap-3 text-lg shadow-lg"
                  >
                    <span className="text-2xl">📱</span>
                    Open Scanner & Scan QR
                  </button>
                </div>
              )}

              {/* Success Card */}
              {successMessage && (
                <div className="mt-6 bg-green-100 border-2 border-green-500 rounded-lg p-4 text-center animate-pulse">
                  <p className="text-green-700 font-bold text-lg">
                    ✓ Attendance Marked Successfully!
                  </p>
                  <p className="text-green-600 text-sm mt-1">
                    Your check-in has been recorded.
                  </p>
                </div>
              )}

              {/* QR Code Info */}
              <div className="mt-6 p-4 bg-blue-50 border-l-4 border-blue-500 rounded">
                <p className="text-blue-700 text-sm">
                  <strong>📸 How to Mark:</strong><br/>
                  1. Click "Open Scanner & Scan QR"<br/>
                  2. Point camera at QR code<br/>
                  3. Wait for detection ✓<br/>
                  4. Attendance marked!
                </p>
              </div>
            </div>
          </div>

          {/* Today's Attendance History */}
          <div>
            <div className="bg-white rounded-2xl shadow-lg p-8">
              <h2 className="text-2xl font-bold text-gray-800 mb-6">
                Today's Attendance
              </h2>

              {todayAttendance.length > 0 ? (
                <div className="space-y-3 max-h-96 overflow-y-auto">
                  {todayAttendance.map((record, index) => (
                    <div
                      key={record.id}
                      className="flex items-center justify-between p-4 bg-gradient-to-r from-blue-50 to-indigo-50 rounded-lg border border-gray-200 hover:border-blue-300 transition-colors"
                    >
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 bg-blue-500 text-white rounded-full flex items-center justify-center font-bold">
                          {index + 1}
                        </div>
                        <div>
                          <p className="font-semibold text-gray-800">
                            {record.employee_name}
                          </p>
                          <p className="text-sm text-gray-600">
                            {record.employee_id.substring(0, 8)}...
                          </p>
                        </div>
                      </div>
                      <div className="text-right">
                        <p className="font-mono text-lg font-bold text-green-600">
                          {formatTime(record.check_in_time)}
                        </p>
                        <p className="text-xs text-gray-500">Check-in time</p>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="text-center py-12">
                  <p className="text-gray-500 text-lg">📭 No attendance records yet</p>
                  <p className="text-gray-400 text-sm mt-2">
                    Tech persons will appear here as they check in.
                  </p>
                </div>
              )}

              {/* Stats */}
              <div className="mt-6 p-4 bg-green-50 rounded-lg border border-green-200">
                <p className="text-gray-700">
                  <strong className="text-green-600">
                    {todayAttendance.length}
                  </strong>{' '}
                  {todayAttendance.length === 1 ? 'person' : 'people'} checked in today
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Checkout Modal */}
      {checkOutMode && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
          <div className="bg-white rounded-2xl shadow-lg p-8 max-w-md w-full mx-4">
            <h2 className="text-2xl font-bold text-gray-800 mb-6">Confirm Check Out</h2>
            
            <div className="space-y-4">
              {checkOutMode === 'permission' && (
                <div className="bg-orange-50 border border-orange-200 rounded-lg p-3">
                  <p className="text-sm text-orange-700">
                    <strong>Note:</strong> Selecting "Permission" will require manager approval for the time taken off.
                  </p>
                </div>
              )}
              {checkOutMode === 'leave' && (
                <div className="bg-purple-50 border border-purple-200 rounded-lg p-3">
                  <p className="text-sm text-purple-700">
                    <strong>Note:</strong> Selecting "Leave" means you're taking the day off. This requires approval.
                  </p>
                </div>
              )}
              
              <p className="text-gray-600 text-center">
                Proceed with <strong>{checkOutMode}</strong> checkout?
              </p>
            </div>

            <div className="flex gap-3 mt-6">
              <button
                onClick={() => setCheckOutMode(null)}
                className="flex-1 py-2 rounded-lg border border-gray-300 font-bold text-gray-700 hover:bg-gray-50"
              >
                Cancel
              </button>
              <button
                onClick={() => handleCheckOut(checkOutMode)}
                disabled={loading}
                className="flex-1 py-2 rounded-lg font-bold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50"
              >
                {loading ? 'Processing...' : 'Confirm'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Toast Notification */}
      {toast && (
        <Toast
          message={toast.message}
          type={toast.type}
          onClose={() => setToast(null)}
        />
      )}

      {/* Custom animations */}
      <style>{`
        @keyframes slide-in {
          from {
            transform: translateX(400px);
            opacity: 0;
          }
          to {
            transform: translateX(0);
            opacity: 1;
          }
        }
        .animate-slide-in {
          animation: slide-in 0.3s ease-out;
        }
      `}</style>
    </div>
  );
};

export default Attendance;
