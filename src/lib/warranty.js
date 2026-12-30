import { supabase } from './supabase'

export const WARRANTY_VISIT_COUNT = 3
export const AMC_VISIT_COUNT = 4

export function getServiceToday() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date())
  const part = type => parts.find(value => value.type === type)?.value
  return `${part('year')}-${part('month')}-${part('day')}`
}

export async function fetchServiceRows(query) {
  const rows = []
  const pageSize = 1000
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await query.range(from, from + pageSize - 1)
    if (error) throw error
    rows.push(...(data || []))
    if (!data || data.length < pageSize) return rows
  }
}

export function fetchWarrantyProducts(business) {
  return fetchServiceRows(supabase.rpc('get_warranty_products', { p_business_type: business })
    .order('source').order('unit_id'))
}

export async function fetchWarrantyHistory(product) {
  const warrantyHistory = product.source === 'sale'
    ? supabase.from('sale_purifier_service_history').select('service_date,notes')
      .eq('schedule_id', product.unit_id).order('service_date').limit(WARRANTY_VISIT_COUNT)
    : supabase.from('warranty_installed_service_history').select('visit_number,service_date,notes')
      .eq('purifier_id', product.unit_id).order('visit_number')
  const [history, visits, complaints] = await Promise.all([
    warrantyHistory,
    product.plan_id ? supabase.from('warranty_amc_visits').select('id,visit_number,due_date,completed_on,notes')
      .eq('plan_id', product.plan_id).order('visit_number') : { data: [] },
    product.plan_id ? supabase.from('warranty_complaints').select('id,notes,created_at')
      .eq('plan_id', product.plan_id).order('created_at', { ascending: false }) : { data: [] },
  ])
  const error = history.error || visits.error || complaints.error
  if (error) throw error
  return {
    warranty: (history.data || []).map((visit, index) => ({
      ...visit,
      visit_number: visit.visit_number ?? index + 1,
    })),
    visits: visits.data || [],
    complaints: complaints.data || [],
  }
}

export function getWarrantyStatus(product) {
  if (product.plan_type === 'normal') return 'Normal service'
  if (product.plan_type === 'amc') return product.amc_completed === AMC_VISIT_COUNT ? 'AMC complete' : 'AMC active'
  return product.service_count >= WARRANTY_VISIT_COUNT ? 'Choose service plan' : 'Under warranty'
}

export function warrantyProductPath(product) {
  const params = new URLSearchParams({ source: product.source, unit: product.unit_id })
  return `/warranty?${params}`
}
