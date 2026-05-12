// QR Code Scanner Component for Technician Attendance
import React, { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import Toast from './Toast.jsx';
import {
  startAttendanceQR,
  endAttendanceQR,
  checkQRSecurityRules,
  calculateElapsedTime,
  formatDuration,
} from '../lib/attendanceUtils.js';

const QRCodeScanner = ({ technicianId, technicianName, onAttendanceUpdate, onQRScanned, branch = 'HEAD_OFFICE' }) => {
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const [scanning, setScanning] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [activeSession, setActiveSession] = useState(null);
  const [lastScannedQR, setLastScannedQR] = useState(null);
  const [elapsedTime, setElapsedTime] = useState(null);
  const [toast, setToast] = useState(null);
  const [cameraPermission, setCameraPermission] = useState('prompt');
  const scanIntervalRef = useRef(null);
  const timerIntervalRef = useRef(null);

  // Start camera
  useEffect(() => {
    const startCamera = async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment' },
          audio: false,
        });

        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          setCameraPermission('granted');
          setScanning(true);
        }
      } catch (error) {
        console.error('Camera access denied or unavailable:', error);
        setCameraPermission('denied');
        setToast({
          message: 'Camera access denied. Please enable camera permissions.',
          type: 'error',
        });
      }
    };

    if (scanning) {
      startCamera();
    }

    return () => {
      if (videoRef.current?.srcObject) {
        videoRef.current.srcObject.getTracks().forEach((track) => track.stop());
      }
    };
  }, [scanning]);

  // QR Scanner loop
  useEffect(() => {
    if (!scanning || !videoRef.current || !canvasRef.current) return;

    scanIntervalRef.current = setInterval(() => {
      const video = videoRef.current;
      const canvas = canvasRef.current;
      const ctx = canvas.getContext('2d');

      if (video.readyState === video.HAVE_ENOUGH_DATA) {
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const code = jsQR(imageData.data, imageData.width, imageData.height);

        if (code && code.data && !processing) {
          handleQRScanned(code.data);
        }
      }
    }, 500);

    return () => {
      if (scanIntervalRef.current) clearInterval(scanIntervalRef.current);
    };
  }, [scanning, processing]);

  // Timer for elapsed time
  useEffect(() => {
    if (activeSession?.start_time) {
      timerIntervalRef.current = setInterval(() => {
        const elapsed = calculateElapsedTime(activeSession.start_time);
        setElapsedTime(elapsed);
      }, 1000);
    }

    return () => {
      if (timerIntervalRef.current) clearInterval(timerIntervalRef.current);
    };
  }, [activeSession]);

  const handleQRScanned = async (qrData) => {
    setProcessing(true);

    try {
      // Parse QR data
      let qrInfo;
      try {
        qrInfo = JSON.parse(qrData);
      } catch {
        // If JSON parse fails, treat as simple string
        qrInfo = { url: qrData };
      }

      const qrType = qrInfo.action?.includes('START') ? 'START' : 'END';
      setLastScannedQR({ type: qrType, timestamp: new Date() });

      // Call the callback function if provided
      if (onQRScanned) {
        onQRScanned(qrData);
        setProcessing(false);
        return;
      }

      // Legacy behavior: Process internally
      // Check security rules
      const securityCheck = await checkQRSecurityRules(technicianId, qrType);
      if (!securityCheck.allowed) {
        setToast({
          message: securityCheck.reason,
          type: 'warning',
        });
        setProcessing(false);
        return;
      }

      // Process START attendance
      if (qrType === 'START') {
        const result = await startAttendanceQR(technicianId, technicianName, branch);
        setActiveSession(result);
        setElapsedTime({ hours: 0, minutes: 0, totalMinutes: 0, formatted: '0m' });

        setToast({
          message: `✅ Attendance started! Welcome ${technicianName}`,
          type: 'success',
        });

        if (onAttendanceUpdate) {
          onAttendanceUpdate(result, 'START');
        }
      }

      // Process END attendance
      if (qrType === 'END') {
        const result = await endAttendanceQR(technicianId);
        setActiveSession(null);
        setElapsedTime(null);

        const duration = formatDuration(result.total_minutes);
        setToast({
          message: `✅ Attendance ended! Total work time: ${duration}`,
          type: 'success',
        });

        if (onAttendanceUpdate) {
          onAttendanceUpdate(result, 'END');
        }
      }
    } catch (error) {
      setToast({
        message: error.message || 'Error processing QR code',
        type: 'error',
      });
    } finally {
      setProcessing(false);
    }
  };

  const toggleCamera = async () => {
    if (scanning) {
      setScanning(false);
    } else if (cameraPermission === 'denied') {
      setToast({
        message: 'Camera permission denied. Please enable it in settings.',
        type: 'error',
      });
    } else {
      setScanning(true);
    }
  };

  return (
    <div className="w-full max-w-2xl mx-auto">
      {/* Camera Status */}
      <div className="mb-4 p-4 bg-blue-50 border border-blue-200 rounded-lg">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="font-bold text-blue-900">📱 QR Scanner</h3>
            <p className="text-sm text-blue-700">
              {scanning ? 'Camera is active - scanning for QR codes' : 'Camera is stopped'}
            </p>
          </div>
          <button
            onClick={toggleCamera}
            className={`px-4 py-2 rounded-lg font-bold text-white transition-colors ${
              scanning
                ? 'bg-red-500 hover:bg-red-600'
                : cameraPermission === 'denied'
                  ? 'bg-gray-400 cursor-not-allowed'
                  : 'bg-green-500 hover:bg-green-600'
            }`}
          >
            {scanning ? '⏹️ Stop' : '▶️ Start'}
          </button>
        </div>
      </div>

      {/* Camera Feed */}
      {scanning && cameraPermission === 'granted' && (
        <div className="mb-4 rounded-lg overflow-hidden shadow-lg bg-black">
          <video
            ref={videoRef}
            autoPlay
            playsInline
            className="w-full"
            style={{ maxHeight: '400px', objectFit: 'cover' }}
          />
          <canvas ref={canvasRef} style={{ display: 'none' }} />
        </div>
      )}

      {/* Status Information */}
      {!scanning && cameraPermission === 'denied' && (
        <div className="mb-4 p-4 bg-red-50 border border-red-200 rounded-lg text-center">
          <p className="text-red-700 font-semibold">
            📷 Camera access is required to scan QR codes
          </p>
          <p className="text-red-600 text-sm mt-2">
            Please enable camera permissions in your browser settings
          </p>
        </div>
      )}

      {/* Last Scanned QR */}
      {lastScannedQR && (
        <div
          className={`mb-4 p-4 rounded-lg border-2 ${
            lastScannedQR.type === 'START'
              ? 'bg-green-50 border-green-300'
              : 'bg-red-50 border-red-300'
          }`}
        >
          <div className="flex items-center justify-between">
            <div>
              <p className="font-bold text-gray-800">
                {lastScannedQR.type === 'START' ? '✅ START QR' : '🏁 END QR'}
              </p>
              <p className="text-sm text-gray-600">
                Scanned at {lastScannedQR.timestamp.toLocaleTimeString()}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Active Session Card */}
      {activeSession && (
        <div className="mb-4 p-4 bg-gradient-to-r from-green-50 to-blue-50 border-2 border-green-300 rounded-lg">
          <div className="flex items-center justify-between mb-3">
            <div>
              <p className="font-bold text-green-700">🟢 Currently Working</p>
              <p className="text-sm text-gray-700">{technicianName}</p>
            </div>
            <div className="text-right">
              <p className="text-3xl font-bold text-green-600">
                {elapsedTime?.formatted || '0m'}
              </p>
              <p className="text-xs text-gray-600">Elapsed Time</p>
            </div>
          </div>

          <div className="bg-white rounded p-3 mb-3">
            <div className="grid grid-cols-2 gap-4">
              <div>
                <p className="text-xs text-gray-600">Start Time</p>
                <p className="font-mono text-sm text-gray-800">
                  {new Date(activeSession.start_time).toLocaleTimeString('en-IN')}
                </p>
              </div>
              <div>
                <p className="text-xs text-gray-600">Branch</p>
                <p className="font-bold text-sm text-gray-800">{activeSession.branch}</p>
              </div>
            </div>
          </div>

          <p className="text-xs text-green-700 text-center">
            📍 Scan END QR code to finish attendance
          </p>
        </div>
      )}

      {/* No Active Session */}
      {!activeSession && scanning && (
        <div className="mb-4 p-4 bg-gray-50 border-2 border-gray-300 rounded-lg text-center">
          <p className="font-bold text-gray-700">⏳ Ready to Scan</p>
          <p className="text-sm text-gray-600">
            Scan START QR code to begin your work session
          </p>
        </div>
      )}

      {/* Processing Indicator */}
      {processing && (
        <div className="mb-4 p-4 bg-yellow-50 border border-yellow-200 rounded-lg flex items-center">
          <div className="w-4 h-4 border-2 border-yellow-500 border-t-transparent rounded-full animate-spin mr-3"></div>
          <p className="text-yellow-700 font-semibold">Processing QR code...</p>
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
    </div>
  );
};

export default QRCodeScanner;
