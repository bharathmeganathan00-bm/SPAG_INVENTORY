// QR Scanner page - For scanning QR codes and redirecting to attendance
import React, { useRef, useEffect, useState } from 'react';
import Toast from '../components/Toast.jsx';

const QRScanner = () => {
  const videoRef = useRef(null);
  const [scanning, setScanning] = useState(false);
  const [torch, setTorch] = useState(false);
  const [toast, setToast] = useState(null);
  const [isMobile, setIsMobile] = useState(window.innerWidth < 768);

  useEffect(() => {
    const handleResize = () => setIsMobile(window.innerWidth < 768);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // Start camera when page loads
  useEffect(() => {
    if (!isMobile) return;
    startCamera();

    return () => {
      stopCamera();
    };
  }, [isMobile]);

  const startCamera = async () => {
    try {
      // Request camera permission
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
      }
    } catch (error) {
      setToast({
        message: 'Camera access denied. Please enable camera permissions.',
        type: 'error',
      });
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

  const toggleTorch = async () => {
    try {
      const stream = videoRef.current?.srcObject;
      const videoTrack = stream?.getVideoTracks()[0];

      if (videoTrack) {
        const capabilities = videoTrack.getCapabilities?.();
        if (capabilities?.torch) {
          await videoTrack.applyConstraints({
            advanced: [{ torch: !torch }],
          });
          setTorch(!torch);
        }
      }
    } catch (error) {
      console.error('Torch error:', error);
    }
  };

  const handleManualEntry = () => {
    // Simulate QR code scan by redirecting to attendance page
    const attendanceUrl = '/attendance?source=manual';
    window.location.href = attendanceUrl;
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-blue-50 to-indigo-100 py-8 px-4">
      <div className="max-w-2xl mx-auto">
        {/* Header */}
        <div className="text-center mb-8">
          <h1 className="text-4xl font-bold text-gray-800 mb-2">QR Scanner</h1>
          <p className="text-gray-600">Scan the QR code to mark attendance</p>
        </div>

        {/* Scanner Container */}
        <div className="bg-white rounded-2xl shadow-lg overflow-hidden">
          {/* Camera View for Mobile */}
          {isMobile ? (
            <div className="relative bg-black">
              <video
                ref={videoRef}
                autoPlay
                playsInline
                className="w-full h-96 object-cover"
              />

              {/* Scanner Frame */}
              <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                <div className="relative w-64 h-64">
                  {/* Corner decorations */}
                  <div className="absolute top-0 left-0 w-12 h-12 border-l-4 border-t-4 border-green-400"></div>
                  <div className="absolute top-0 right-0 w-12 h-12 border-r-4 border-t-4 border-green-400"></div>
                  <div className="absolute bottom-0 left-0 w-12 h-12 border-l-4 border-b-4 border-green-400"></div>
                  <div className="absolute bottom-0 right-0 w-12 h-12 border-r-4 border-b-4 border-green-400"></div>

                  {/* Scanning line animation */}
                  <div className="absolute inset-0 bg-gradient-to-b from-transparent via-green-400 to-transparent opacity-30 animate-pulse"></div>
                </div>
              </div>

              {/* Controls */}
              <div className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-black to-transparent p-6 flex gap-4 justify-center">
                <button
                  onClick={toggleTorch}
                  className="px-6 py-3 bg-yellow-500 text-white rounded-lg font-bold hover:bg-yellow-600 transition-colors flex items-center gap-2"
                >
                  {torch ? '🔦 Torch Off' : '🔦 Torch On'}
                </button>
              </div>
            </div>
          ) : (
            // Desktop view
            <div className="p-12 text-center">
              <div className="mb-8">
                <div className="w-32 h-32 mx-auto bg-gray-100 rounded-lg border-4 border-dashed border-gray-300 flex items-center justify-center">
                  <span className="text-6xl">📱</span>
                </div>
              </div>
              <p className="text-gray-600 mb-6">
                This QR scanner works best on mobile devices. Use your phone to scan QR codes at office entrances.
              </p>
              <p className="text-sm text-gray-500 mb-8">
                Or use the manual entry option below to mark attendance directly.
              </p>
            </div>
          )}
        </div>

        {/* Instructions */}
        <div className="mt-8 grid md:grid-cols-2 gap-6">
          {/* Scanning Tips */}
          <div className="bg-white rounded-xl shadow-lg p-6">
            <h3 className="text-lg font-bold text-gray-800 mb-4">📸 Scanner Tips</h3>
            <ul className="space-y-2 text-gray-700">
              <li>✓ Ensure good lighting</li>
              <li>✓ Hold phone steady</li>
              <li>✓ Center QR code in frame</li>
              <li>✓ Keep camera clean</li>
              <li>✓ Avoid glare on screen</li>
            </ul>
          </div>

          {/* Alternative Entry */}
          <div className="bg-white rounded-xl shadow-lg p-6">
            <h3 className="text-lg font-bold text-gray-800 mb-4">📝 Manual Entry</h3>
            <p className="text-gray-700 mb-4">
              If you can't scan the QR code, use manual entry to mark attendance.
            </p>
            <button
              onClick={handleManualEntry}
              className="w-full px-6 py-3 bg-blue-600 text-white rounded-lg font-bold hover:bg-blue-700 transition-colors"
            >
              Enter Attendance Manually
            </button>
          </div>
        </div>

        {/* QR Code Info */}
        <div className="mt-8 bg-blue-50 border-l-4 border-blue-500 rounded-lg p-6">
          <h4 className="font-bold text-blue-900 mb-2">🔍 About QR Codes</h4>
          <p className="text-blue-800 text-sm mb-2">
            Office QR codes are strategically placed at:
          </p>
          <ul className="text-blue-700 text-sm space-y-1 ml-4">
            <li>• Main entrance</li>
            <li>• Department areas</li>
            <li>• Conference rooms</li>
            <li>• Special project zones</li>
          </ul>
          <p className="text-blue-700 text-sm mt-3">
            Each QR code links to the attendance page, so scanning automatically opens the check-in form.
          </p>
        </div>

        {/* Note for Developers */}
        <div className="mt-8 bg-yellow-50 border-l-4 border-yellow-500 rounded-lg p-6">
          <h4 className="font-bold text-yellow-900 mb-2">⚙️ For Developers</h4>
          <p className="text-yellow-800 text-sm">
            To fully enable QR scanning, install a QR code library:
          </p>
          <code className="block text-yellow-700 text-sm bg-white p-3 rounded mt-2 overflow-x-auto">
            npm install jsqr qr-scanner
          </code>
          <p className="text-yellow-800 text-sm mt-2">
            Then integrate the library with this scanner component.
          </p>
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

export default QRScanner;
