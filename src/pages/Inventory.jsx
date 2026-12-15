import { useEffect, useState, useRef } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { useBusiness } from '../context/BusinessContext'
import { fmt12, fmtM, logAction } from '../lib/utils'
import Modal, { ModalFooter } from '../components/Modal'

// Read an image file and return a small compressed JPEG data URL (kept tiny so it
// fits in the stock.image_url text column without a storage bucket).
function fileToCompressedDataUrl(file, maxDim = 320, quality = 0.6) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = reject
    reader.onload = e => {
      const img = new Image()
      img.onerror = reject
      img.onload = () => {
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height))
        const w = Math.max(1, Math.round(img.width * scale))
        const h = Math.max(1, Math.round(img.height * scale))
        const canvas = document.createElement('canvas')
        canvas.width = w; canvas.height = h
        canvas.getContext('2d').drawImage(img, 0, 0, w, h)
        resolve(canvas.toDataURL('image/jpeg', quality))
      }
      img.src = e.target.result
    }
    reader.readAsDataURL(file)
  })
}

export default function Inventory() {
  const { user }          = useAuth()
  const { business, setBusiness, inventoryLocation, setInventoryLocation } = useBusiness()
  const [items, setItems] = useState([])
  const [search, setSearch]   = useState('')
  const [catFilter, setCatFilter] = useState('all')
  const [statusFilter, setStatus] = useState('all')
  const [addModal, setAddModal] = useState(false)
  const [receiveModal, setReceive] = useState(null)
  const [useModal, setUseModal] = useState(null)
  const [reduceCustomerModal, setReduceCustomer] = useState(null)
  const [editingCell, setEditingCell] = useState(null) // {id, field}
  const cellRef = useRef(null)
  const isMgr   = user.role === 'manager'
  const isAdmin = user.role === 'admin'
  const [form, setForm] = useState({ name:'', category:'', qty:0, min_qty:5, landing_price:0, purchase_price:0, selling_price:0, notes:'', image_url:'' })
  const [customCategory, setCustomCategory] = useState('')
  const [rcvQty, setRcvQty] = useState(1)
  const [rcvNote, setRcvNote] = useState('')
  const [useQty, setUseQty] = useState(1)
  const [useNote, setUseNote] = useState('')
  const [custQty, setCustQty] = useState(1)
  const [custName, setCustName] = useState('')
  const [custNote, setCustNote] = useState('')
  const [editItemModal, setEditItemModal] = useState(null)
  const [editForm, setEditForm] = useState(null)

  useEffect(() => { load() }, [business, inventoryLocation])

  async function load() {
    // Query items for current business and location
    const { data } = await supabase.from('stock').select('*').eq('business', business).eq('branch', inventoryLocation).order('selling_price', { ascending: false })
    if (data) {
      data.sort((a, b) => b.qty - a.qty)
      setItems(data)
    } else {
      setItems([])
    }
  }

  const categories = [...new Set(items.map(i=>i.category))].sort()
  const canEdit = user.role === 'admin' || user.role === 'manager'

  const filtered = items.filter(s => {
    const matchSearch = s.name.toLowerCase().includes(search.toLowerCase())
    const matchCat    = catFilter==='all' || s.category===catFilter
    const matchStatus = statusFilter==='all'
      || (statusFilter==='ok' && s.qty>s.min_qty)
      || (statusFilter==='low' && s.qty>0 && s.qty<=s.min_qty)
      || (statusFilter==='out' && s.qty===0)
    return matchSearch && matchCat && matchStatus
  })

  // Inline cell save — one field at a time
  async function saveCell(id, field, value) {
    const item = items.find(x=>x.id===id)
    if (!item) return
    const oldVal = item[field]
    if (String(oldVal) === String(value)) { setEditingCell(null); return }
    const upd = { [field]: field.includes('price')||field==='qty'||field==='min_qty' ? Number(value) : value, last_updated_by: user.name, last_updated_at: new Date().toISOString() }
    await supabase.from('stock').update(upd).eq('id', id)
    await logAction(user, 'stock', `${item.name} [${business.toUpperCase()}] — ${field} changed: ${oldVal} → ${value}`, inventoryLocation)
    setEditingCell(null)
    load()
  }

  async function addItem() {
    const finalCategory = form.category === 'Other' ? customCategory : form.category
    const locationLabel = inventoryLocation === 'head_office' ? 'HEAD OFFICE' : 'BRANCH 1'
    const row = { ...form, category: finalCategory, business, branch: inventoryLocation, last_updated_by: user.name, last_updated_at: new Date().toISOString() }
    // If the image_url column hasn't been added yet, retry without it so adding still works
    let { error } = await supabase.from('stock').insert(row)
    if (error && /image_url|column/i.test(error.message || '')) {
      const { image_url, ...noImg } = row
      ;({ error } = await supabase.from('stock').insert(noImg))
    }
    if (error) { alert('Could not add item: ' + error.message); return }
    await logAction(user, 'stock', `New item added [${business.toUpperCase()}] [${locationLabel}]: ${form.name}`, inventoryLocation)
    setAddModal(false); setForm({ name:'', category:'', qty:0, min_qty:5, landing_price:0, purchase_price:0, selling_price:0, notes:'', image_url:'' }); setCustomCategory(''); load()
  }

  async function deleteItem(id, name) {
    if (!confirm(`Delete "${name}"? This cannot be undone.`)) return
    await supabase.from('stock').delete().eq('id', id)
    await logAction(user, 'stock', `Item deleted [${business.toUpperCase()}]: ${name}`, inventoryLocation)
    load()
  }

  async function receiveStock() {
    if (!receiveModal) return
    const item = items.find(x=>x.id===receiveModal.id)
    const before = item.qty, after = before + Number(rcvQty)
    const locationLabel = inventoryLocation === 'head_office' ? 'HEAD OFFICE' : 'BRANCH 1'
    await supabase.from('stock').update({ qty: after, last_updated_by: user.name, last_updated_at: new Date().toISOString() }).eq('id', receiveModal.id)
    await supabase.from('stock_movements').insert({ stock_id: receiveModal.id, stock_name: item.name, business, branch: inventoryLocation, type:'receive', qty_change: Number(rcvQty), qty_before: before, qty_after: after, selling_price: item.selling_price, note: rcvNote, by_name: user.name, by_role: user.role })
    await logAction(user, 'stock', `Received +${rcvQty} units of ${item.name} [${business.toUpperCase()}] [${locationLabel}]${rcvNote ? ' — '+rcvNote : ''}`, inventoryLocation)
    setReceive(null); setRcvQty(1); setRcvNote(''); load()
  }

  async function useStock() {
    if (!useModal) return
    const item = items.find(x=>x.id===useModal.id)
    if (item.qty < Number(useQty)) { alert('Not enough stock'); return }
    const before = item.qty, after = before - Number(useQty)
    const locationLabel = inventoryLocation === 'head_office' ? 'HEAD OFFICE' : 'BRANCH 1'
    await supabase.from('stock').update({ qty: after, last_updated_by: user.name, last_updated_at: new Date().toISOString() }).eq('id', useModal.id)
    await supabase.from('stock_movements').insert({ stock_id: useModal.id, stock_name: item.name, business, branch: inventoryLocation, type:'use', qty_change: -Number(useQty), qty_before: before, qty_after: after, selling_price: item.selling_price, note: useNote, by_name: user.name, by_role: user.role })
    await logAction(user, 'stock', `Used ${useQty} units of ${item.name} [${business.toUpperCase()}] [${locationLabel}]${useNote ? ' — '+useNote : ''}`, inventoryLocation)
    setUseModal(null); setUseQty(1); setUseNote(''); load()
  }

  async function reduceStockForCustomer() {
    if (!reduceCustomerModal || !custName) {
      alert('Please enter customer name')
      return
    }
    const item = items.find(x=>x.id===reduceCustomerModal.id)
    if (!item) return
    if (item.qty < Number(custQty)) { alert('Not enough stock'); return }
    const before = item.qty, after = before - Number(custQty)
    const locationLabel = inventoryLocation === 'head_office' ? 'HEAD OFFICE' : 'BRANCH 1'
    const note = `Sold to customer: ${custName}${custNote ? ' - ' + custNote : ''}`
    
    await supabase.from('stock').update({ qty: after, last_updated_by: user.name, last_updated_at: new Date().toISOString() }).eq('id', reduceCustomerModal.id)
    await supabase.from('stock_movements').insert({ stock_id: reduceCustomerModal.id, stock_name: item.name, business, branch: inventoryLocation, type:'dispatch', qty_change: -Number(custQty), qty_before: before, qty_after: after, selling_price: item.selling_price, note: note, by_name: user.name, by_role: user.role })
    await logAction(user, 'stock', `Reduced ${custQty} units of ${item.name} for customer "${custName}" [${business.toUpperCase()}] [${locationLabel}]${custNote ? ' — '+custNote : ''}`, inventoryLocation)
    setReduceCustomer(null); setCustQty(1); setCustName(''); setCustNote(''); load()
  }

  function openEdit(item) {
    setEditForm({ ...item })
    setEditItemModal(item)
  }

  async function saveEditItem() {
    if (!editItemModal || !editForm) return
    const upd = {
      name: editForm.name,
      category: editForm.category,
      qty: Number(editForm.qty) || 0,
      min_qty: Number(editForm.min_qty) || 0,
      landing_price: Number(editForm.landing_price) || 0,
      purchase_price: Number(editForm.purchase_price) || 0,
      selling_price: Number(editForm.selling_price) || 0,
      notes: editForm.notes || '',
      image_url: editForm.image_url || '',
      last_updated_by: user.name,
      last_updated_at: new Date().toISOString(),
    }
    let { error } = await supabase.from('stock').update(upd).eq('id', editItemModal.id)
    if (error && /image_url|column/i.test(error.message || '')) {
      const { image_url, ...noImg } = upd
      ;({ error } = await supabase.from('stock').update(noImg).eq('id', editItemModal.id))
    }
    if (error) { alert('Could not save: ' + error.message); return }
    await logAction(user, 'stock', `${editForm.name} edited [${business.toUpperCase()}]`, inventoryLocation)
    setEditItemModal(null); setEditForm(null); load()
  }

  const isB2C = business === 'b2c'
  const isHeadOffice = inventoryLocation === 'head_office'
  const componentCategories = ['Cabinet', 'Filter', 'Pump & Electrical','Fully Automatic Water Level Controller', 'Fittings & Accessories', 'Other']

  function EditableCell({ item, field, type='text', canEdit }) {
    const isEditing = editingCell?.id===item.id && editingCell?.field===field
    const val = item[field] ?? ''
    
    // Category field: show as dropdown
    if (field === 'category') {
      if (!canEdit) return <span>{val||'—'}</span>
      if (isEditing) {
        return (
          <select
            ref={cellRef}
            className="input-inline"
            defaultValue={val}
            autoFocus
            onBlur={e => saveCell(item.id, field, e.target.value)}
            onKeyDown={e => {
              if (e.key==='Enter') saveCell(item.id, field, e.target.value)
              if (e.key==='Escape') setEditingCell(null)
            }}
          >
            <option value="">Select category</option>
            {componentCategories.map(cat => <option key={cat} value={cat}>{cat}</option>)}
          </select>
        )
      }
      return (
        <span className="cursor-pointer hover:bg-blue-50 hover:text-blue-700 rounded px-1 transition-colors"
          onClick={() => setEditingCell({id:item.id, field})}
          title="Click to edit">
          {val||<span className="text-gray-300">—</span>}
        </span>
      )
    }
    
    if (!canEdit) return <span>{type==='number'&&field.includes('price')?fmtM(val):val||'—'}</span>
    if (isEditing) {
      return (
        <input
          ref={cellRef}
          className="input-inline"
          type={type}
          defaultValue={val}
          autoFocus
          onBlur={e => saveCell(item.id, field, e.target.value)}
          onKeyDown={e => {
            if (e.key==='Enter') saveCell(item.id, field, e.target.value)
            if (e.key==='Escape') setEditingCell(null)
          }}
        />
      )
    }
    return (
      <span className="cursor-pointer hover:bg-blue-50 hover:text-blue-700 rounded px-1 transition-colors"
        onClick={() => setEditingCell({id:item.id, field})}
        title="Click to edit">
        {type==='number'&&field.includes('price') ? fmtM(val) : val||<span className="text-gray-300">—</span>}
      </span>
    )
  }

  return (
    <div>
      {/* Inventory Location + B2C / B2B switcher */}
      <div className="flex flex-col sm:flex-row sm:items-center gap-3 mb-4">
        <h1 className="page-title mb-0">Service Stock</h1>
        <div className="flex flex-wrap gap-2">
          <div className="flex rounded-lg overflow-hidden border border-gray-200 text-xs sm:text-xs flex-1 sm:flex-none">
            <button onClick={()=>setInventoryLocation('head_office')}
              className={`flex-1 px-3 sm:px-4 py-2 sm:py-1.5 font-medium transition-colors ${isHeadOffice?'bg-purple-500 text-white':'bg-white text-gray-500 hover:bg-gray-50'}`}>
              📦 Head Office
            </button>
            <button onClick={()=>setInventoryLocation('branch_1')}
              className={`flex-1 px-3 sm:px-4 py-2 sm:py-1.5 font-medium transition-colors ${!isHeadOffice?'bg-green-500 text-white':'bg-white text-gray-500 hover:bg-gray-50'}`}>
              🏢 Branch 1
            </button>
          </div>
          <div className="flex rounded-lg overflow-hidden border border-gray-200 text-xs flex-1 sm:flex-none">
            <button onClick={()=>setBusiness('b2c')}
              className={`flex-1 px-3 sm:px-4 py-2 sm:py-1.5 font-medium transition-colors ${isB2C?'bg-blue-500 text-white':'bg-white text-gray-500 hover:bg-gray-50'}`}>
              B2C — RO Parts
            </button>
            <button onClick={()=>setBusiness('b2b')}
              className={`flex-1 px-3 sm:px-4 py-2 sm:py-1.5 font-medium transition-colors ${!isB2C?'bg-emerald-500 text-white':'bg-white text-gray-500 hover:bg-gray-50'}`}>
              B2B — Commercial
            </button>
          </div>
        </div>
      </div>

      {/* Stats bar */}
      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2 sm:gap-3 mb-4">
        {[
          { l:'Total items', v:items.length, c:'text-gray-800', bg:'bg-gray-50' },
          { l:'Low stock',   v:items.filter(s=>s.qty>0&&s.qty<=s.min_qty).length, c:'text-amber-700', bg:'bg-amber-50' },
          { l:'Out of stock',v:items.filter(s=>s.qty===0).length, c:'text-red-600', bg:'bg-red-50' },
          { l:'Stock value', v:isMgr?fmtM(items.reduce((a,s)=>a+s.qty*s.selling_price,0)):'—', c:isB2C?'text-blue-600':'text-emerald-600', bg:isB2C?'bg-blue-50':'bg-emerald-50' },
        ].map(m=>(
          <div key={m.l} className={`${m.bg} rounded-xl p-3`}>
            <div className="text-xs text-gray-500 mb-1">{m.l}</div>
            <div className={`text-xl font-medium ${m.c}`}>{m.v}</div>
          </div>
        ))}
      </div>

      {/* Toolbar - Responsive */}
      <div className="flex flex-col sm:flex-row gap-2 mb-3">
        <input className="input flex-1 text-sm" placeholder="Search items…" value={search} onChange={e=>setSearch(e.target.value)}/>
        <select className="input flex-1 sm:flex-auto sm:w-32 text-sm" value={catFilter} onChange={e=>setCatFilter(e.target.value)}>
          <option value="all">All categories</option>
          {categories.map(c=><option key={c} value={c}>{c}</option>)}
        </select>
        <select className="input flex-1 sm:flex-auto sm:w-32 text-sm" value={statusFilter} onChange={e=>setStatus(e.target.value)}>
          <option value="all">All status</option>
          <option value="ok">OK</option>
          <option value="low">Low</option>
          <option value="out">Out of stock</option>
        </select>
        <div className="sm:ml-auto flex gap-2 w-full sm:w-auto">
          {canEdit && <button className="btn-primary btn-sm rounded-lg flex-1 sm:flex-none py-2" onClick={()=>setAddModal(true)}>+ Add item</button>}
          <span className="text-xs text-gray-400 self-center hidden sm:inline">{canEdit ? 'Click any cell to edit' : 'View only'}</span>
        </div>
      </div>
      <p className="text-xs text-gray-400 mb-3 sm:mb-0 hidden md:block">Click any cell (desktop) to edit</p>

      {/* Desktop Table */}
      <div className="hidden md:block bg-white border border-gray-100 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className={isB2C?'bg-blue-50':'bg-emerald-50'}>
                <th className="th">#</th>
                <th className="th">Item name</th>
                <th className="th">Category</th>
                <th className="th">Image</th>
                <th className="th">Qty</th>
                <th className="th">Min qty</th>
                {/* PP SP: for manager and admin */}
                {canEdit && <><th className="th text-green-700">PP ₹</th><th className="th text-blue-700">SP ₹</th></>}
                <th className="th">Status</th>
                <th className="th">Notes</th>
                <th className="th">Last updated</th>
                <th className="th">Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((s,i)=>{
                const st = s.qty===0?'danger':s.qty<=s.min_qty?'warn':'ok'
                const lbl = s.qty===0?'Out of stock':s.qty<=s.min_qty?'Low':'OK'
                const pct = s.qty===0?0:Math.min(100,Math.round(s.qty/Math.max(s.qty,s.min_qty*3)*100))
                const bc  = s.qty===0?'#EF4444':s.qty<=s.min_qty?'#F59E0B':'#16A34A'
                return (
                  <tr key={s.id} className="hover:bg-gray-50">
                    <td className="td text-gray-400">{i+1}</td>
                    <td className="td font-medium min-w-[130px]">
                      <EditableCell item={s} field="name" canEdit={canEdit}/>
                    </td>
                    <td className="td min-w-[100px]">
                      <EditableCell item={s} field="category" canEdit={canEdit}/>
                    </td>
                    <td className="td">
                      {s.image_url ? (
                        <img src={s.image_url} alt={s.name}
                          onClick={()=>canEdit && openEdit(s)}
                          title={canEdit ? 'Click to view / change image' : ''}
                          className={`w-10 h-10 object-cover rounded border ${canEdit ? 'cursor-pointer hover:ring-2 hover:ring-blue-300' : ''}`} />
                      ) : canEdit ? (
                        <button onClick={()=>openEdit(s)} className="w-10 h-10 rounded border border-dashed border-gray-300 text-gray-400 text-lg hover:bg-gray-50" title="Add image">＋</button>
                      ) : (
                        <span className="text-gray-300 text-xs">—</span>
                      )}
                    </td>
                    <td className="td text-center font-medium">
                      <EditableCell item={s} field="qty" type="number" canEdit={canEdit}/>
                    </td>
                    <td className="td text-center">
                      <EditableCell item={s} field="min_qty" type="number" canEdit={canEdit}/>
                    </td>
                    {/* PP SP — manager and admin */}
                    {canEdit && (
                      <>
                        <td className="td text-green-700 font-medium">
                          <EditableCell item={s} field="purchase_price" type="number" canEdit={true}/>
                        </td>
                        <td className="td text-blue-700 font-medium">
                          <EditableCell item={s} field="selling_price" type="number" canEdit={true}/>
                        </td>
                      </>
                    )}
                    <td className="td">
                      <div className="flex items-center gap-1.5">
                        <span className={`badge badge-${st}`}>{lbl}</span>
                        <div className="w-10 h-1.5 bg-gray-100 rounded-full overflow-hidden hidden md:block">
                          <div className="h-1.5 rounded-full" style={{width:pct+'%',background:bc}}/>
                        </div>
                      </div>
                    </td>
                    <td className="td min-w-[120px]">
                      <EditableCell item={s} field="notes" canEdit={canEdit}/>
                    </td>
                    <td className="td text-gray-400 whitespace-nowrap">
                      <div>{s.last_updated_by||'—'}</div>
                      <div style={{fontSize:'10px'}}>{fmt12(s.last_updated_at)}</div>
                    </td>
                    <td className="td whitespace-nowrap">
                      <div className="flex gap-1">
                        {canEdit && <button className="btn btn-sm" onClick={()=>setReceive({id:s.id,name:s.name})}>+Recv</button>}
                        {canEdit && <button className="btn btn-sm text-red-500 border-red-200" onClick={()=>deleteItem(s.id,s.name)}>Del</button>}
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        {filtered.length===0 && <p className="text-xs text-gray-400 text-center py-8">No items found</p>}
      </div>

      {/* Mobile Card View */}
      <div className="md:hidden space-y-3">
        {filtered.length===0 ? (
          <p className="text-sm text-gray-400 text-center py-8 bg-white rounded-lg">No items found</p>
        ) : (
          filtered.map((s,i)=>{
            const lbl = s.qty===0?'Out of stock':s.qty<=s.min_qty?'Low':'OK'
            const badgeColor = s.qty===0?'bg-red-100 text-red-700':s.qty<=s.min_qty?'bg-amber-100 text-amber-700':'bg-green-100 text-green-700'
            return(
              <div key={s.id} className={`${isB2C?'bg-blue-50':'bg-emerald-50'} rounded-xl p-4 border ${isB2C?'border-blue-200':'border-emerald-200'}`}>
                {/* Item name + status */}
                <div className="flex items-start justify-between gap-2 mb-3">
                  <div className="flex items-start gap-3 min-w-0">
                    {s.image_url && <img src={s.image_url} alt={s.name} className="w-12 h-12 object-cover rounded-lg border flex-shrink-0" />}
                    <div className="min-w-0">
                      <h3 className="font-semibold text-gray-900 text-base leading-tight break-words">{s.name}</h3>
                      <p className="text-sm text-gray-500 mt-0.5">{s.category||'—'}</p>
                    </div>
                  </div>
                  <span className={`text-xs font-semibold px-2.5 py-1 rounded-full ${badgeColor} whitespace-nowrap`}>{lbl}</span>
                </div>

                {/* Stock info */}
                <div className="grid grid-cols-3 gap-2 mb-3 pb-3 border-b border-gray-200 text-center">
                  <div>
                    <p className="text-xs text-gray-500">Qty</p>
                    <p className="font-bold text-gray-900 text-lg">{s.qty}</p>
                  </div>
                  <div>
                    <p className="text-xs text-gray-500">Min</p>
                    <p className="font-bold text-gray-900 text-lg">{s.min_qty}</p>
                  </div>
                  <div>
                    <p className="text-xs text-gray-500">Value</p>
                    <p className="font-bold text-gray-900 text-sm pt-2">{canEdit?fmtM(s.qty*s.selling_price):'—'}</p>
                  </div>
                </div>

                {/* Prices - Manager and Admin */}
                {canEdit && (
                  <div className="grid grid-cols-2 gap-2 mb-3 pb-3 border-b border-gray-200 text-center">
                    <div><p className="text-xs text-gray-500">PP ₹</p><p className="font-semibold text-green-600 text-sm">{fmtM(s.purchase_price)}</p></div>
                    <div><p className="text-xs text-gray-500">SP ₹</p><p className="font-semibold text-blue-600 text-sm">{fmtM(s.selling_price)}</p></div>
                  </div>
                )}

                {/* Notes */}
                {s.notes && <p className="text-sm text-gray-600 mb-3 italic">{s.notes}</p>}

                {/* Action buttons — large touch targets */}
                {canEdit ? (
                  <div className="grid grid-cols-2 gap-2">
                    <button className="text-sm bg-green-600 text-white rounded-lg py-2.5 font-medium active:scale-95 transition" onClick={()=>setReceive({id:s.id,name:s.name})}>+ Receive</button>
                    <button className="text-sm bg-white text-gray-700 border border-gray-300 rounded-lg py-2.5 font-medium active:scale-95 transition" onClick={()=>openEdit(s)}>✏️ Edit</button>
                    <button className="text-sm bg-red-50 text-red-700 border border-red-200 rounded-lg py-2.5 font-medium active:scale-95 transition col-span-2" onClick={()=>deleteItem(s.id, s.name)}>Delete</button>
                  </div>
                ) : (
                  <p className="text-xs text-gray-400">View only</p>
                )}
              </div>
            )
          })
        )}
      </div>

      {/* Add item modal — manager and admin */}
      {addModal && canEdit && (
        <Modal title={`Add new ${business.toUpperCase()} item [${isHeadOffice ? 'Head Office' : 'Branch 1'}]`} onClose={()=>{setAddModal(false); setForm({ name:'', category:'', qty:0, min_qty:5, landing_price:0, purchase_price:0, selling_price:0, notes:'', image_url:'' }); setCustomCategory('')}} size="lg">
          <div className="grid grid-cols-2 gap-3">
            <div className="col-span-2"><label className="label">Item name</label><input className="input" value={form.name} onChange={e=>setForm(f=>({...f,name:e.target.value}))}/></div>
            <div><label className="label">Category</label>
              <select className="input" value={form.category} onChange={e=>setForm(f=>({...f,category:e.target.value}))}>
                <option value="">Select category</option>
                {componentCategories.map(cat => <option key={cat} value={cat}>{cat}</option>)}
              </select>
            </div>
            {form.category === 'Other' && (
              <div><label className="label">Custom category name</label><input className="input" placeholder="Enter custom category" value={customCategory} onChange={e=>setCustomCategory(e.target.value)}/></div>
            )}
            <div><label className="label">Initial qty</label><input type="number" className="input" value={form.qty} onChange={e=>setForm(f=>({...f,qty:e.target.value}))}/></div>
            <div><label className="label">Min qty</label><input type="number" className="input" value={form.min_qty} onChange={e=>setForm(f=>({...f,min_qty:e.target.value}))}/></div>
            <div><label className="label">PP ₹ (purchase price)</label><input type="number" className="input" value={form.purchase_price} onChange={e=>setForm(f=>({...f,purchase_price:e.target.value}))}/></div>
            <div><label className="label">SP ₹ (selling price)</label><input type="number" className="input" value={form.selling_price} onChange={e=>setForm(f=>({...f,selling_price:e.target.value}))}/></div>
            <div className="col-span-2"><label className="label">Notes</label><input className="input" value={form.notes} onChange={e=>setForm(f=>({...f,notes:e.target.value}))}/></div>
            <div className="col-span-2">
              <label className="label">Product Image (optional)</label>
              <input type="file" accept="image/*" className="input" onChange={async e=>{
                const file = e.target.files?.[0]; if(!file) return
                try { const url = await fileToCompressedDataUrl(file); setForm(f=>({...f,image_url:url})) }
                catch { alert('Could not read that image.') }
              }}/>
              {form.image_url && (
                <div className="mt-2 flex items-center gap-3">
                  <img src={form.image_url} alt="preview" className="w-20 h-20 object-cover rounded-lg border"/>
                  <button type="button" className="text-xs text-red-500 hover:underline" onClick={()=>setForm(f=>({...f,image_url:''}))}>Remove</button>
                </div>
              )}
            </div>
          </div>
          <ModalFooter>
            <button className="btn" onClick={()=>setAddModal(false)}>Cancel</button>
            <button className={isB2C?'btn-primary rounded-lg px-4 py-1.5 text-sm':'btn-b2b rounded-lg px-4 py-1.5 text-sm'} onClick={addItem}>Add item</button>
          </ModalFooter>
        </Modal>
      )}

      {/* Receive stock */}
      {receiveModal && (
        <Modal title={`Receive stock: ${receiveModal.name}`} onClose={()=>setReceive(null)} size="sm">
          <div className="space-y-3">
            <div><label className="label">Quantity received</label><input type="number" className="input" min={1} value={rcvQty} onChange={e=>setRcvQty(e.target.value)}/></div>
            <div><label className="label">Note (optional)</label><input className="input" placeholder="Batch no, supplier…" value={rcvNote} onChange={e=>setRcvNote(e.target.value)}/></div>
            <div className="bg-blue-50 text-blue-700 text-xs p-2 rounded">Saved permanently in Updates log</div>
          </div>
          <ModalFooter>
            <button className="btn" onClick={()=>setReceive(null)}>Cancel</button>
            <button className="btn-primary rounded-lg px-4 py-1.5 text-sm" onClick={receiveStock}>Confirm receive</button>
          </ModalFooter>
        </Modal>
      )}

      {/* Use stock */}
      {useModal && (
        <Modal title={`Record use: ${useModal.name}`} onClose={()=>setUseModal(null)} size="sm">
          <div className="space-y-3">
            <div><label className="label">Quantity used</label><input type="number" className="input" min={1} value={useQty} onChange={e=>setUseQty(e.target.value)}/></div>
            <div><label className="label">Note (optional)</label><input className="input" placeholder="Customer, job ref…" value={useNote} onChange={e=>setUseNote(e.target.value)}/></div>
            <div className="bg-amber-50 text-amber-700 text-xs p-2 rounded">Saved permanently in Updates log</div>
          </div>
          <ModalFooter>
            <button className="btn" onClick={()=>setUseModal(null)}>Cancel</button>
            <button className="btn-primary rounded-lg px-4 py-1.5 text-sm" onClick={useStock}>Confirm use</button>
          </ModalFooter>
        </Modal>
      )}

      {/* Reduce stock for customer */}
      {reduceCustomerModal && (
        <Modal title={`Reduce stock for customer: ${reduceCustomerModal.name}`} onClose={()=>setReduceCustomer(null)} size="sm">
          <div className="space-y-3">
            <div><label className="label font-medium">Customer Name *</label><input className="input" placeholder="Customer name" value={custName} onChange={e=>setCustName(e.target.value)} autoFocus/></div>
            <div><label className="label">Quantity to reduce</label><input type="number" className="input" min={1} value={custQty} onChange={e=>setCustQty(e.target.value)}/></div>
            <div><label className="label">Note (optional)</label><input className="input" placeholder="Invoice ref, order details…" value={custNote} onChange={e=>setCustNote(e.target.value)}/></div>
            <div className="bg-blue-50 text-blue-700 text-xs p-2 rounded">✓ Stock will be reduced and logged as dispatch/customer purchase</div>
          </div>
          <ModalFooter>
            <button className="btn" onClick={()=>setReduceCustomer(null)}>Cancel</button>
            <button className="btn-primary rounded-lg px-4 py-1.5 text-sm" onClick={reduceStockForCustomer}>Confirm reduction</button>
          </ModalFooter>
        </Modal>
      )}

      {/* Edit item modal (works on mobile + desktop) */}
      {editItemModal && editForm && canEdit && (
        <Modal title={`Edit: ${editItemModal.name}`} onClose={()=>{setEditItemModal(null); setEditForm(null)}} size="lg">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="sm:col-span-2"><label className="label">Item name</label><input className="input" value={editForm.name} onChange={e=>setEditForm(f=>({...f,name:e.target.value}))}/></div>
            <div><label className="label">Category</label>
              <select className="input" value={editForm.category||''} onChange={e=>setEditForm(f=>({...f,category:e.target.value}))}>
                <option value="">Select category</option>
                {componentCategories.map(cat => <option key={cat} value={cat}>{cat}</option>)}
                {editForm.category && !componentCategories.includes(editForm.category) && <option value={editForm.category}>{editForm.category}</option>}
              </select>
            </div>
            <div><label className="label">Qty</label><input type="number" className="input" value={editForm.qty} onChange={e=>setEditForm(f=>({...f,qty:e.target.value}))}/></div>
            <div><label className="label">Min qty</label><input type="number" className="input" value={editForm.min_qty} onChange={e=>setEditForm(f=>({...f,min_qty:e.target.value}))}/></div>
            <div><label className="label">PP ₹ (purchase price)</label><input type="number" className="input" value={editForm.purchase_price} onChange={e=>setEditForm(f=>({...f,purchase_price:e.target.value}))}/></div>
            <div><label className="label">SP ₹ (selling price)</label><input type="number" className="input" value={editForm.selling_price} onChange={e=>setEditForm(f=>({...f,selling_price:e.target.value}))}/></div>
            <div className="sm:col-span-2"><label className="label">Notes</label><input className="input" value={editForm.notes||''} onChange={e=>setEditForm(f=>({...f,notes:e.target.value}))}/></div>
            <div className="sm:col-span-2">
              <label className="label">Product Image (optional)</label>
              {editForm.image_url && (
                <div className="mb-2 flex items-center gap-3">
                  <img src={editForm.image_url} alt="current" className="w-24 h-24 object-cover rounded-lg border"/>
                  <div className="text-xs text-gray-500">
                    <div className="font-medium text-gray-700 mb-1">Current image</div>
                    <button type="button" className="text-red-500 hover:underline" onClick={()=>setEditForm(f=>({...f,image_url:''}))}>Remove</button>
                  </div>
                </div>
              )}
              <input type="file" accept="image/*" className="input" onChange={async e=>{
                const file = e.target.files?.[0]; if(!file) return
                try { const url = await fileToCompressedDataUrl(file); setEditForm(f=>({...f,image_url:url})) }
                catch { alert('Could not read that image.') }
              }}/>
              <p className="text-xs text-gray-400 mt-1">{editForm.image_url ? 'Choose a file to replace the image above.' : 'Choose a file to add an image.'}</p>
            </div>
          </div>
          <ModalFooter>
            <button className="btn" onClick={()=>{setEditItemModal(null); setEditForm(null)}}>Cancel</button>
            <button className="btn-primary rounded-lg px-4 py-1.5 text-sm" onClick={saveEditItem}>Save changes</button>
          </ModalFooter>
        </Modal>
      )}
    </div>
  )
}

