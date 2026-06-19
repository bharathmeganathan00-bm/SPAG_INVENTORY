// Mark Attendance — QR check-in / check-out (validated against a registered QR), IST timing.
// Uses the existing `checkout_logs` table (no extra DB setup needed).
import React, { useState, useEffect, useRef } from 'react'
import { useAuth } from '../context/AuthContext.jsx'
import { supabase } from '../lib/supabase'
import Toast from '../components/Toast.jsx'
import jsQR from 'jsqr'
import { formatTime, formatDate, getTodayDate } from '../lib/attendanceUtils.js'

const QR_KEY = 'attendance_qr_value'

// IST calendar date (YYYY-MM-DD) for any timestamp
const istDate = (ts) => {
  try { return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ts)) }
  catch { return '' }
}
const minsBetween = (a, b) => Math.max(0, Math.round((new Date(b) - new Date(a)) / 60000))
const mins2hm = (m) => { const n = Math.max(0, Math.round(Number(m) || 0)); const h = Math.floor(n / 60); return h > 0 ? `${h}h ${n % 60}m` : `${n % 60}m` }
const recMins = (r) => (r.check_out_time ? minsBetween(r.check_in_time, r.check_out_time) : 0)

export default function Attendance() {
  const { user } = useAuth()
  const videoRef = useRef(null)
  const canvasRef = useRef(null)
  const streamRef = useRef(null)
  const busyRef = useRef(false) // ensures one scan triggers the action only once

  const [tab, setTab] = useState('mark')           // 'mark' | 'history'
  const [scanMode, setScanMode] = useState(null)   // null | 'mark' | 'register'
  const [scanning, setScanning] = useState(false)
  const [qrToken, setQrToken] = useState(null)     // registered attendance QR value ('' = none yet)
  const [myOpen, setMyOpen] = useState(null)       // my open (checked-in, not out) session today
  const [today, setToday] = useState([])           // today's records (everyone)
  const [history, setHistory] = useState([])       // history (all for admin/manager, own for technician)
  const [historyDate, setHistoryDate] = useState('')
  const [toast, setToast] = useState(null)
  const [loading, setLoading] = useState(false)

  const role = user?.role
  const userName = user?.name || user?.email || 'User'
  const canScan = role === 'technician' || role === 'admin'
  const canViewAll = role === 'admin' || role === 'manager'
  const isAdmin = role === 'admin'

  useEffect(() => { loadAll() }, [user])

  // Managers (and anyone who can't scan) only get the History view
  useEffect(() => { if (user && !canScan) setTab('history') }, [user])

  async function loadAll() {
    try {
      const { data: s } = await supabase.from('app_settings').select('value').eq('key', QR_KEY).maybeSingle()
      setQrToken(s?.value ?? '')

      const todayD = getTodayDate()

      // Today — everyone who checked in today (IST)
      const { data: recent } = await supabase.from('checkout_logs')
        .select('*').order('check_in_time', { ascending: false }).limit(300)
      const todays = (recent || []).filter(r => istDate(r.check_in_time) === todayD)
      setToday(todays)
      setMyOpen(todays.find(r => r.technician_id === user.id && !r.check_out_time) || null)

      // History — all for admin/manager, own for technician
      let hq = supabase.from('checkout_logs').select('*').order('check_in_time', { ascending: false }).limit(500)
      if (!canViewAll) hq = hq.eq('technician_id', user.id)
      const { data: h } = await hq
      setHistory(h || [])
    } catch (e) {
      console.error('loadAll error', e)
    }
  }

  // ---- Camera lifecycle ----
  useEffect(() => {
    if (scanMode && !scanning) startCamera()
    return () => { if (scanning) stopCamera() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scanMode])

  useEffect(() => {
    if (!scanning || !videoRef.current || !canvasRef.current) return
    const video = videoRef.current, canvas = canvasRef.current, ctx = canvas.getContext('2d', { willReadFrequently: true })
    const SCAN_MAX = 480 // process at most 480px on the long edge — much faster than full HD frames
    let raf
    const tick = () => {
      if (busyRef.current) return // already handling a scan — stop the loop
      const vw = video.videoWidth, vh = video.videoHeight
      if (video.readyState === video.HAVE_ENOUGH_DATA && vw && vh) {
        // Downscale the frame so jsQR scans far fewer pixels (faster detection)
        const scale = Math.min(1, SCAN_MAX / Math.max(vw, vh))
        const cw = Math.round(vw * scale), ch = Math.round(vh * scale)
        if (canvas.width !== cw) canvas.width = cw
        if (canvas.height !== ch) canvas.height = ch
        ctx.drawImage(video, 0, 0, cw, ch)
        const img = ctx.getImageData(0, 0, cw, ch)
        // dontInvert: the official QR is dark-on-light, so skip the inverted pass (2x faster)
        const code = jsQR(img.data, cw, ch, { inversionAttempts: 'dontInvert' })
        if (code && code.data) { busyRef.current = true; handleScan(code.data); return }
      }
      raf = requestAnimationFrame(tick)
    }
    tick()
    return () => raf && cancelAnimationFrame(raf)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scanning])

  async function startCamera() {
    busyRef.current = false
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } },
      })
      streamRef.current = stream
      if (videoRef.current) { videoRef.current.srcObject = stream; setScanning(true) }
    } catch (e) {
      setToast({ message: 'Camera blocked. Allow camera access (and use the https link).', type: 'error' })
      setScanMode(null)
    }
  }

  function stopCamera() {
    const stream = streamRef.current || videoRef.current?.srcObject
    if (stream) stream.getTracks().forEach(t => t.stop())
    streamRef.current = null
    setScanning(false)
  }

  function closeScanner() { stopCamera(); setScanMode(null) }

  async function handleScan(text) {
    const mode = scanMode
    stopCamera(); setScanMode(null) // stop immediately to avoid double-fire
    const value = (text || '').trim()

    if (mode === 'register') {
      if (!value) { setToast({ message: 'Could not read the QR. Try again.', type: 'error' }); return }
      await registerQr(value)
      return
    }

    // mark mode — must match the registered QR
    if (!qrToken) { setToast({ message: 'No Attendance QR registered yet. Ask an admin to set it.', type: 'error' }); return }
    if (value !== (qrToken || '').trim()) {
      setToast({ message: '❌ Wrong QR. Please scan the official Attendance QR.', type: 'error' })
      return
    }
    await markScan()
  }

  async function registerQr(value) {
    try {
      const { data: existing } = await supabase.from('app_settings').select('key').eq('key', QR_KEY).maybeSingle()
      if (existing) await supabase.from('app_settings').update({ value }).eq('key', QR_KEY)
      else await supabase.from('app_settings').insert({ key: QR_KEY, value })
      setQrToken(value)
      await supabase.from('update_log').insert({
        category: 'attendance', description: `${userName} registered/updated the Attendance QR`,
        by_user_id: user.id, by_name: userName, by_role: role, logged_at: new Date().toISOString(),
      })
      setToast({ message: '✅ Attendance QR saved. Only this QR will mark attendance now.', type: 'success' })
    } catch (e) {
      setToast({ message: 'Could not save QR: ' + e.message, type: 'error' })
    }
  }

  async function markScan() {
    setLoading(true)
    try {
      const now = new Date().toISOString()
      if (myOpen) {
        const m = minsBetween(myOpen.check_in_time, now)
        const { error } = await supabase.from('checkout_logs')
          .update({ check_out_time: now, total_hours: +(m / 60).toFixed(2), checkout_type: 'normal' })
          .eq('id', myOpen.id)
        if (error) throw error
        await supabase.from('update_log').insert({
          category: 'attendance', description: `${userName} checked OUT (${mins2hm(m)})`,
          by_user_id: user.id, by_name: userName, by_role: role, logged_at: now,
        })
        setToast({ message: `✅ Checked out — ${mins2hm(m)}`, type: 'success' })
      } else {
        const { error } = await supabase.from('checkout_logs')
          .insert({ technician_id: user.id, technician_name: userName, check_in_time: now })
        if (error) throw error
        await supabase.from('update_log').insert({
          category: 'attendance', description: `${userName} checked IN`,
          by_user_id: user.id, by_name: userName, by_role: role, logged_at: now,
        })
        setToast({ message: '✅ Checked in. Have a great day!', type: 'success' })
      }
      await loadAll()
    } catch (e) {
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
    <div className="min-h-screen bg-gradient-to-br from-blue-50 to-indigo-100 py-4 sm:py-8 px-3 sm:px-4">
      <div className="max-w-3xl mx-auto">
        {/* Header */}
        <div className="text-center mb-5 sm:mb-6">
          <div className="w-14 h-14 sm:w-16 sm:h-16 bg-white rounded-2xl shadow-lg flex items-center justify-center mx-auto mb-3 text-2xl sm:text-3xl">🏢</div>
          <h1 className="text-2xl sm:text-3xl font-bold text-gray-800">Attendance</h1>
          <p className="text-gray-500 text-xs sm:text-sm mt-1">📅 {formatDate(getTodayDate())} · IST</p>
        </div>

        {/* User + today status card */}
        <div className="bg-white rounded-2xl shadow-lg p-4 sm:p-6 mb-4">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 bg-blue-500 text-white rounded-full flex items-center justify-center text-lg font-bold">👤</div>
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
          <div className="flex gap-1 bg-gray-100 p-1 rounded-xl mb-4">
            <button onClick={() => setTab('mark')}
              className={`flex-1 py-2 rounded-lg text-sm font-medium transition ${tab === 'mark' ? 'bg-white shadow text-gray-800' : 'text-gray-500'}`}>📍 Mark</button>
            <button onClick={() => setTab('history')}
              className={`flex-1 py-2 rounded-lg text-sm font-medium transition ${tab === 'history' ? 'bg-white shadow text-gray-800' : 'text-gray-500'}`}>📜 History</button>
          </div>
        )}

        {(tab === 'mark' && canScan) ? (
          <>
            {/* Scan action */}
            <div className="bg-white rounded-2xl shadow-lg p-4 sm:p-6 mb-4">
              {!qrToken && (
                <div className="bg-amber-50 border border-amber-200 text-amber-800 text-sm rounded-lg p-3 mb-4">
                  ⚠️ No Attendance QR registered yet.{isAdmin ? ' Tap “Set Attendance QR” and scan the official QR once.' : ' Ask an admin to set it.'}
                </div>
              )}

              {canScan ? (
                <button
                  onClick={() => setScanMode('mark')}
                  disabled={loading}
                  className={`w-full py-5 rounded-xl font-bold text-white text-lg shadow-lg active:scale-95 transition flex items-center justify-center gap-3 ${myOpen ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-blue-600 hover:bg-blue-700'}`}>
                  <span className="text-2xl">📷</span>
                  {myOpen ? 'Scan to Check Out' : 'Scan to Check In'}
                </button>
              ) : (
                <p className="text-center text-sm text-gray-500 py-4">Attendance marking is for technicians and admins.</p>
              )}

              <p className="text-xs text-gray-400 text-center mt-3">
                Scan once to check in, scan again to check out — hours are calculated automatically.
              </p>
            </div>

            {/* Today's attendance */}
            <div className="bg-white rounded-2xl shadow-lg p-4 sm:p-6">
              <div className="flex items-center justify-between mb-3">
                <h2 className="font-bold text-gray-800">Today</h2>
                <span className="text-xs text-gray-400">{today.length} {today.length === 1 ? 'person' : 'people'}</span>
              </div>
              {today.length === 0 ? (
                <p className="text-sm text-gray-400 text-center py-6">No one has checked in yet today.</p>
              ) : (
                <div className="space-y-2">
                  {today.map(r => (
                    <div key={r.id} className="flex items-center justify-between gap-2 p-3 rounded-lg bg-gradient-to-r from-blue-50 to-indigo-50 border border-gray-100">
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
          <div className="bg-white rounded-2xl shadow-lg p-4 sm:p-6">
            <div className="flex items-center justify-between gap-2 mb-3 flex-wrap">
              <h2 className="font-bold text-gray-800">{canViewAll ? 'All Attendance History' : 'My Attendance History'}</h2>
              <div className="flex items-center gap-2">
                <input type="date" value={historyDate} onChange={e => setHistoryDate(e.target.value)}
                  className="border border-gray-200 rounded-lg px-2 py-1 text-xs" />
                {historyDate && <button onClick={() => setHistoryDate('')} className="text-xs text-blue-600">Clear</button>}
              </div>
            </div>

            {historyDates.length === 0 ? (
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
              {scanMode === 'register' ? 'Scan the official Attendance QR to register it' : (myOpen ? 'Scan to Check Out' : 'Scan to Check In')}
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

      {toast && <Toast message={toast.message} type={toast.type} onClose={() => setToast(null)} />}
    </div>
  )
}
