import { Outlet, NavLink, Navigate, useNavigate, useLocation } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { useBusiness } from '../context/BusinessContext'
import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'

const NAV = [
  { to:'/',            label:'Overview',    icon:'▦', roles:['admin','manager','technician'] },
  { to:'/sales',       label:'Sales',        icon:'◈', roles:['admin','manager'] },
  { to:'/vendors',     label:'Vendors',      icon:'▤', roles:['admin','manager'] },
  { to:'/vendor-products', label:'Vendor products', icon:'▣', roles:['admin','manager'] },
  { to:'/inventory',   label:'Service Stock',icon:'◧', roles:['admin','manager'] },
  { to:'/customers',   label:'Customers',    icon:'👥', roles:['admin','manager','technician'] },
  { to:'/enquiry',     label:'Enquiries',    icon:'⌕', roles:['admin','manager'] },
  { to:'/next-service',label:'Next Service', icon:'◷', roles:['admin','manager','technician'] },
  { to:'/jobs',        label:'Service jobs', icon:'⌁', roles:['admin','manager','technician'] },
  { to:'/tracker',     label:'Tech Tracker', icon:'◉', roles:['admin','manager','technician'] },
  { to:'/emi',         label:'EMI',          icon:'💳', roles:['admin','manager'] },
  { to:'/analytics',   label:'Analytics',    icon:'◉', roles:['manager'] },
  { to:'/attendance',  label:'Attendance', icon:'◷', roles:['admin','manager','technician'] },
  { to:'/leave-permission', label:'Leave & permission', icon:'▤', roles:['admin','manager','technician'] },
  { to:'/attendance-tracker',label:'Attendance reports',icon:'📈', roles:['admin','manager'] },
  { to:'/jobhistory',  label:'Job History',  icon:'📋', roles:['admin','manager'] },
  { to:'/jobreports',  label:'Job Reports',  icon:'📊', roles:['admin','manager'] },
  { to:'/updates',     label:'Updates',      icon:'◑', roles:['admin','manager'] },
  { to:'/users',       label:'Team accounts',icon:'👤', roles:['admin','manager'] },
  { to:'/settings',    label:'Settings',     icon:'⚙', roles:['admin'] },
  { to:'/tenant-control', label:'Client management', icon:'▣', platformOnly:true },
  { to:'/tenant-activity', label:'Tenant activity', icon:'◉', platformOnly:true },
  { to:'/owner-settings', label:'Platform settings', icon:'⚙', platformOnly:true },
]

// Pages where the B2C/B2B mode is irrelevant — hide the top-right business badge there.
const HIDE_BUSINESS_BADGE = new Set([
  '/leave-permission', '/enquiry', '/jobs', '/tracker', '/settings', '/tenant-control', '/tenant-activity', '/owner-settings',
])

const PAGE_LABELS = Object.fromEntries(NAV.map(item => [item.to, item.label]))

const displayTenantName = name =>
  name?.trim() ? name : 'SPAGGLOBAL INVENTORY'

export default function Layout() {
  const { user, logout } = useAuth()
  const { business, toggle } = useBusiness()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const [anaShared, setAnaShared] = useState(false)
  const [mobileOpen, setMobileOpen] = useState(false)
  const [tenantBrand, setTenantBrand] = useState({ name: 'SPAGGLOBAL INVENTORY', logo_url: '/spag-global-logo.png' })
  const [platformBrand, setPlatformBrand] = useState({
    company_name: 'SPAGGLOBAL INVENTORY',
    logo_url: '/spag-global-logo.png',
  })
  const portalBrandName = user.platformOwner ? platformBrand.company_name : displayTenantName(tenantBrand.name)
  const portalLogoUrl = user.platformOwner
    ? platformBrand.logo_url || '/spag-global-logo.png'
    : tenantBrand.logo_url || '/spag-global-logo.png'

  useEffect(() => {
    const previousTitle = document.title
    const favicon = document.querySelector("link[rel='icon']")
    const previousIcon = favicon?.getAttribute('href')
    document.title = portalBrandName

    if (favicon && portalLogoUrl) favicon.href = portalLogoUrl
    return () => {
      document.title = previousTitle
      if (favicon && previousIcon !== null) favicon.href = previousIcon
    }
  }, [portalBrandName, portalLogoUrl])

  useEffect(() => {
    if (!user.platformOwner) return undefined

    let active = true
    const handlePlatformBrandUpdate = event => {
      if (event.detail) {
        setPlatformBrand({
          company_name: event.detail.company_name,
          logo_url: event.detail.logo_url,
        })
      }
    }
    window.addEventListener('platform-brand-updated', handlePlatformBrandUpdate)

    async function loadPlatformBrand() {
      const { data, error } = await supabase
        .from('platform_settings')
        .select('company_name,logo_url')
        .eq('id', 'global')
        .single()

      if (error) {
        console.error('Unable to load platform branding:', error.message)
        return
      }
      if (active && data) setPlatformBrand(data)
    }

    void loadPlatformBrand()
    return () => {
      active = false
      window.removeEventListener('platform-brand-updated', handlePlatformBrandUpdate)
    }
  }, [user.platformOwner])

  useEffect(() => {
    supabase.from('app_settings').select('value').eq('tenant_id', user.tenant_id).eq('key','analytics_shared').single()
      .then(({ data }) => { if (data) setAnaShared(data.value === 'true') })
    const sub = supabase.channel('settings_ch')
      .on('postgres_changes',{event:'UPDATE',schema:'public',table:'app_settings'},p=>{
        if(p.new.tenant_id === user.tenant_id && p.new.key==='analytics_shared') setAnaShared(p.new.value==='true')
      }).subscribe()
    return () => supabase.removeChannel(sub)
  }, [user.tenant_id])

  useEffect(() => {
    let active = true
    const handleBrandUpdate = event => {
      if (event.detail?.id === user.tenant_id) {
        setTenantBrand({ name: event.detail.name, logo_url: event.detail.logo_url })
      }
    }
    window.addEventListener('tenant-brand-updated', handleBrandUpdate)
    const subscription = supabase
      .channel(`tenant_brand_${user.tenant_id}`)
      .on('postgres_changes', {
        event: 'UPDATE',
        schema: 'public',
        table: 'tenants',
        filter: `id=eq.${user.tenant_id}`,
      }, payload => {
        setTenantBrand({ name: payload.new.name, logo_url: payload.new.logo_url })
      })
      .subscribe()

    async function loadBrand() {
      const { data, error } = await supabase
        .from('tenants')
        .select('name,logo_url')
        .eq('id', user.tenant_id)
        .single()

      if (error) {
        console.error('Unable to load workspace branding:', error.message)
        return
      }
      if (active && data) setTenantBrand(data)
    }

    void loadBrand()
    return () => {
      active = false
      window.removeEventListener('tenant-brand-updated', handleBrandUpdate)
      void supabase.removeChannel(subscription)
    }
  }, [user.tenant_id])

  const handleLogout = () => { logout(); navigate('/login') }

  if (user.platformOwner && !['/tenant-control', '/tenant-activity', '/owner-settings'].includes(pathname)) {
    return <Navigate to="/tenant-activity" replace />
  }

  const visible = user.platformOwner
    ? NAV.filter(item => item.platformOnly)
    : NAV.filter(item => {
      if (item.platformOnly) return false
      if (item.roles.includes(user.role)) return true
      if (item.to==='/analytics' && user.role==='admin' && anaShared) return true
      return false
    })

  const isB2C = business === 'b2c'

  const SideContent = () => (
    <>
      <div className="px-5 py-5 border-b border-gray-100">
        <div className="flex items-center gap-3">
          {portalLogoUrl ? (
            <img src={portalLogoUrl} alt="" className="h-10 w-10 rounded-xl object-contain" />
          ) : (
            <div className="w-10 h-10 rounded-xl bg-brand-light text-brand flex items-center justify-center" aria-hidden="true">
              <svg viewBox="0 0 24 24" className="w-6 h-6" fill="none" stroke="currentColor" strokeWidth="1.8">
                <path d="M12 3.5S6.5 10 6.5 14a5.5 5.5 0 0 0 11 0c0-4-5.5-10.5-5.5-10.5Z" />
                <path d="M9.5 15.5a2.5 2.5 0 0 0 2.5 2" />
              </svg>
            </div>
          )}
          <div className="font-bold text-base tracking-tight text-slate-800 truncate">{portalBrandName}</div>
        </div>
      </div>

      {!user.platformOwner && (
        <div className="px-4 py-4 border-b border-gray-100">
          <div className="mb-2 text-[10px] font-bold uppercase tracking-[0.16em] text-gray-400">Business</div>
          <div className="flex rounded-lg overflow-hidden border border-gray-200 text-xs">
            <button onClick={()=>!isB2C&&toggle()}
              className={`flex-1 py-1.5 font-medium transition-colors ${isB2C?'bg-blue-500 text-white':'bg-white text-gray-500 hover:bg-gray-50'}`}>
              B2C
            </button>
            <button onClick={()=>isB2C&&toggle()}
              className={`flex-1 py-1.5 font-medium transition-colors ${!isB2C?'bg-emerald-500 text-white':'bg-white text-gray-500 hover:bg-gray-50'}`}>
              B2B
            </button>
          </div>
          <div className={`text-xs mt-1 text-center font-medium ${isB2C?'text-blue-600':'text-emerald-600'}`}>
            {isB2C ? 'RO Spare Parts' : 'Commercial Products'}
          </div>
        </div>
      )}

      <nav className="flex-1 py-2 overflow-y-auto">
        <div className="px-5 pt-3 pb-2 text-[10px] font-bold uppercase tracking-[0.16em] text-gray-400">Workspace</div>
        {visible.map(item => (
          <NavLink key={item.to} to={item.to} end={item.to==='/'}
            onClick={() => setMobileOpen(false)}
            className={({ isActive }) =>
              `flex items-center gap-2 px-4 py-2 text-sm cursor-pointer transition-colors ${
                isActive
                  ? isB2C ? 'bg-brand-light text-brand font-medium' : 'bg-emerald-50 text-emerald-700 font-medium'
                  : 'text-gray-500 hover:bg-gray-50'
              }`}>
            <span className="text-sm">{item.icon}</span>
            {item.label}
          </NavLink>
        ))}
      </nav>

      <div className="px-4 py-4 border-t border-gray-100">
        <div className="flex items-center gap-3 mb-3">
          <div className="w-9 h-9 rounded-full bg-brand-light text-brand font-semibold flex items-center justify-center">
            {(user.name || user.role || 'U').slice(0, 1).toUpperCase()}
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-sm font-semibold text-slate-800 truncate">{user.name}</div>
            <div className="text-xs text-gray-500">
              {user.platformOwner ? 'Platform Owner' : user.role}
            </div>
          </div>
          <button onClick={handleLogout} className="btn btn-sm text-gray-500" aria-label="Log out" title="Log out">↗</button>
        </div>
      </div>
    </>
  )

  return (
    <div className="flex min-h-screen">
      {/* Desktop sidebar */}
      <aside className="w-60 bg-white border-r border-gray-200 flex-col flex-shrink-0 hidden md:flex">
        <SideContent />
      </aside>

      {/* Mobile overlay */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 flex">
          <div className="w-60 bg-white border-r border-gray-200 flex flex-col">
            <SideContent />
          </div>
          <div className="flex-1 bg-black/30" onClick={() => setMobileOpen(false)}/>
        </div>
      )}

      <div className="flex-1 flex flex-col min-w-0">
        {/* Mobile top bar */}
        <div className="md:hidden flex items-center gap-3 px-4 py-3 bg-white border-b border-gray-200">
          <button onClick={() => setMobileOpen(true)} className="text-gray-600 text-xl">☰</button>
          <span className="font-semibold text-sm text-slate-800 truncate">{portalBrandName}</span>
          {!HIDE_BUSINESS_BADGE.has(pathname) && (
            <span className={`badge ${isB2C?'badge-b2c':'badge-b2b'} ml-auto`}>{isB2C?'B2C':'B2B'}</span>
          )}
        </div>
        <header className="hidden md:flex h-[68px] items-center justify-between border-b border-gray-200 bg-white px-8">
          <div className="text-sm text-gray-400">
            Workspace <span className="mx-2 text-gray-300">/</span>
            <span className="font-medium text-slate-700">{PAGE_LABELS[pathname] || 'Overview'}</span>
          </div>
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-2 rounded-full border border-gray-200 px-3 py-1.5 text-xs text-gray-500">
              <span className="h-2 w-2 rounded-full bg-brand" />
              Staff portal
            </span>
            <span className="text-sm text-slate-600">{user.name}</span>
          </div>
        </header>
        <main className="flex-1 p-4 md:p-7 overflow-auto bg-[#f3f6f7]">
          <Outlet context={{ business, anaShared, setAnaShared }} />
        </main>
      </div>
    </div>
  )
}
