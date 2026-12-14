// ===========================================================================
// Shared invoice / bill generation — used by Customers page and EMI page so
// both produce the same SPAGGLOBAL INVENTORY bill template.
//
//  - Fixed company + bank details (never change).
//  - Only the customer details + purchased items + payment breakdown vary.
//  - Each customer gets ONE permanent invoice number (stored on customers.invoice_no),
//    assigned the first time a bill is generated and reused on every re-download.
// ===========================================================================

// Fill in the new company's verified billing details before issuing invoices.
export const COMPANY = {
  name:   'SPAGGLOBAL INVENTORY',
  addr:   '',
  phone:  '',
  email:  '',
  gst:    '',
  bank:   { acc: '', ifsc: '', name: '', branch: '' },
}

export const inrMoney = n => '₹' + Number(n||0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

// Build the invoice line items (products) from a customer's service calls.
// Per-item prices aren't stored, so the grand total sits on the first line.
export function parseInvoiceItems(serviceCalls, fallbackName, total) {
  const parsed = []
  ;(serviceCalls || []).forEach(s => (s.spares_replaced || '')
    .replace(/^(installation|service)\s*:\s*/i, '')
    .split(',').forEach(p => {
      const t = p.trim(); if (!t) return
      const qm = t.match(/\(x(\d+)\)\s*$/i)
      const qty = qm ? parseInt(qm[1]) : 1
      const name = t.replace(/\s*\(x\d+\)\s*$/i, '').trim()
      if (name) parsed.push({ name, qty })
    }))
  let items
  if (parsed.length) {
    items = parsed.map(p => ({ name: p.name, qty: p.qty, unit: null, amount: null }))
    items[0].amount = total
    items[0].unit   = total
  } else {
    items = [{ name: fallbackName || 'RO Purifier System', qty: 1, unit: total, amount: total }]
  }
  return items
}

// Resolve the cabinet / model name a customer bought — used as the ONLY line
// item on the bill (no spares, no quantities).
// The installation record always lists the cabinet/model FIRST, with spares
// after it (e.g. "Installation: Aqua Roma - Metallic Blue (x1), U Flow (x1), …"),
// so the cabinet is the first product of the installation (or earliest) call.
export function resolveCabinetName(customer) {
  const calls = (customer.service_calls || []).filter(s => s && s.spares_replaced)
  if (calls.length) {
    const install = calls.find(s => /^\s*installation/i.test(s.spares_replaced))
      || calls.slice().sort((a, b) => new Date(a.call_datetime || 0) - new Date(b.call_datetime || 0))[0]
    const first = (install.spares_replaced || '')
      .replace(/^(installation|service)\s*:\s*/i, '') // drop the "Installation:"/"Service:" label
      .split(',')[0]                                   // first product = the cabinet/model
      .replace(/\s*\(x\d+\)\s*$/i, '')                 // drop the trailing "(xN)"
      .trim()
    if (first) return first
  }
  if (customer.cabinet_names && customer.cabinet_names.length) return customer.cabinet_names.join(', ')
  if (customer.purifier_model_name && customer.purifier_model_name !== 'Unknown') return customer.purifier_model_name
  return 'RO Purifier System'
}

// Assign + persist a permanent invoice number for a customer (once), then reuse it.
// Returns { invNo, invDate, saved }. If the columns don't exist yet, saved=false.
export async function ensureInvoiceNo(supabase, customer) {
  if (customer.invoice_no) {
    return { invNo: customer.invoice_no, invDate: customer.invoice_date, saved: true }
  }
  const { data: rows } = await supabase.from('customers').select('invoice_no').not('invoice_no', 'is', null)
  let max = 0
  ;(rows || []).forEach(r => { const m = (r.invoice_no || '').match(/(\d+)\s*$/); if (m) max = Math.max(max, parseInt(m[1])) })
  const invNo   = `SPAG-B-${String(max + 1).padStart(4, '0')}`
  const invDate = new Date().toISOString().split('T')[0]
  const { error } = await supabase.from('customers')
    .update({ invoice_no: invNo, invoice_date: invDate }).eq('id', customer.id)
  return { invNo, invDate, saved: !error, error }
}

// Compute the EMI installment schedule for a customer.
// Financed balances are split into at most two dues.
// Returns { installments, details:[{number,amount,paid,remaining,status}], pendingAmount, ... }
export function computeEmiDues({ totalAmount, initialAmount, received }) {
  totalAmount   = Number(totalAmount)   || 0
  initialAmount = Number(initialAmount) || 0
  received      = Number(received)      || 0
  const financed = Math.max(0, totalAmount - initialAmount)
  const n = financed <= 0 ? 0 : 2
  const duePerInstallment = n > 0 ? Math.ceil(financed / n) : 0
  const inst = Array.from({ length: n }, (_, i) => i < n - 1 ? duePerInstallment : Math.max(0, financed - duePerInstallment * (n - 1)))
  let paidToward = Math.max(0, received - initialAmount)
  const paidDues = []
  const details  = []
  const dues = { totalAmount, initialAmount, received, duePerInstallment, installments: n }
  for (let i = 0; i < n; i++) {
    const amt = inst[i]
    if (amt <= 0) { paidDues.push(i + 1); details.push({ number: i + 1, amount: 0, paid: 0, remaining: 0, status: 'paid' }); continue }
    const paidForThis = Math.min(paidToward, amt)
    paidToward -= paidForThis
    const remaining = amt - paidForThis
    if (remaining <= 0) paidDues.push(i + 1)
    else dues[`due${i + 1}`] = remaining
    details.push({ number: i + 1, amount: amt, paid: paidForThis, remaining, status: remaining <= 0 ? 'paid' : (paidForThis > 0 ? 'partial' : 'due') })
  }
  dues.paidDues    = paidDues
  dues.details     = details
  dues.unpaidCount = n - paidDues.length
  dues.pendingAmount = Math.max(0, totalAmount - received)
  return dues
}

// Fetch the actual dated payments for a customer from update_log (category=payment).
// Each logged entry is one transaction (amount + date + optional due #). The initial
// down payment is NOT logged here — its date is the purchase date.
export async function fetchInvoicePayments(supabase, customer) {
  const name = (customer.name || '').trim()
  if (!name) return []
  const { data, error } = await supabase
    .from('update_log').select('description, logged_at')
    .eq('category', 'payment').order('logged_at', { ascending: true })
  if (error) throw new Error(`Could not load payment history for the invoice: ${error.message}`)
  const re = /(?:Due (\d+)|Payment) collected \((₹[\d,]+(?:\.\d{1,2})?)\) from (.+?)(?: :: ([^\[]*))?(?: \[([^\]]+)\])?$/
  const payments = []
  ;(data || []).forEach(log => {
    const m = (log.description || '').match(re)
    if (!m) return
    if ((m[3] || '').trim() !== name) return
    const logMobile = (m[4] || '').trim()
    if (customer.mobile && logMobile && logMobile !== String(customer.mobile)) return
    payments.push({
      due:    m[1] ? parseInt(m[1]) : null,
      amount: Number((m[2] || '').replace(/[₹,]/g, '')) || 0,
      date:   log.logged_at,
      mode:   m[5] ? m[5].trim() : '',
    })
  })
  return payments
}

const fmtBillDate = d => {
  if (!d) return ''
  const dt = new Date(d)
  return isNaN(dt) ? '' : dt.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  })
}

// Build the dated payment breakdown rows for the bill's totals box:
//   Initial Paid · <purchase date>            ₹X
//   Due 1 Paid · <date>                        ₹Y
//   Due 2 · To pay                             ₹Z
//   Balance Remaining                          ₹W
export function buildPaymentBreakdown({ initialAmount, purchaseDate, payments, pending, dueSchedule }) {
  const rows = []
  if (Number(initialAmount) > 0) {
    rows.push({ label: `Initial Paid${purchaseDate ? ' · ' + fmtBillDate(purchaseDate) : ''}`, value: inrMoney(initialAmount), cls: 'paid' })
  }
  const paidDueNumbers = new Set()
  ;(payments || []).forEach(p => {
    if (p.due && p.due <= 2) paidDueNumbers.add(p.due)
    const lbl = p.due && p.due <= 2
      ? `Due ${p.due} Paid · ${fmtBillDate(p.date)}`
      : `Payment · ${fmtBillDate(p.date)}`
    rows.push({ label: lbl, value: inrMoney(p.amount), cls: 'paid' })
  })
  // Scheduled dues not yet paid (no logged payment for them)
  ;(dueSchedule || []).forEach(d => {
    if (d.status !== 'paid' && !paidDueNumbers.has(d.number)) {
      rows.push({ label: `Due ${d.number} · To pay`, value: inrMoney(d.remaining || d.amount), cls: 'due' })
    }
  })
  rows.push({ label: 'Balance Remaining', value: inrMoney(pending), cls: Number(pending) > 0 ? 'due' : 'paid' })
  return rows
}

// Render the full printable invoice HTML.
//   breakdown (optional): [{ label, value, cls }] rows shown in the totals box.
//     When omitted, a simple Paid / Balance Due summary is shown for partial bills.
export function buildInvoiceHTML({ invNo, dateStr, isPaid, custName, custAddr, custMobile, custGst, items, total, received, pending, breakdown }) {
  const status    = isPaid ? 'Paid' : 'Partially Paid'
  const statusCls = isPaid ? 'paid' : 'due'
  const rows = items.map(it => `
      <tr>
        <td><strong>${it.name}</strong></td>
        <td class="c">${it.qty}</td>
        <td class="r">${it.unit != null ? inrMoney(it.unit) : '—'}</td>
        <td class="r">${it.amount != null ? inrMoney(it.amount) : '—'}</td>
      </tr>`).join('')
  const breakdownRows = (Array.isArray(breakdown) && breakdown.length)
    ? breakdown.map(b => `<div class="row"><span>${b.label}</span><span class="${b.cls || ''}">${b.value}</span></div>`).join('')
    : (pending > 0
        ? `<div class="row"><span>Paid</span><span class="paid">${inrMoney(received)}</span></div><div class="row"><span>Balance Due</span><span class="due">${inrMoney(pending)}</span></div>`
        : '')
  const companyContact = [COMPANY.phone, COMPANY.email].filter(Boolean).join(' • ')
  const companyMeta = [COMPANY.addr, companyContact, COMPANY.gst && `GST: ${COMPANY.gst}`].filter(Boolean).join('<br>')
  const bankMeta = [
    COMPANY.bank.acc && `Account: ${COMPANY.bank.acc}`,
    COMPANY.bank.ifsc && `IFSC: ${COMPANY.bank.ifsc}`,
    COMPANY.bank.name && `Bank: ${COMPANY.bank.name}`,
    COMPANY.bank.branch && `Branch: ${COMPANY.bank.branch}`,
  ].filter(Boolean).join('<br>')
  return `<!doctype html><html><head><meta charset="utf-8"><title>${invNo}</title>
<style>
  *{box-sizing:border-box;margin:0;padding:0;font-family:Arial,Helvetica,sans-serif}
  body{color:#1f2937;padding:36px;font-size:13px;background:#fff}
  .head{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:3px solid #0f1f3d;padding-bottom:16px;margin-bottom:22px}
  .co-name{font-size:22px;font-weight:bold;color:#0f1f3d}
  .co-meta{color:#4b5563;font-size:11px;line-height:1.7;margin-top:5px}
  .brand-mark{width:58px;height:58px;border-radius:14px;background:#fff;border:1px solid #e5e7eb;display:flex;align-items:center;justify-content:center;overflow:hidden}
  .brand-mark img{width:100%;height:100%;object-fit:contain}
  .title{font-size:28px;font-weight:bold;color:#0f1f3d;margin-bottom:16px;letter-spacing:.5px}
  .meta{display:flex;gap:12px;margin-bottom:20px}
  .meta .box{flex:1;border:1px solid #e5e7eb;border-radius:8px;padding:10px 14px}
  .meta .k{font-size:10px;color:#6b7280;letter-spacing:.06em}
  .meta .v{font-size:15px;font-weight:bold;margin-top:3px}
  .billto-k{font-size:10px;color:#6b7280;letter-spacing:.06em;margin-bottom:5px}
  .billto-name{font-size:16px;font-weight:bold;color:#111827}
  .billto-meta{color:#4b5563;font-size:12px;margin-top:3px;line-height:1.6}
  table{width:100%;border-collapse:collapse;margin:20px 0 8px}
  th{background:#0f1f3d;color:#fff;text-align:left;padding:9px 11px;font-size:11px;letter-spacing:.04em}
  th.r,td.r{text-align:right}
  th.c,td.c{text-align:center}
  td{padding:11px;border-bottom:1px solid #e9edf3;font-size:13px}
  .bottom{display:flex;gap:18px;margin-top:14px;align-items:flex-start}
  .left{flex:1}
  .warranty{background:#fdf6e3;border:1px solid #f3e3ad;border-radius:8px;padding:12px}
  .warranty .k{font-weight:bold;color:#92740b;font-size:11px;margin-bottom:5px;letter-spacing:.04em}
  .warranty .t{font-size:12px;color:#6b5d22}
  .bank{margin-top:14px;font-size:11.5px;color:#374151;line-height:1.7}
  .bank .k{font-weight:bold;letter-spacing:.04em}
  .totals{width:310px;border:1px solid #e5e7eb;border-radius:8px;padding:14px}
  .totals .row{display:flex;justify-content:space-between;gap:12px;align-items:baseline;font-size:12px;padding:5px 0}
  .totals .row > span:first-child{color:#374151}
  .totals .row > span:last-child{white-space:nowrap}
  .totals .grand{border-top:1px solid #e5e7eb;margin-top:8px;padding-top:10px;font-size:17px;font-weight:bold;color:#0f1f3d}
  .due{color:#dc2626;font-weight:bold}
  .paid{color:#16a34a;font-weight:bold}
  @media print{body{padding:0}.noprint{display:none}}
  .noprint{position:fixed;top:14px;right:14px;background:#0f1f3d;color:#fff;border:none;border-radius:6px;padding:10px 16px;font-size:13px;cursor:pointer}
</style></head><body>
  <button class="noprint" onclick="window.print()">⬇ Download / Print</button>
  <div class="head">
    <div>
      <div class="co-name">${COMPANY.name}</div>
      ${companyMeta ? `<div class="co-meta">${companyMeta}</div>` : ''}
    </div>
    <div class="brand-mark" aria-label="SPAGGLOBAL INVENTORY"><img src="/spag-global-logo.png" alt="" /></div>
  </div>
  <div class="title">INVOICE</div>
  <div class="meta">
    <div class="box"><div class="k">INVOICE NO.</div><div class="v">${invNo}</div></div>
    <div class="box"><div class="k">DATE</div><div class="v">${dateStr}</div></div>
    <div class="box"><div class="k">STATUS</div><div class="v ${statusCls}">${status}</div></div>
  </div>
  <div class="billto-k">BILL TO</div>
  <div class="billto-name">${custName}</div>
  <div class="billto-meta">${custAddr || ''}<br>📱 ${custMobile || ''}${custGst ? `<br>GST: ${custGst}` : ''}</div>
  <table>
    <thead><tr><th>ITEM</th><th class="c">QTY</th><th class="r">UNIT PRICE</th><th class="r">AMOUNT</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>
  <div class="bottom">
    <div class="left">
      <div class="warranty"><div class="k">WARRANTY / TERMS</div><div class="t">Payment due within 30 days of invoice date.</div></div>
      ${bankMeta ? `<div class="bank"><div class="k">BANK DETAILS</div>${bankMeta}</div>` : ''}
    </div>
    <div class="totals">
      <div class="row"><span>Subtotal</span><span>${inrMoney(total)}</span></div>${breakdownRows}
      <div class="row grand"><span>Total</span><span>${inrMoney(total)}</span></div>
    </div>
  </div>
  <script>window.onload=function(){setTimeout(function(){window.focus();window.print();},350);}</script>
</body></html>`
}
