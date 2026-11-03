import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'

export default function Settings() {
  const { user } = useAuth()
  const [tenant, setTenant] = useState(null)
  const [name, setName] = useState('')
  const [logoFile, setLogoFile] = useState(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')

  useEffect(() => {
    let active = true
    async function loadTenant() {
      if (!user?.tenant_id) {
        setError('Your account is not assigned to a client tenant.')
        setLoading(false)
        return
      }

      const { data, error: loadError } = await supabase
        .from('tenants')
        .select('id,name,logo_url')
        .eq('id', user.tenant_id)
        .single()

      if (!active) return
      if (loadError) setError(`Unable to load workspace settings: ${loadError.message}`)
      else {
        setTenant(data)
        setName(data.name)
      }
      setLoading(false)
    }

    void loadTenant()
    return () => { active = false }
  }, [user?.tenant_id])

  async function saveSettings(event) {
    event.preventDefault()
    if (!tenant || !name.trim()) {
      setError('Enter an application name.')
      return
    }

    setSaving(true)
    setError('')
    setSuccess('')
    let logoUrl = tenant.logo_url

    if (logoFile) {
      if (!['image/png', 'image/jpeg', 'image/webp'].includes(logoFile.type)) {
        setError('Logo must be a PNG, JPEG, or WebP image.')
        setSaving(false)
        return
      }
      if (logoFile.size > 2 * 1024 * 1024) {
        setError('Logo must be 2 MB or smaller.')
        setSaving(false)
        return
      }

      const extension = logoFile.type === 'image/png' ? 'png' : logoFile.type === 'image/webp' ? 'webp' : 'jpg'
      const path = `${tenant.id}/${crypto.randomUUID()}.${extension}`
      const { error: uploadError } = await supabase.storage
        .from('tenant-branding')
        .upload(path, logoFile, { contentType: logoFile.type, upsert: false })
      if (uploadError) {
        setError(`Unable to upload logo: ${uploadError.message}`)
        setSaving(false)
        return
      }
      logoUrl = supabase.storage.from('tenant-branding').getPublicUrl(path).data.publicUrl
    }

    const { data, error: updateError } = await supabase
      .from('tenants')
      .update({ name: name.trim(), logo_url: logoUrl })
      .eq('id', tenant.id)
      .select('id,name,logo_url')
      .single()

    if (updateError) {
      setError(`Unable to save workspace settings: ${updateError.message}`)
      setSaving(false)
      return
    }

    setTenant(data)
    setName(data.name)
    setLogoFile(null)
    window.dispatchEvent(new CustomEvent('tenant-brand-updated', { detail: data }))
    setSuccess('Workspace branding saved.')
    setSaving(false)
  }

  if (!user?.platformOwner && user?.role !== 'admin') {
    return <p className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">Only a workspace admin can change branding.</p>
  }

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <div>
        <h1 className="text-xl font-bold text-gray-800">Workspace settings</h1>
        <p className="mt-1 text-sm text-gray-500">Customize the name and logo shown to this client’s team.</p>
      </div>

      {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {success && <p role="status" className="rounded-lg border border-green-200 bg-green-50 p-3 text-sm text-green-700">{success}</p>}

      {loading ? <p className="text-sm text-gray-500">Loading settings…</p> : tenant && (
        <form onSubmit={saveSettings} className="space-y-5 rounded-xl border border-gray-100 bg-white p-5">
          <label className="block text-sm font-medium text-gray-700">
            App name
            <input
              className="input mt-1 w-full"
              value={name}
              onChange={event => setName(event.target.value)}
              maxLength={100}
              required
            />
          </label>

          <div className="space-y-2">
            <span className="block text-sm font-medium text-gray-700">Logo</span>
            {tenant.logo_url && (
              <img src={tenant.logo_url} alt={`${tenant.name} logo`} className="h-16 max-w-48 rounded border border-gray-100 object-contain p-2" />
            )}
            <input
              className="input block w-full"
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={event => setLogoFile(event.target.files?.[0] || null)}
            />
            <p className="text-xs text-gray-500">PNG, JPEG, or WebP; maximum 2 MB.</p>
          </div>

          <div className="flex justify-end">
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? 'Saving…' : 'Save settings'}
            </button>
          </div>
        </form>
      )}
    </div>
  )
}
