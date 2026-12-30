// QR check-in / check-out uses the attendance RPC and IST dates.
import React, { useState, useEffect, useRef } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../context/AuthContext.jsx'
import { supabase } from '../lib/supabase'
import { isServiceTeamRole } from '../lib/roles'
import Toast from '../components/Toast.jsx'
import jsQR from 'jsqr'
import QRCode from 'qrcode'
import { fetchCheckoutLogs, formatTime, formatDate, getTodayDate } from '../lib/attendanceUtils.js'

const QR_KEY = 'attendance_qr_value'

// IST calendar date (YYYY-MM-DD) for any timestamp
const istDate = (ts) => {
  try { return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ts)) }
  catch { return '' }
}
const istDayStart = date => new Date(`${date}T00:00:00+05:30`).toISOString()
const istDayAfter = date => {
  const next = new Date(`${date}T00:00:00+05:30`)
  next.setUTCDate(next.getUTCDate() + 1)
  return next.toISOString()
}
const minsBetween = (a, b) => Math.max(0, Math.round((new Date(b) - new Date(a)) / 60000))
const mins2hm = (m) => { const n = Math.max(0, Math.round(Number(m) || 0)); const h = Math.floor(n / 60); return h > 0 ? `${h}h ${n % 60}m` : `${n % 60}m` }
const recMins = (r) => (r.check_out_time ? minsBetween(r.check_in_time, r.check_out_time) : 0)

export default function Attendance() {
  const { user } = useAuth()
  const videoRef = useRef(null)
  const canvasRef = useRef(null)
  const streamRef = useRef(null)
  const cameraRequestRef = useRef(0)
  const busyRef = useRef(false) // ensures one scan triggers the action only once

  const [tab, setTab] = useState('mark')           // 'mark' | 'history'
  const [scanMode, setScanMode] = useState(null)
  const [scanning, setScanning] = useState(false)
  const [qrToken, setQrToken] = useState(null)     // registered attendance QR value ('' = none yet)
  const [qrImage, setQrImage] = useState('')
  const [pendingAction, setPendingAction] = useState(null)
  const [myOpen, setMyOpen] = useState(null)       // my open (checked-in, not out) session today
  const [today, setToday] = useState([])           // today's records (everyone)
  const [history, setHistory] = useState([])       // history (all for admin/manager, own for technician)
  const [historyDate, setHistoryDate] = useState('')
  const [toast, setToast] = useState(null)
  const [loading, setLoading] = useState(false)
  const [refreshing, setRefreshing] = useState(true)

  const role = user?.role
  const userName = user?.name || user?.email || 'User'
  const canScan = isServiceTeamRole(role) || role === 'admin'
  const canViewAll = role === 'admin' || role === 'manager'
  const canManageQr = role === 'admin' || role === 'manager'

  useEffect(() => { void loadAll() }, [user])

  useEffect(() => {
    if (!qrToken) {
      setQrImage('')
      return
    }

    let active = true
    QRCode.toDataURL(qrToken, { width: 280, margin: 2 })
      .then(image => { if (active) setQrImage(image) })
      .catch(error => {
        console.error('Unable to render attendance QR:', error)
        if (active) setToast({ message: 'Could not display the attendance QR.', type: 'error' })
      })
    return () => { active = false }
  }, [qrToken])

  // Managers only get the History view.
  useEffect(() => { if (user && !canScan) setTab('history') }, [user])

  async function loadAll() {
    if (!user?.id) return
    setRefreshing(true)
    try {
      if (canManageQr) {
        const { data: s, error: settingsError } = await supabase.from('app_settings').select('value').eq('tenant_id', user.tenant_id).eq('key', QR_KEY).maybeSingle()
        if (settingsError) throw settingsError
        setQrToken(s?.value ?? '')
      } else {
        setQrToken(null)
      }

      const todayD = getTodayDate()
      const openQuery = supabase.from('checkout_logs')
        .select('*')
        .eq('technician_id', user.id)
        .is('check_out_time', null)
        .order('check_in_time', { ascending: false })
        .limit(1)
        .maybeSingle()
      const [todays, open] = await Promise.all([
        fetchCheckoutLogs({ startAt: istDayStart(todayD), endAt: istDayAfter(todayD) }),
        openQuery,
      ])
      if (open.error) throw open.error
      setToday(todays)
      setMyOpen(open.data || null)

      const h = await fetchCheckoutLogs(canViewAll ? {} : { technicianId: user.id })
      setHistory(h)
    } catch (e) {
      console.error('Unable to load attendance:', e)
      setToast({ message: `Could not load attendance: ${e.message}`, type: 'error' })
    } finally {
      setRefreshing(false)
    }
  }

  useEffect(() => {
    if (!scanMode) return undefined

    let cancelled = false
    let stream = null
    busyRef.current = false

    const openCamera = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setToast({ message: 'Camera scanning is unavailable in this browser. Open the app over HTTPS and allow camera access.', type: 'error' })
        setScanMode(null)
        return
      }

      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        })
        if (cancelled) {
          stream.getTracks().forEach(track => track.stop())
          return
        }

        streamRef.current = stream
        if (videoRef.current) {
          videoRef.current.srcObject = stream
          await videoRef.current.play()
          if (!cancelled) setScanning(true)
        } else {
          stream.getTracks().forEach(track => track.stop())
          stream = null
          setToast({ message: 'Camera preview could not be opened. Please try scanning again.', type: 'error' })
          setScanMode(null)
        }
      } catch (error) {
        if (!cancelled) {
          console.error('Unable to start attendance camera:', error)
          setToast({ message: 'Camera could not start. Allow camera access and open the app over HTTPS.', type: 'error' })
          setScanMode(null)
        }
      }
    }

    void openCamera()
    return () => {
      cancelled = true
      if (stream) stream.getTracks().forEach(track => track.stop())
      if (streamRef.current === stream) streamRef.current = null
      if (videoRef.current?.srcObject === stream) videoRef.current.srcObject = null
      setScanning(false)
    }
  }, [scanMode])

  useEffect(() => {
    if (!scanning || !videoRef.current || !canvasRef.current) return
    const video = videoRef.current, canvas = canvasRef.current, ctx = canvas.getContext('2d', { willReadFrequently: true })
    const SCAN_MAX = 480 // process at most 480px on the long edge — much faster than full HD frames
    const SCAN_INTERVAL_MS = 140
    let raf
    let lastScanAt = 0
    const tick = () => {
      if (busyRef.current) return
      const vw = video.videoWidth, vh = video.videoHeight
      if (video.readyState === video.HAVE_ENOUGH_DATA && vw && vh && Date.now() - lastScanAt >= SCAN_INTERVAL_MS) {
        lastScanAt = Date.now()
        try {
          const scale = Math.min(1, SCAN_MAX / Math.max(vw, vh))
          const cw = Math.round(vw * scale), ch = Math.round(vh * scale)
          if (canvas.width !== cw) canvas.width = cw
          if (canvas.height !== ch) canvas.height = ch
          ctx.drawImage(video, 0, 0, cw, ch)
          const img = ctx.getImageData(0, 0, cw, ch)
          const code = jsQR(img.data, cw, ch, { inversionAttempts: 'attemptBoth' })
          if (code?.data?.trim()) {
            busyRef.current = true
            handleScan(code.data)
            return
          }
        } catch (error) {
          console.error('Unable to read the camera frame:', error)
          setToast({ message: 'Could not read the camera image. Close the scanner and try again.', type: 'error' })
          setScanMode(null)
          return
        }
      }
      raf = requestAnimationFrame(tick)
    }
    tick()
    return () => raf && cancelAnimationFrame(raf)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scanning])

  function stopCamera() {
    const stream = streamRef.current || videoRef.current?.srcObject
    if (stream) stream.getTracks().forEach(t => t.stop())
    streamRef.current = null
    if (videoRef.current) videoRef.current.srcObject = null
    setScanning(false)
    busyRef.current = false
  }

  function closeScanner() { stopCamera(); setScanMode(null) }

  function handleScan(text) {
    stopCamera()
    setScanMode(null)
    const value = (text || '').trim()
    if (!value) {
      setToast({ message: 'The scanner could not read a QR code. Try again with the official attendance QR.', type: 'error' })
      return
    }
    setPendingAction({ type: myOpen ? 'check_out' : 'check_in', scannedValue: value })
  }

  async function createAttendanceQr() {
    if (!canManageQr) return
    if (qrToken) {
      setToast({ message: 'The permanent attendance QR already exists; it cannot be replaced here.', type: 'info' })
      return
    }

    setLoading(true)
    try {
      const { data: value, error } = await supabase.rpc('get_or_create_attendance_qr')
      if (error) throw error
      if (typeof value !== 'string' || !value.trim()) {
        throw new Error('Supabase did not return the saved attendance QR.')
      }
      setQrToken(value)
      setToast({ message: 'Permanent attendance QR ready. Download and print it for the team.', type: 'success' })
    } catch (e) {
      setToast({ message: 'Could not save QR: ' + e.message, type: 'error' })
    } finally {
      setLoading(false)
    }
  }

  async function confirmAttendance() {
    if (!pendingAction || loading) return
    setLoading(true)
    try {
      const { data, error } = await supabase.rpc('mark_attendance_with_qr', {
        p_scanned_value: pendingAction.scannedValue,
      })
      if (error) throw error
      if (data?.action === 'check_out') {
        setToast({ message: `✅ Checked out — ${mins2hm(data.total_minutes)}`, type: 'success' })
      } else if (data?.action === 'check_in') {
        setToast({ message: '✅ Checked in. Have a great day!', type: 'success' })
      } else {
        throw new Error('Attendance response was not recognized. Refresh and check your history.')
      }
      setPendingAction(null)
      await loadAll()
    } catch (e) {
      setPendingAction(null)
      setToast({ message: 'Error: ' + e.message, type: 'error' })
    } finally {
      setLoading(false)
    }
  }

  // History grouped by IST date
  const historyFiltered = (historyDate ? history.filter(h => istDate(h.check_in_time) === historyDate) : history)
  const historyByDate = {}
  historyFiltered.forEach(h => { const d = istDate(h.check_in_time); (historyByDate[d] ||= []).push(h) })
  const historyDates = Object.keys(historyByDate).sort((a, b) => b.localeCompare(a))

  const statusBadge = (r) => r.check_out_time
    ? <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-gray-100 text-gray-600">Done · {mins2hm(recMins(r))}</span>
    : <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-green-100 text-green-700">Working</span>

  return (
    <div className="min-h-screen bg-[#f3f6f7] py-4 sm:py-8 px-3 sm:px-4">
      <div className="max-w-3xl mx-auto">
        {/* Header */}
        <div className="relative mb-5 text-center sm:mb-6">
          <div className="mb-3 text-left sm:absolute sm:left-0 sm:top-0 sm:mb-0">
            <Link to="/" className="btn inline-flex items-center gap-2">
              <span aria-hidden="true">←</span>
              Back to Overview
            </Link>
          </div>
          <div className="w-14 h-14 sm:w-16 sm:h-16 bg-white border border-gray-200 rounded-2xl shadow-sm flex items-center justify-center mx-auto mb-3 text-2xl sm:text-3xl text-brand">◷</div>
          <h1 className="text-2xl sm:text-3xl font-bold text-slate-800">Attendance</h1>
          <p className="text-gray-500 text-xs sm:text-sm mt-1">📅 {formatDate(getTodayDate())} · IST</p>
        </div>

        {/* User + today status card */}
        <div className="bg-white border border-gray-200 rounded-2xl shadow-sm p-4 sm:p-6 mb-4">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 bg-brand-light text-brand rounded-full flex items-center justify-center text-lg font-bold">👤</div>
            <div className="min-w-0 flex-1">
              <div className="font-bold text-gray-800 truncate">{userName}</div>
              <div className="text-xs text-gray-500 capitalize">{role}</div>
            </div>
            <div className="text-right">
              {myOpen
                ? <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-green-100 text-green-700">In since {formatTime(myOpen.check_in_time)}</span>
                : <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-gray-100 text-gray-500">Not checked in</span>}
            </div>
          </div>
        </div>

        {/* Tabs — only people who can scan see the Mark tab; managers see History only */}
        {canScan && (
          <div className="flex gap-1 bg-[#e7eeee] p-1 rounded-xl mb-4">
            <button onClick={() => setTab('mark')}
              className={`flex-1 py-2 rounded-lg text-sm font-medium transition ${tab === 'mark' ? 'bg-white shadow text-gray-800' : 'text-gray-500'}`}>📍 Mark</button>
            <button onClick={() => setTab('history')}
              className={`flex-1 py-2 rounded-lg text-sm font-medium transition ${tab === 'history' ? 'bg-white shadow text-gray-800' : 'text-gray-500'}`}>📜 History</button>
          </div>
        )}

        {(tab === 'mark' && canScan) ? (
          <>
            {/* Scan action */}
            <div className="bg-white border border-gray-200 rounded-2xl shadow-sm p-4 sm:p-6 mb-4">
              {canManageQr && !qrToken && (
                <div className="bg-amber-50 border border-amber-200 text-amber-800 text-sm rounded-lg p-3 mb-4">
                  No Attendance QR created yet. Create one below before technicians can mark attendance.
                </div>
              )}
              {!canManageQr && (
                <p className="mb-4 rounded-lg border border-cyan-100 bg-cyan-50 p-3 text-sm text-cyan-900">
                  Scan the official attendance QR. Confirm the action when prompted; check-out is recorded on the next scan.
                </p>
              )}

              {canScan ? (
                <button
                  onClick={() => setScanMode('mark')}
                  disabled={loading}
                  className={`w-full py-5 rounded-xl font-bold text-white text-lg shadow-sm active:scale-95 transition flex items-center justify-center gap-3 ${myOpen ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-brand hover:bg-brand-dark'}`}>
                  <span className="text-2xl">📷</span>
                  {myOpen ? 'Scan to Check Out' : 'Scan to Check In'}
                </button>
              ) : (
                <p className="text-center text-sm text-gray-500 py-4">Technicians, staff, and admins can mark attendance.</p>
              )}

              <p className="text-xs text-gray-400 text-center mt-3">
                Scan once to check in, scan again to check out — hours are calculated automatically.
              </p>
            </div>

            {/* Today's attendance */}
            <div className="bg-white border border-gray-200 rounded-2xl shadow-sm p-4 sm:p-6">
              <div className="flex items-center justify-between mb-3">
                <h2 className="font-bold text-gray-800">Today</h2>
                <div className="flex items-center gap-3">
                  <span className="text-xs text-gray-400">{today.length} {today.length === 1 ? 'person' : 'people'}</span>
                  <button className="btn btn-sm" onClick={() => void loadAll()} disabled={refreshing || loading}>
                    {refreshing ? 'Loading…' : 'Refresh'}
                  </button>
                </div>
              </div>
              {refreshing ? (
                <p className="text-sm text-gray-400 text-center py-6">Loading attendance…</p>
              ) : today.length === 0 ? (
                <p className="text-sm text-gray-400 text-center py-6">No one has checked in yet today.</p>
              ) : (
                <div className="space-y-2">
                  {today.map(r => (
                    <div key={r.id} className="flex items-center justify-between gap-2 p-3 rounded-lg bg-brand-light/50 border border-gray-100">
                      <div className="min-w-0">
                        <div className="font-semibold text-gray-800 truncate">{r.technician_name || 'Unknown'}</div>
                        <div className="text-xs text-gray-500">
                          In {formatTime(r.check_in_time)}{r.check_out_time ? ` · Out ${formatTime(r.check_out_time)}` : ''}
                        </div>
                      </div>
                      {statusBadge(r)}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        ) : (
          /* History tab */
          <div className="bg-white border border-gray-200 rounded-2xl shadow-sm p-4 sm:p-6">
            <div className="flex items-center justify-between gap-2 mb-3 flex-wrap">
              <h2 className="font-bold text-gray-800">{canViewAll ? 'All Attendance History' : 'My Attendance History'}</h2>
              <div className="flex items-center gap-2">
                <input type="date" value={historyDate} onChange={e => setHistoryDate(e.target.value)}
                  className="border border-gray-200 rounded-lg px-2 py-1 text-xs" />
                {historyDate && <button onClick={() => setHistoryDate('')} className="text-xs text-brand">Clear</button>}
                <button className="btn btn-sm" onClick={() => void loadAll()} disabled={refreshing || loading}>
                  {refreshing ? 'Loading…' : 'Refresh'}
                </button>
              </div>
            </div>

            {refreshing ? (
              <p className="text-sm text-gray-400 text-center py-8">Loading attendance history…</p>
            ) : historyDates.length === 0 ? (
              <p className="text-sm text-gray-400 text-center py-8">No attendance records.</p>
            ) : (
              <div className="space-y-4">
                {historyDates.map(d => (
                  <div key={d}>
                    <div className="text-xs font-semibold text-gray-500 mb-2 sticky top-0 bg-white py-1">{formatDate(d)}</div>
                    <div className="space-y-2">
                      {historyByDate[d].map(r => (
                        <div key={r.id} className="flex items-center justify-between gap-2 p-3 rounded-lg border border-gray-100">
                          <div className="min-w-0">
                            <div className="font-medium text-gray-800 truncate">{r.technician_name || 'Unknown'}</div>
                            <div className="text-xs text-gray-500">
                              In {formatTime(r.check_in_time)}{r.check_out_time ? ` · Out ${formatTime(r.check_out_time)}` : ' · (not checked out)'}
                            </div>
                          </div>
                          {statusBadge(r)}
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Scanner overlay */}
      {scanMode && (
        <div className="fixed inset-0 bg-black/80 z-50 flex flex-col items-center justify-center p-4">
          <div className="w-full max-w-sm">
            <div className="text-center text-white font-semibold mb-3">
              {myOpen ? 'Scan to Check Out' : 'Scan to Check In'}
            </div>
            <div className="relative bg-black rounded-2xl overflow-hidden">
              <video ref={videoRef} autoPlay playsInline className="w-full h-80 object-cover" />
              <canvas ref={canvasRef} className="hidden" />
              <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                <div className="relative w-56 h-56">
                  <div className="absolute top-0 left-0 w-10 h-10 border-l-4 border-t-4 border-green-400 rounded-tl-lg"></div>
                  <div className="absolute top-0 right-0 w-10 h-10 border-r-4 border-t-4 border-green-400 rounded-tr-lg"></div>
                  <div className="absolute bottom-0 left-0 w-10 h-10 border-l-4 border-b-4 border-green-400 rounded-bl-lg"></div>
                  <div className="absolute bottom-0 right-0 w-10 h-10 border-r-4 border-b-4 border-green-400 rounded-br-lg"></div>
                </div>
              </div>
            </div>
            <button onClick={closeScanner} className="w-full mt-3 py-3 rounded-xl font-bold text-white bg-red-600 hover:bg-red-700">✕ Close Scanner</button>
          </div>
        </div>
      )}

      {canManageQr && (
        <div className="max-w-3xl mx-auto mt-4 rounded-2xl border border-gray-200 bg-white p-4 text-center shadow-sm sm:p-6">
          <h2 className="font-bold text-gray-800">Official attendance QR</h2>
          <p className="mt-1 text-sm text-gray-500">This QR is created once and stays the same. Print and place it at the attendance point.</p>
          {qrImage && (
            <div className="mx-auto my-4 w-fit rounded-xl border border-gray-200 bg-white p-3">
              <img src={qrImage} alt="Official attendance QR code" className="h-56 w-56" />
            </div>
          )}
          <div className="flex flex-wrap justify-center gap-2">
            {qrImage && (
              <a className="btn" href={qrImage} download="spag-attendance-qr.png">Download QR</a>
            )}
            {!qrToken && (
              <button className="btn btn-primary" onClick={createAttendanceQr} disabled={loading}>
                {loading ? 'Creating…' : 'Create permanent attendance QR'}
              </button>
            )}
            {qrToken && <span className="self-center text-sm font-medium text-green-700">Permanent QR active</span>}
          </div>
        </div>
      )}

      {pendingAction && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4" role="dialog" aria-modal="true" aria-labelledby="attendance-confirm-title">
          <div className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-2xl">
            <h2 id="attendance-confirm-title" className="text-lg font-bold text-gray-900">
              Confirm check {pendingAction.type === 'check_in' ? 'in' : 'out'}
            </h2>
            <p className="mt-2 text-sm text-gray-600">
              {pendingAction.type === 'check_in'
                ? `Confirm that ${userName} is checking in now?`
                : `Confirm that ${userName} is checking out now?`}
            </p>
            <p className="mt-1 text-xs text-gray-500">The QR and your account are verified before the attendance time is saved.</p>
            <div className="mt-5 flex justify-end gap-2">
              <button className="btn" onClick={() => setPendingAction(null)} disabled={loading}>Cancel</button>
              <button className="btn btn-primary" onClick={confirmAttendance} disabled={loading}>
                {loading ? 'Saving…' : 'Confirm'}
              </button>
            </div>
          </div>
        </div>
      )}

      {toast && <Toast message={toast.message} type={toast.type} onClose={() => setToast(null)} />}
    </div>
  )
}
