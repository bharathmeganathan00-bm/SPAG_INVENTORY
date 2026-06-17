import { format } from 'date-fns'
import { supabase } from './supabase'

// Helper function to format date/time in IST timezone
const formatIST = (timestamp, dateFormat) => {
  if (!timestamp) return null
  const date = new Date(timestamp)
  // Use Intl API to format in IST without offset issues
  const istString = date.toLocaleString('en-IN', { 
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  })
  return istString
}

export const fmt12  = d => { 
  if (!d) return '—'
  try { 
    const date = new Date(d)
    // Format: "dd MMM yy  hh:mm a" -> "15 Jun 26  02:30 PM"
    const istString = date.toLocaleString('en-IN', { 
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      year: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true
    })
    return istString
  } catch { 
    return '—' 
  } 
}
export const fmtD   = d => { 
  if (!d) return '—'
  try { 
    const date = new Date(d)
    return date.toLocaleString('en-IN', { 
      timeZone: 'Asia/Kolkata',
      day: 'numeric',
      month: 'long',
      year: 'numeric'
    }) 
  } catch { 
    return '—' 
  } 
}
export const fmtM   = n => '₹' + Number(Math.round(Number(n)||0)).toLocaleString('en-IN')
export const fmtNum = n => Number(Math.round(Number(n)||0)).toLocaleString('en-IN')

export const CAT_COLORS = {
  stock:'#185FA5', bagstock:'#854F0B', job:'#3B6D11',
  zone:'#0F6E56', settings:'#5F5E5A', customer:'#993C1D', payment:'#6B5B95',
  leave:'#C84B31', attendance:'#D97706', enquiry:'#7C3AED', service_call:'#059669'
}
export const CAT_LABELS = {
  stock:'Stock', bagstock:'Bag Stock', job:'Job',
  zone:'Zone', settings:'Settings', customer:'Customer', payment:'EMI Payment',
  leave:'Leave & Permission', attendance:'Mark Attendance', enquiry:'Enquiry', service_call:'Service Call'
}

/** Write a permanent log entry to update_log */
export async function logAction(user, category, description, extra = '') {
  await supabase.from('update_log').insert({
    by_name: user.name, by_role: user.role, by_user_id: user.id,
    category, description, extra, logged_at: new Date().toISOString(),
  })
}

export const BUSINESS_LABEL = { b2c: 'B2C', b2b: 'B2B' }
export const BUSINESS_TARGET = { b2c: 1500000, b2b: 3500000 }

export const SERVICE_TYPES = [
  'General Service','Inline Set','Membrane Replacement',
  'Pump Service','Breakdown','New Installation','Old Unit Exchange','Miscellaneous'
]
