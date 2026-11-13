import { createContext, useCallback, useContext, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'

const AuthContext = createContext(null)

function normalizePhone(phone) {
  const value = phone.trim().replace(/[\s()-]/g, '')
  if (value.startsWith('+')) return value
  if (value.startsWith('91') && value.length === 12) return `+${value}`
  if (/^\d{10}$/.test(value)) return `+91${value}`
  return value
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [loading, setLoading] = useState(true)

  const loadProfile = useCallback(async (authUser) => {
    if (!authUser) {
      setUser(null)
      setLoading(false)
      return
    }

    const { data, error } = await supabase
      .from('app_users')
      .select('id, name, phone, role, area, status, tenant_id')
      .eq('id', authUser.id)
      .single()

    if (error) console.error('Unable to load the account profile:', error.message)
    if (error || !data || data.status !== 'active') {
      await supabase.auth.signOut()
      setUser(null)
      setLoading(false)
      return
    }

    const [{ data: isPlatformOwner, error: ownerError }, { data: currentTenantId, error: tenantError }] = await Promise.all([
      supabase.rpc('is_platform_owner'),
      supabase.rpc('current_tenant_id'),
    ])
    if (ownerError || tenantError) {
      console.error('Unable to verify workspace access:', ownerError?.message || tenantError?.message)
      await supabase.auth.signOut()
      setUser(null)
      setLoading(false)
      return
    }
    if (!isPlatformOwner && (!currentTenantId || currentTenantId !== data.tenant_id)) {
      await supabase.auth.signOut()
      setUser(null)
      setLoading(false)
      return
    }

    setUser({ ...data, platformOwner: isPlatformOwner === true })
    setLoading(false)
  }, [])

  useEffect(() => {
    let active = true
    localStorage.removeItem('ro_user')

    supabase.auth.getSession().then(({ data, error }) => {
      if (!active) return
      if (error) {
        console.error('Unable to restore the login session:', error.message)
        setLoading(false)
        return
      }
      void loadProfile(data.session?.user ?? null)
    })

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!session) {
        setUser(null)
        setLoading(false)
        return
      }
      setLoading(true)
      window.setTimeout(() => {
        if (active) void loadProfile(session.user)
      }, 0)
    })

    return () => {
      active = false
      subscription.unsubscribe()
    }
  }, [loadProfile])

  useEffect(() => {
    if (!user || user.platformOwner || !user.tenant_id) return undefined

    let active = true
    const recordActivity = async () => {
      const { error } = await supabase.rpc('record_tenant_activity')
      if (error && active) console.error('Unable to record workspace activity:', error.message)
    }

    void recordActivity()
    const intervalId = window.setInterval(recordActivity, 5 * 60 * 1000)
    return () => {
      active = false
      window.clearInterval(intervalId)
    }
  }, [user?.platformOwner, user?.tenant_id])

  const login = async (phone, password) => {
    setLoading(true)
    const loginId = phone.trim()
    const credentials = loginId.includes('@')
      ? { email: loginId, password }
      : { phone: normalizePhone(loginId), password }
    const { data, error } = await supabase.auth.signInWithPassword(credentials)

    if (error) {
      setLoading(false)
      return { error: 'Email/phone or password is incorrect' }
    }

    const { data: profile, error: profileError } = await supabase
      .from('app_users')
      .select('id, name, phone, role, area, status, tenant_id')
      .eq('id', data.user.id)
      .single()

    if (profileError) {
      console.error('Unable to load the account profile:', profileError.message)
      await supabase.auth.signOut()
      setUser(null)
      setLoading(false)
      return { error: 'Unable to load your account profile. Contact your administrator.' }
    }

    if (!profile || profile.status !== 'active') {
      await supabase.auth.signOut()
      setUser(null)
      setLoading(false)
      return { error: 'This account is not active. Contact your administrator.' }
    }

    const [{ data: isPlatformOwner, error: ownerError }, { data: currentTenantId, error: tenantError }] = await Promise.all([
      supabase.rpc('is_platform_owner'),
      supabase.rpc('current_tenant_id'),
    ])
    if (ownerError || tenantError) {
      console.error('Unable to verify workspace access:', ownerError?.message || tenantError?.message)
      await supabase.auth.signOut()
      setUser(null)
      setLoading(false)
      return { error: 'Unable to verify your workspace. Contact your administrator.' }
    }
    if (!isPlatformOwner && (!currentTenantId || currentTenantId !== profile.tenant_id)) {
      await supabase.auth.signOut()
      setUser(null)
      setLoading(false)
      return { error: 'This client workspace is suspended or unavailable.' }
    }

    setUser({ ...profile, platformOwner: isPlatformOwner === true })
    setLoading(false)
    return { data: profile }
  }

  const logout = async () => {
    const { error } = await supabase.auth.signOut()
    if (error) console.error('Unable to sign out:', error.message)
    setUser(null)
  }

  return (
    <AuthContext.Provider value={{ user, login, logout, loading }}>
      {children}
    </AuthContext.Provider>
  )
}

export const useAuth = () => useContext(AuthContext)
