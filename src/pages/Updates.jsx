import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useBusiness } from '../context/BusinessContext'
import { fmt12, CAT_COLORS, CAT_LABELS } from '../lib/utils'
import { format, startOfMonth, endOfMonth, getDaysInMonth, getDay, subMonths, addMonths } from 'date-fns'

export default function Updates() {
  const { inventoryLocation, setInventoryLocation } = useBusiness()
  const [branchView, setBranchView] = useState('all') // 'all', 'head_office', 'branch_1'
  const [logs, setLogs]           = useState([])
  const [stockMovements, setStockMovements] = useState([])
  const [enquiries, setEnquiries] = useState([])
  const [monthDate, setMonthDate] = useState(new Date())
  const [selectedDate, setSel]    = useState(null)
  const [selectedCat, setSelCat]  = useState(null)
  const [search, setSearch]       = useState('')
  const [catFilter, setCat]       = useState('all')
  const [roleFilter, setRole]     = useState('all')
  const [loading, setLoading]     = useState(true)

  useEffect(() => { load() }, [monthDate, branchView])

  async function load() {
    setLoading(true)
    const start = format(startOfMonth(monthDate),'yyyy-MM-dd')
    const end   = format(endOfMonth(monthDate),'yyyy-MM-dd')+'T23:59:59'
    
    // Get all logs for the month
    const logsRes = await supabase.from('update_log').select('*')
      .gte('logged_at', start).lte('logged_at', end)
      .order('logged_at',{ascending:false})
    
    // Filter logs based on branch view selection
    const allLogs = logsRes.data || []
    let logsData = []
    
    if (branchView === 'all') {
      // Show all logs (both branches)
      logsData = allLogs
    } else {
      // Show logs for specific branch
      logsData = allLogs.filter(log =>
        log.category === 'service_call' || log.category === 'enquiry' || log.branch === branchView
      )
    }
    
    // Stock movements are branch-specific
    let movementsData = []
    if (branchView !== 'all') {
      const movementsRes = await supabase.from('stock_movements').select('*')
        .gte('created_at', start).lte('created_at', end)
        .eq('branch', branchView)
        .order('created_at',{ascending:false})
      movementsData = movementsRes.data || []
    }
    
    const enquiriesRes = await supabase.from('call_enquiries').select('*')
      .gte('created_at', start).lte('created_at', end)
      .order('created_at',{ascending:false})
    
    setLogs(logsData)
    setStockMovements(movementsData)
    setEnquiries(enquiriesRes.data||[])
    setLoading(false)
  }

  const year  = monthDate.getFullYear()
  const month = monthDate.getMonth()
  const daysInMonth    = getDaysInMonth(monthDate)
  const firstDayOfWeek = getDay(startOfMonth(monthDate))
  const todayStr       = format(new Date(),'yyyy-MM-dd')
  const DAYS = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat']
  const MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec']

  // Group by date
  const byDate = {}
  logs.forEach(l => { const d=(l.logged_at||'').split('T')[0]; if(!d)return; if(!byDate[d])byDate[d]=[]; byDate[d].push({...l, source:'log'}) })
  stockMovements.forEach(m => { const d=(m.created_at||'').split('T')[0]; if(!d)return; if(!byDate[d])byDate[d]=[]; byDate[d].push({...m, source:'movement'}) })
  enquiries.forEach(e => { const d=e.created_at?.split('T')[0]; if(d&&!byDate[d])byDate[d]=[]; if(d)byDate[d].push({...e, source:'enquiry', description: `Enquiry from ${e.customer_name} (${e.customer_mobile})`, category:'enquiry'}) })

  const selLogs = selectedDate ? (byDate[selectedDate]||[]) : (selectedCat ? logs.filter(l=>l.category===selectedCat).concat(selectedCat==='enquiry' ? enquiries : []) : [])
  const filtered = selLogs.filter(l=>{
    const matchSearch = !search || l.description?.toLowerCase().includes(search.toLowerCase()) || l.by_name?.toLowerCase().includes(search.toLowerCase()) || l.customer_name?.toLowerCase().includes(search.toLowerCase())
    const matchCat  = catFilter==='all' || l.category===catFilter || (catFilter==='enquiry' && l.source==='enquiry')
    const matchRole = roleFilter==='all' || l.by_role===roleFilter || l.source==='enquiry'
    return matchSearch && matchCat && matchRole
  })

  // Group by category
  const byCategory = {}
  filtered.forEach(l=>{
    const cat = l.source === 'movement' ? 'stock' : (l.source === 'enquiry' ? 'enquiry' : l.category)
    if(!byCategory[cat])byCategory[cat]=[]
    byCategory[cat].push(l)
  })

  const CAT_ICONS = { stock:'📦', bagstock:'🎒', job:'🔧', zone:'📍', settings:'⚙️', customer:'👤', payment:'💳', leave:'📋', attendance:'📍', enquiry:'❓', service_call:'🔧' }

  return (
    <div>
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-3">
          <h1 className="page-title mb-0">Updates</h1>
          <div className="flex rounded-lg overflow-hidden border border-gray-200 text-xs">
            <button onClick={()=>{setBranchView('all');setSel(null);setSelCat(null)}}
              className={`px-4 py-1.5 font-medium transition-colors ${branchView==='all'?'bg-blue-500 text-white':'bg-white text-gray-500 hover:bg-gray-50'}`}>
              📊 Both Branches
            </button>
            <button onClick={()=>{setBranchView('head_office');setSel(null);setSelCat(null)}}
              className={`px-4 py-1.5 font-medium transition-colors ${branchView==='head_office'?'bg-purple-500 text-white':'bg-white text-gray-500 hover:bg-gray-50'}`}>
              📦 Head Office
            </button>
            <button onClick={()=>{setBranchView('branch_1');setSel(null);setSelCat(null)}}
              className={`px-4 py-1.5 font-medium transition-colors ${branchView==='branch_1'?'bg-green-500 text-white':'bg-white text-gray-500 hover:bg-gray-50'}`}>
              🏢 Branch 1
            </button>
          </div>
        </div>
        <div className="flex gap-2 items-center">
          <button className="btn btn-sm" onClick={()=>{setMonthDate(m=>subMonths(m,1));setSel(null);setSelCat(null)}}>← Prev</button>
          <span className="font-medium text-sm min-w-[100px] text-center">{MONTHS[month]} {year}</span>
          <button className="btn btn-sm" onClick={()=>{setMonthDate(m=>addMonths(m,1));setSel(null);setSelCat(null)}}>Next →</button>
        </div>
      </div>

      {/* Calendar */}
      <div className="card">
        <div className="text-xs font-medium text-gray-500 mb-3">
          Permanent change log for <strong>{branchView === 'all' ? '📊 Both Branches' : (branchView === 'head_office' ? '📦 Head Office' : '🏢 Branch 1')}</strong> — click a highlighted date to see all changes
        </div>

        <div className="grid grid-cols-7 gap-1 mb-1">
          {DAYS.map(d=><div key={d} className="text-center text-xs text-gray-400 font-medium py-1">{d}</div>)}
        </div>

        <div className="grid grid-cols-7 gap-1 mb-4">
          {Array.from({length:firstDayOfWeek}).map((_,i)=><div key={`e${i}`}/>)}
          {Array.from({length:daysInMonth}).map((_,i)=>{
            const day     = i+1
            const dateStr = `${year}-${String(month+1).padStart(2,'0')}-${String(day).padStart(2,'0')}`
            const hasData = !!byDate[dateStr]
            const isToday = dateStr===todayStr
            const isSel   = dateStr===selectedDate
            const count   = hasData ? byDate[dateStr].length : 0
            return (
              <button key={day} onClick={()=>{setSel(isSel?null:dateStr); setSelCat(null)}}
                className={`relative p-2 rounded-lg text-center text-xs transition-all ${
                  isSel    ? 'bg-brand text-white font-medium' :
                  hasData  ? 'bg-blue-50 text-blue-700 font-medium hover:bg-blue-100 border border-blue-200' :
                  isToday  ? 'border border-brand text-gray-600 hover:bg-gray-50' :
                  'text-gray-400 hover:bg-gray-50'
                }`}>
                <div>{day}</div>
                {hasData && <div className="text-center mt-0.5" style={{fontSize:'9px',color:isSel?'rgba(255,255,255,0.8)':'#0B8284'}}>{count}</div>}
              </button>
            )
          })}
        </div>

        {/* Monthly summary */}
        <div className="border-t border-gray-50 pt-3 grid grid-cols-2 sm:grid-cols-4 md:grid-cols-7 gap-2">
          {Object.entries(CAT_LABELS).map(([key,label])=>{
            const cnt = key === 'enquiry' ? enquiries.length : logs.filter(l=>l.category===key).length
            const isSel = selectedCat === key
            return (
              <button key={key} onClick={()=>{setSelCat(isSel?null:key); setSel(null)}}
                className={`text-center p-2 rounded-lg transition-all ${
                  isSel ? 'bg-blue-100 border border-blue-300' : 'hover:bg-gray-50'
                }`}>
                <div className="text-lg font-medium" style={{color:CAT_COLORS[key]}}>{cnt}</div>
                <div className="text-xs text-gray-400">{CAT_ICONS[key]} {label}</div>
              </button>
            )
          })}
        </div>
      </div>

      {/* Selected day detail */}
      {(selectedDate || selectedCat) && (
        <div className="card">
          <div className="flex items-center justify-between mb-3">
            <div className="text-sm font-medium">
              {selectedDate ? (
                <>Changes on {selectedDate} <span className="text-gray-400 font-normal text-xs">({selLogs.length} total)</span></>
              ) : (
                <>{CAT_ICONS[selectedCat]} {CAT_LABELS[selectedCat]} for {MONTHS[month]} {year} <span className="text-gray-400 font-normal text-xs">({selLogs.length} total)</span></>
              )}
            </div>
          </div>

          {/* Filters */}
          <div className="flex gap-2 mb-3 flex-wrap">
            <input className="input w-full sm:w-44 text-xs" placeholder="Search…" value={search} onChange={e=>setSearch(e.target.value)}/>
            <select className="input w-full sm:w-36 text-xs" value={catFilter} onChange={e=>setCat(e.target.value)}>
              <option value="all">All categories</option>
              {Object.entries(CAT_LABELS).map(([k,v])=><option key={k} value={k}>{v}</option>)}
            </select>
            <select className="input w-full sm:w-28 text-xs" value={roleFilter} onChange={e=>setRole(e.target.value)}>
              <option value="all">All roles</option>
              <option value="manager">Manager</option>
              <option value="admin">Admin</option>
              <option value="technician">Technician</option>
              <option value="staff">Staff</option>
            </select>
          </div>

          {filtered.length===0 ? (
            <p className="text-xs text-gray-400">No changes match filters</p>
          ) : (
            Object.entries(byCategory).map(([cat,items])=>(
              <div key={cat} className="mb-4">
                <div className="text-xs font-medium mb-2 pb-1 border-b border-gray-100 flex items-center gap-1"
                  style={{color:CAT_COLORS[cat]||'#888780'}}>
                  {CAT_ICONS[cat]} {CAT_LABELS[cat]||cat} ({items.length})
                </div>
                <div className="space-y-2">
                  {items.map(log=>(
                    <div key={log.id} className="flex gap-3 py-2 border-b border-gray-50 last:border-0">
                      <div className="w-2 h-2 rounded-full flex-shrink-0 mt-1.5" style={{background:CAT_COLORS[log.category]||'#888780'}}/>
                      <div className="flex-1">
                        {log.source === 'movement' ? (
                          <>
                            <div className="text-xs font-medium">
                              {log.type === 'receive' && '📥 Stock Received'}
                              {log.type === 'use' && '📤 Stock Used'}
                              {log.type === 'dispatch' && '🚚 Stock Dispatched'}
                              {log.type === 'add' && '➕ Stock Added'}
                              {!['receive','use','dispatch','add'].includes(log.type) && `📦 ${log.type}`}
                              {' — '} <strong>{log.stock_name}</strong>
                            </div>
                            <div className="text-xs text-gray-600 mt-1">
                              Qty: {log.qty_before} → {log.qty_after} (Change: {log.qty_change > 0 ? '+' : ''}{log.qty_change})
                            </div>
                            <div className="text-xs text-gray-400 mt-0.5">
                              by <strong>{log.by_name}</strong> <span className={`badge role-${log.by_role}`}>{log.by_role}</span> · {fmt12(log.created_at)}
                            </div>
                          </>
                        ) : (
                          <>
                            <div className="text-xs font-medium">{log.description}</div>
                            {log.extra && <div className="text-xs text-amber-700 mt-0.5">{log.extra}</div>}
                            <div className="text-xs text-gray-400 mt-0.5">
                              by <strong>{log.by_name}</strong> <span className={`badge role-${log.by_role}`}>{log.by_role}</span> · {fmt12(log.logged_at)}
                            </div>
                          </>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {!selectedDate && !loading && !selectedCat && (
        <div className="card text-center py-10">
          <p className="text-sm text-gray-400">Click a highlighted date or a category to see all changes for <strong>{branchView === 'all' ? '📊 Both Branches' : (branchView === 'head_office' ? '📦 Head Office' : '🏢 Branch 1')}</strong></p>
          <p className="text-xs text-gray-300 mt-1">Blue dates have recorded activity · {logs.length} entries this month</p>
        </div>
      )}
    </div>
  )
}
