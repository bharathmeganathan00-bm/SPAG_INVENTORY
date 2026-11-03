import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { useBusiness } from '../context/BusinessContext'
import { fmtM, logAction } from '../lib/utils'
import { format, subMonths, addMonths, startOfMonth, endOfMonth } from 'date-fns'
import { Bar, Doughnut } from 'react-chartjs-2'
import { Chart as ChartJS, CategoryScale, LinearScale, BarElement, Title, Tooltip, Legend, ArcElement, PointElement, LineElement, LineController } from 'chart.js'
ChartJS.register(CategoryScale, LinearScale, BarElement, Title, Tooltip, Legend, ArcElement, PointElement, LineElement, LineController)

export default function Analytics() {
  const { user }           = useAuth()
  const { business, setBusiness } = useBusiness()
  const [monthDate, setM]  = useState(new Date())
  const [movements, setMov]= useState([])
  const [onlineOrders, setOnlineOrders] = useState([])
  const [enquiries, setEnquiries] = useState([])
  const [serviceCalls, setServiceCalls] = useState([]) // customer payments (income source)
  const [priceMap, setPriceMap] = useState({})         // stock id/name -> cost basis = max(PP, LP)
  const [target, setTarget]= useState(business==='b2c'?1500000:3500000)
  const [anaShared, setShared] = useState(false)
  const isMgr = user.role === 'manager'
  const isB2C = business === 'b2c'

  useEffect(() => { loadTarget() }, [business, user.tenant_id])
  useEffect(() => { loadData() }, [business, monthDate])

  async function loadTarget() {
    const key = business==='b2c'?'b2c_monthly_target':'b2b_monthly_target'
    const { data } = await supabase.from('app_settings').select('value').eq('tenant_id', user.tenant_id).eq('key', key).single()
    setTarget(data ? Number(data.value) : (business==='b2c'?1500000:3500000))
    const { data: a } = await supabase.from('app_settings').select('value').eq('tenant_id', user.tenant_id).eq('key','analytics_shared').single()
    setShared(a?.value==='true')
  }

  async function loadData() {
    // Pull a 6-month window so the trend chart is real (not random)
    const windowStart = format(startOfMonth(subMonths(monthDate,5)),'yyyy-MM-dd')
    const monthStart  = format(startOfMonth(monthDate),'yyyy-MM-dd')
    const monthEnd    = format(endOfMonth(monthDate),'yyyy-MM-dd')+'T23:59:59'
    const [movRes, ordersRes, enquiriesRes, scRes, custRes, stockRes] = await Promise.all([
      supabase.from('stock_movements')
        .select('*').eq('business', business)
        .gte('created_at', windowStart).lte('created_at', monthEnd)
        .order('created_at',{ascending:false}),
      supabase.from('online_orders')
        .select('*').eq('business', business)
        .gte('created_at', windowStart).lte('created_at', monthEnd)
        .order('created_at',{ascending:false}),
      supabase.from('call_enquiries')
        .select('*')
        .gte('created_at', monthStart).lte('created_at', monthEnd)
        .order('created_at',{ascending:false}),
      supabase.from('service_calls')
        .select('id,customer_id,total_amount,received_amount,pending_amount,call_datetime')
        .gte('call_datetime', windowStart).lte('call_datetime', monthEnd)
        .order('call_datetime',{ascending:false}),
      supabase.from('customers').select('id,business_type'),
      supabase.from('stock').select('id,name,purchase_price').eq('business', business),
    ])

    // Cost basis per stock item = purchase price (PP)
    const pm = {}
    ;(stockRes.data||[]).forEach(s => {
      const c = Number(s.purchase_price)||0
      pm[s.id] = c
      if (s.name) pm[s.name.toLowerCase()] = c
    })
    setPriceMap(pm)

    // Keep only service calls whose customer belongs to the current business
    const custBiz = {}
    ;(custRes.data||[]).forEach(c => { custBiz[c.id] = c.business_type })
    setServiceCalls((scRes.data||[]).filter(sc => custBiz[sc.customer_id] === business))

    setMov(movRes.data||[])
    setOnlineOrders(ordersRes.data||[])
    setEnquiries(enquiriesRes.data||[])
  }

  async function toggleShare() {
    const newVal = (!anaShared).toString()
    await supabase.from('app_settings').update({ value: newVal }).eq('tenant_id', user.tenant_id).eq('key','analytics_shared')
    setShared(!anaShared)
    await logAction(user, 'settings', `Analytics sharing ${!anaShared?'enabled':'disabled'} for admin`)
  }

  async function saveTarget(val) {
    const key = business==='b2c'?'b2c_monthly_target':'b2b_monthly_target'
    await supabase.from('app_settings').update({ value: val.toString() }).eq('tenant_id', user.tenant_id).eq('key', key)
    setTarget(Number(val))
    await logAction(user, 'settings', `${business.toUpperCase()} monthly target updated to ${fmtM(Number(val))}`)
  }

  // Expense per unit = purchase price (PP)
  const cost = (m) => priceMap[m.stock_id] ?? priceMap[(m.stock_name||'').toLowerCase()] ?? 0
  const inMonth = (d) => { const x = new Date(d); return x >= startOfMonth(monthDate) && x <= endOfMonth(monthDate) }

  // Current-month slices
  const movMonth    = movements.filter(m => inMonth(m.created_at))
  const scMonth     = serviceCalls.filter(sc => inMonth(sc.call_datetime))
  const ordersMonth = onlineOrders.filter(o => inMonth(o.created_at))

  // INCOME — from actual customer purchases (service calls) + online orders
  const customerSales    = scMonth.reduce((a,sc)=>a+(Number(sc.total_amount)||0),0)    // total billed
  const customerReceived = scMonth.reduce((a,sc)=>a+(Number(sc.received_amount)||0),0)  // cash collected
  const customerPending  = scMonth.reduce((a,sc)=>a+(Number(sc.pending_amount)||0),0)
  const onlineRevenue    = ordersMonth.reduce((a,o)=>a+((o.quantity_ordered||0)*(o.order_price||0)),0)
  const totalIncome      = customerSales + onlineRevenue
  const totalReceived    = customerReceived + onlineRevenue

  // STOCK FLOW + EXPENSE (cost = max(PP, LP))
  const outMoves = movMonth.filter(m=>m.type==='use'||m.type==='dispatch')
  const inMoves  = movMonth.filter(m=>m.type==='receive')
  const unitsOut = outMoves.reduce((a,m)=>a+Math.abs(m.qty_change||0),0)
  const unitsIn  = inMoves.reduce((a,m)=>a+Math.abs(m.qty_change||0),0)
  const cogs       = outMoves.reduce((a,m)=>a+Math.abs(m.qty_change||0)*cost(m),0) // cost of items used/sold
  const stockSpend = inMoves.reduce((a,m)=>a+Math.abs(m.qty_change||0)*cost(m),0)  // money spent restocking
  const grossProfit = totalIncome - cogs
  const netProfit   = totalIncome - cogs

  const pct     = Math.min(100, Math.round(totalIncome/(target||1)*100))
  const barCol  = pct>=100?'#3B6D11':pct>=60?'#0B8284':'#E24B4A'

  // Spare purchase calculations
  const enquiriesWithSpares = enquiries.filter(e => e.spare_amount > 0)
  const totalSpareAmount = enquiriesWithSpares.reduce((a, e) => a + (e.spare_amount || 0), 0)
  const spareTypeMap = {}
  enquiriesWithSpares.forEach(e => {
    const spareType = e.spare_type || 'Not Specified'
    spareTypeMap[spareType] = (spareTypeMap[spareType] || 0) + (e.spare_amount || 0)
  })
  const spareTypeLabels = Object.keys(spareTypeMap)
  const spareTypeData = spareTypeLabels.map(k => spareTypeMap[k])

  // Last 6 months — REAL sales per month (customer + online)
  const months6 = Array.from({length:6},(_,i)=>subMonths(monthDate,5-i))
  const monthLabels = months6.map(m=>format(m,"MMM ''yy"))
  const monthlySales = months6.map(mm => {
    const s = startOfMonth(mm), e = endOfMonth(mm)
    const within = (d) => { const x=new Date(d); return x>=s && x<=e }
    const sc = serviceCalls.filter(x=>within(x.call_datetime)).reduce((a,x)=>a+(Number(x.total_amount)||0),0)
    const on = onlineOrders.filter(x=>within(x.created_at)).reduce((a,x)=>a+((x.quantity_ordered||0)*(x.order_price||0)),0)
    return sc + on
  })

  // Category doughnut (units out, current month)
  const catMap = {}
  outMoves.forEach(m=>{
    const cat = m.stock_name?.split(' ')[0] || 'Other'
    catMap[cat] = (catMap[cat]||0) + Math.abs(m.qty_change||0)
  })
  const catLabels = Object.keys(catMap)
  const catData   = catLabels.map(k=>catMap[k])
  const catColors = ['#0B8284','#059669','#854F0B','#534AB7','#993C1D','#3B6D11','#BA7517','#888780','#0C3032','#712B13']

  // Stock movement table (current month, expense = PP)
  const stockMap = {}
  movMonth.forEach(m => {
    if (!stockMap[m.stock_name]) stockMap[m.stock_name] = { name:m.stock_name, received:0, used:0, revenue:0, expense:0 }
    if (m.type==='receive') stockMap[m.stock_name].received += Math.abs(m.qty_change||0)
    if (m.type==='use'||m.type==='dispatch') {
      stockMap[m.stock_name].used += Math.abs(m.qty_change||0)
      stockMap[m.stock_name].revenue += Math.abs(m.qty_change||0)*(m.selling_price||0)
      stockMap[m.stock_name].expense += Math.abs(m.qty_change||0)*cost(m)
    }
  })
  const moveRows = Object.values(stockMap).sort((a,b)=>b.revenue-a.revenue)

  return (
    <div>
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-3">
          <h1 className="page-title mb-0">Analytics</h1>
          <div className="flex rounded-lg overflow-hidden border border-gray-200 text-xs">
            <button onClick={()=>setBusiness('b2c')}
              className={`px-3 py-1.5 font-medium ${isB2C?'bg-blue-500 text-white':'bg-white text-gray-500'}`}>B2C</button>
            <button onClick={()=>setBusiness('b2b')}
              className={`px-3 py-1.5 font-medium ${!isB2C?'bg-emerald-500 text-white':'bg-white text-gray-500'}`}>B2B</button>
          </div>
        </div>
        <div className="flex gap-2 items-center">
          <button className="btn btn-sm" onClick={()=>setM(m=>subMonths(m,1))}>← Prev</button>
          <span className="font-medium text-sm min-w-[100px] text-center">{format(monthDate,"MMM yyyy")}</span>
          <button className="btn btn-sm" onClick={()=>setM(m=>addMonths(m,1))}>Next →</button>
        </div>
      </div>

      {/* Manager: share toggle + edit target */}
      {isMgr && (
        <div className="card mb-4">
          <div className="flex items-center justify-between flex-wrap gap-3">
            <div className="flex items-center gap-3">
              <label className="relative w-10 h-5 cursor-pointer">
                <input type="checkbox" className="sr-only" checked={anaShared} onChange={toggleShare}/>
                <div className={`w-10 h-5 rounded-full transition-colors ${anaShared?'bg-green-500':'bg-gray-300'}`}/>
                <div className={`absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform ${anaShared?'translate-x-5':'translate-x-0.5'}`}/>
              </label>
              <span className="text-xs">Share analytics with admin — <strong>{anaShared?'ON':'OFF'}</strong></span>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-xs text-gray-500">{business.toUpperCase()} monthly target:</span>
              <input type="number" className="input w-32 text-xs" defaultValue={target}
                onBlur={e=>saveTarget(e.target.value)} onKeyDown={e=>e.key==='Enter'&&saveTarget(e.target.value)}/>
            </div>
          </div>
        </div>
      )}

      {/* Target progress */}
      <div className="card mb-4">
        <div className="section-title">{business.toUpperCase()} Monthly target — {fmtM(target)}</div>
        <div className="flex items-center gap-3 mb-2">
          <div className="flex-1 h-3 bg-gray-100 rounded-full overflow-hidden">
            <div className="h-3 rounded-full transition-all" style={{width:pct+'%',background:barCol}}/>
          </div>
          <span className="font-medium text-sm">{fmtM(totalIncome)}</span>
          <span className={`badge ${pct>=100?'badge-ok':pct>=60?'badge-blue':'badge-danger'}`}>{pct}%</span>
        </div>
        <div className="text-xs text-gray-500">{pct>=100?'Target achieved!':'Remaining: '+fmtM(Math.max(0, target-totalIncome))}</div>
      </div>

      {/* Metric cards — income, cash, cost, profit */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 mb-3">
        {[
          { l:'Total Sales (Income) ₹', v:fmtM(totalIncome), c:'text-green-700', bg:'bg-green-50' },
          { l:'Cash Received ₹', v:fmtM(totalReceived), c:'text-blue-700', bg:'bg-blue-50' },
          { l:'Pending to Collect ₹', v:fmtM(customerPending), c:'text-amber-700', bg:'bg-amber-50' },
          { l:'Stock Cost / COGS ₹', v:fmtM(cogs), c:'text-red-700', bg:'bg-red-50' },
          { l:'Net Profit ₹', v:fmtM(netProfit), c:(netProfit>=0?'text-emerald-700':'text-red-700'), bg:(netProfit>=0?'bg-emerald-50':'bg-red-50') },
          { l:'Stock Purchase Spend ₹', v:fmtM(stockSpend), c:'text-purple-700', bg:'bg-purple-50' },
        ].map(m=>(
          <div key={m.l} className={`${m.bg} rounded-xl p-3`}>
            <div className="text-xs text-gray-500 mb-1">{m.l}</div>
            <div className={`text-lg sm:text-xl font-medium ${m.c}`}>{m.v}</div>
          </div>
        ))}
      </div>

      {/* Stock flow + profit summary */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
        <div className="bg-gray-50 rounded-xl p-3"><div className="text-xs text-gray-500 mb-1">Stock In (units)</div><div className="text-lg sm:text-xl font-medium text-green-700">+{unitsIn}</div></div>
        <div className="bg-gray-50 rounded-xl p-3"><div className="text-xs text-gray-500 mb-1">Stock Out (units)</div><div className="text-lg sm:text-xl font-medium text-amber-700">-{unitsOut}</div></div>
        <div className="bg-gray-50 rounded-xl p-3"><div className="text-xs text-gray-500 mb-1">Gross Profit ₹</div><div className="text-lg sm:text-xl font-medium" style={{color:grossProfit>=0?'#059669':'#DC2626'}}>{fmtM(grossProfit)}</div></div>
        <div className="bg-gray-50 rounded-xl p-3"><div className="text-xs text-gray-500 mb-1">Online Revenue ₹</div><div className="text-lg sm:text-xl font-medium text-purple-700">{fmtM(onlineRevenue)}</div></div>
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-2 sm:gap-4 mb-4 overflow-x-auto">
        <div className="card">
          <div className="section-title">Sales vs target — 6 months</div>
          <div className="flex gap-4 text-xs text-gray-500 mb-2">
            <span className="flex items-center gap-1"><span className="w-3 h-3 rounded-sm inline-block" style={{background:isB2C?'#0B8284':'#059669'}}/> Sales</span>
            <span className="flex items-center gap-1"><span className="w-3 h-3 rounded-sm inline-block bg-red-400"/> Target</span>
          </div>
          <div style={{position:'relative',height:180}}>
            <Bar data={{
              labels: monthLabels,
              datasets:[
                { label:'Sales', data: monthlySales,
                  backgroundColor: isB2C?'rgba(24,95,165,0.7)':'rgba(5,150,105,0.7)', borderRadius:4 },
                { label:'Target', data: monthLabels.map(()=>target),
                  type:'line', borderColor:'#EF4444', borderDash:[5,4], borderWidth:2, pointRadius:0, fill:false },
              ]
            }} options={{ responsive:true,maintainAspectRatio:false,plugins:{legend:{display:false}},scales:{x:{grid:{display:false},ticks:{font:{size:9}}},y:{ticks:{callback:v=>'₹'+Math.round(v/100000)+'L',font:{size:9}},grid:{color:'rgba(0,0,0,0.04)'}}}}}/>
          </div>
        </div>
        <div className="card">
          <div className="section-title">Stock movement by category</div>
          <div className="flex flex-wrap gap-2 text-xs text-gray-500 mb-2">
            {catLabels.slice(0,5).map((l,i)=>(
              <span key={l} className="flex items-center gap-1"><span className="w-3 h-3 rounded-sm inline-block" style={{background:catColors[i%catColors.length]}}/>{l}</span>
            ))}
          </div>
          <div style={{position:'relative',height:180}}>
            {catData.length > 0 ? (
              <Doughnut data={{ labels:catLabels, datasets:[{ data:catData, backgroundColor:catColors, borderWidth:0, hoverOffset:4 }]}}
                options={{ responsive:true,maintainAspectRatio:false,cutout:'55%',plugins:{legend:{display:false}}}}/>
            ) : <p className="text-xs text-gray-400 text-center pt-8">No movement data this month</p>}
          </div>
        </div>
      </div>

      {/* Stock movement table */}
      <div className="card">
        <div className="section-title">Stock movement — {format(monthDate,"MMMM yyyy")} · {business.toUpperCase()}</div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead><tr>
              <th className="th">Item</th><th className="th">+Received</th><th className="th">-Used/Sold</th>
              <th className="th">Revenue ₹</th><th className="th">Cost (PP) ₹</th><th className="th">Profit ₹</th>
            </tr></thead>
            <tbody>
              {moveRows.map((r,i)=>(
                <tr key={i} className="hover:bg-gray-50">
                  <td className="td font-medium">{r.name}</td>
                  <td className="td text-green-700 font-medium">+{r.received}</td>
                  <td className="td text-amber-700 font-medium">-{r.used}</td>
                  <td className="td font-medium text-blue-700">{fmtM(r.revenue)}</td>
                  <td className="td font-medium text-red-700">{fmtM(r.expense)}</td>
                  <td className="td font-medium" style={{color:(r.revenue-r.expense)>=0?'#059669':'#DC2626'}}>{fmtM(r.revenue-r.expense)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {moveRows.length===0 && <p className="text-xs text-gray-400 text-center py-6">No movement data this month</p>}
        </div>
      </div>

      {/* Online Sales Analytics */}
      {onlineOrders.length > 0 && (
        <div className="card mt-4">
          <div className="section-title">Online Sales — {format(monthDate,"MMMM yyyy")} · {business.toUpperCase()}</div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-4">
            <div className="bg-blue-50 rounded-lg p-3">
              <div className="text-xs text-gray-500 mb-1">Total Orders</div>
              <div className="text-xl font-bold text-blue-600">{onlineOrders.length}</div>
            </div>
            <div className="bg-purple-50 rounded-lg p-3">
              <div className="text-xs text-gray-500 mb-1">Total Units Sold</div>
              <div className="text-xl font-bold text-purple-600">{onlineOrders.reduce((a,o)=>a+o.quantity_ordered,0)}</div>
            </div>
            <div className="bg-green-50 rounded-lg p-3">
              <div className="text-xs text-gray-500 mb-1">Online Revenue</div>
              <div className="text-xl font-bold text-green-600">{fmtM(onlineOrders.reduce((a,o)=>a+(o.quantity_ordered*o.order_price),0))}</div>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead><tr>
                <th className="th">Order #</th><th className="th">Item</th><th className="th">Qty</th>
                <th className="th">Price</th><th className="th">Total ₹</th><th className="th">Platform</th><th className="th">Date</th>
              </tr></thead>
              <tbody>
                {onlineOrders.slice(0,10).map((o,i)=>(
                  <tr key={i} className="hover:bg-gray-50">
                    <td className="td font-medium">{o.order_number}</td>
                    <td className="td">{o.stock_name}</td>
                    <td className="td"><span className="badge badge-blue">{o.quantity_ordered}</span></td>
                    <td className="td">{fmtM(o.order_price)}</td>
                    <td className="td font-medium text-blue-700">{fmtM(o.quantity_ordered*o.order_price)}</td>
                    <td className="td text-gray-500 text-xs">{o.platform}</td>
                    <td className="td text-gray-400 text-xs">{format(new Date(o.created_at),'dd MMM')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {onlineOrders.length > 10 && <p className="text-xs text-gray-500 text-center py-2">+{onlineOrders.length-10} more orders</p>}
          </div>
        </div>
      )}

      {/* Enquiry Analytics */}
      <div className="card mt-4">
        <div className="section-title">Enquiry Analytics — {format(monthDate,"MMMM yyyy")}</div>
        <div className="grid grid-cols-1 sm:grid-cols-6 gap-3 mb-4">
          <div className="bg-blue-50 rounded-lg p-3">
            <div className="text-xs text-gray-500 mb-1">Total Enquiries</div>
            <div className="text-xl font-bold text-blue-600">{enquiries.length}</div>
          </div>
          <div className="bg-orange-50 rounded-lg p-3">
            <div className="text-xs text-gray-500 mb-1">Pending</div>
            <div className="text-xl font-bold text-orange-600">{enquiries.filter(e=>e.status==='pending').length}</div>
          </div>
          <div className="bg-cyan-50 rounded-lg p-3">
            <div className="text-xs text-gray-500 mb-1">Assigned</div>
            <div className="text-xl font-bold text-cyan-600">{enquiries.filter(e=>e.status==='assigned').length}</div>
          </div>
          <div className="bg-sky-50 rounded-lg p-3">
            <div className="text-xs text-gray-500 mb-1">Follow-up</div>
            <div className="text-xl font-bold text-sky-600">{enquiries.filter(e=>e.status==='need_to_followup').length}</div>
          </div>
          <div className="bg-green-50 rounded-lg p-3">
            <div className="text-xs text-gray-500 mb-1">Completed</div>
            <div className="text-xl font-bold text-green-600">{enquiries.filter(e=>e.status==='completed').length}</div>
          </div>
          <div className="bg-red-50 rounded-lg p-3">
            <div className="text-xs text-gray-500 mb-1">Rejected</div>
            <div className="text-xl font-bold text-red-600">{enquiries.filter(e=>e.status==='rejected').length}</div>
          </div>
        </div>

        {/* Conversion Rate Chart */}
        {enquiries.length > 0 && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <div className="text-sm font-semibold mb-3">Conversion Rate</div>
              <div className="flex items-center gap-4">
                <div style={{maxWidth: '200px', height: '180px'}}>
                  <Doughnut
                    data={{
                      labels: ['Converted', 'Not Converted'],
                      datasets: [{
                        data: [
                          enquiries.filter(e=>e.status==='completed').length,
                          enquiries.filter(e=>e.status!=='completed').length
                        ],
                        backgroundColor: ['#10B981', '#E5E7EB'],
                        borderColor: '#fff',
                        borderWidth: 2
                      }]
                    }}
                    options={{
                      responsive: true,
                      maintainAspectRatio: false,
                      cutout: '60%',
                      plugins: { legend: { position: 'bottom' } }
                    }}
                  />
                </div>
                <div>
                  <div className="text-3xl font-bold text-green-600">
                    {enquiries.length > 0 ? Math.round((enquiries.filter(e=>e.status==='completed').length / enquiries.length) * 100) : 0}%
                  </div>
                  <div className="text-xs text-gray-500 mt-2">Conversion Rate</div>
                  <div className="text-xs text-gray-400 mt-3">
                    {enquiries.filter(e=>e.status==='completed').length} of {enquiries.length} enquiries converted
                  </div>
                </div>
              </div>
            </div>

            <div>
              <div className="text-sm font-semibold mb-3">Status Breakdown</div>
              <div style={{maxWidth: '250px', height: '180px'}}>
                <Doughnut
                  data={{
                    labels: ['Pending', 'Assigned', 'Follow-up', 'Completed', 'Rejected'],
                    datasets: [{
                      data: [
                        enquiries.filter(e=>e.status==='pending').length,
                        enquiries.filter(e=>e.status==='assigned').length,
                        enquiries.filter(e=>e.status==='need_to_followup').length,
                        enquiries.filter(e=>e.status==='completed').length,
                        enquiries.filter(e=>e.status==='rejected').length
                      ],
                      backgroundColor: ['#F59E0B', '#06B6D4', '#0EA5E9', '#10B981', '#EF4444'],
                      borderColor: '#fff',
                      borderWidth: 2
                    }]
                  }}
                  options={{
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: { legend: { position: 'bottom', labels: { padding: 10, font: { size: 11 } } } }
                  }}
                />
              </div>
            </div>
          </div>
        )}

        {enquiries.length === 0 && <p className="text-xs text-gray-400 text-center py-8">No enquiries this month</p>}
      </div>

      {/* Spare Purchase Analytics */}
      <div className="card mt-4">
        <div className="section-title">Spare Purchase Analytics — {format(monthDate,"MMMM yyyy")}</div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-4">
          <div className="bg-purple-50 rounded-lg p-3">
            <div className="text-xs text-gray-500 mb-1">Total Spare Amount</div>
            <div className="text-xl font-bold text-purple-600">₹{totalSpareAmount.toLocaleString()}</div>
          </div>
          <div className="bg-indigo-50 rounded-lg p-3">
            <div className="text-xs text-gray-500 mb-1">Enquiries with Spares</div>
            <div className="text-xl font-bold text-indigo-600">{enquiriesWithSpares.length}</div>
          </div>
          <div className="bg-violet-50 rounded-lg p-3">
            <div className="text-xs text-gray-500 mb-1">Avg per Enquiry</div>
            <div className="text-xl font-bold text-violet-600">₹{enquiriesWithSpares.length > 0 ? Math.round(totalSpareAmount / enquiriesWithSpares.length).toLocaleString() : 0}</div>
          </div>
        </div>

        {/* Spare Type Breakdown */}
        {enquiriesWithSpares.length > 0 && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <div className="text-sm font-semibold mb-3">Spare Type Breakdown</div>
              <div style={{maxWidth: '250px', height: '200px'}}>
                <Doughnut
                  data={{
                    labels: spareTypeLabels,
                    datasets: [{
                      data: spareTypeData,
                      backgroundColor: ['#8B5CF6', '#EC4899', '#F59E0B', '#3B82F6', '#10B981', '#EF4444', '#06B6D4', '#F97316'],
                      borderColor: '#fff',
                      borderWidth: 2
                    }]
                  }}
                  options={{
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: { legend: { position: 'bottom', labels: { padding: 10, font: { size: 10 } } } }
                  }}
                />
              </div>
            </div>

            <div>
              <div className="text-sm font-semibold mb-3">Spare Type Amount Details</div>
              <div className="space-y-2 max-h-60 overflow-y-auto">
                {spareTypeLabels.map((type, idx) => (
                  <div key={type} className="flex justify-between items-center p-2 bg-gray-50 rounded text-sm">
                    <div className="flex items-center gap-2">
                      <div className="w-3 h-3 rounded" style={{backgroundColor: ['#8B5CF6', '#EC4899', '#F59E0B', '#3B82F6', '#10B981', '#EF4444', '#06B6D4', '#F97316'][idx]}}></div>
                      <span className="font-medium">{type}</span>
                    </div>
                    <span className="text-gray-600 font-semibold">₹{spareTypeData[idx].toLocaleString()}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {enquiriesWithSpares.length === 0 && <p className="text-xs text-gray-400 text-center py-8">No spare purchases recorded this month</p>}
      </div>
    </div>
  )
}
