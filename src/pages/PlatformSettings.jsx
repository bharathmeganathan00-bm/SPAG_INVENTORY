import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'

const EMPTY_SETTINGS = {
  id: 'global',
  company_name: 'Agzus Technology Solutions',
  logo_url: null,
  support_email: '',
  support_phone: '',
}

export default function PlatformSettings() {
  const [settings, setSettings] = useState(EMPTY_SETTINGS)
  const [logoFile, setLogoFile] = useState(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')

  useEffect(() => {
    let active = true
    async function loadSettings() {
      const { data, error: loadError } = await supabase
        .from('platform_settings')
        .select('id,company_name,logo_url,support_email,support_phone')
        .eq('id', 'global')
        .single()

      if (!active) return
      if (loadError) {
        setError(`Unable to load platform settings: ${loadError.message}`)
      } else {
        setSettings(data)
      }
      setLoading(false)
    }

    void loadSettings()
    return () => { active = false }
  }, [])

  async function saveSettings(event) {
    event.preventDefault()
    if (!settings.company_name.trim()) {
      setError('Enter the platform name.')
      return
    }

    setSaving(true)
    setError('')
    setSuccess('')
    let logoUrl = settings.logo_url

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
      const path = `platform/${crypto.randomUUID()}.${extension}`
      const { error: uploadError } = await supabase.storage
        .from('platform-branding')
        .upload(path, logoFile, { contentType: logoFile.type, upsert: false })
      if (uploadError) {
        setError(`Unable to upload platform logo: ${uploadError.message}`)
        setSaving(false)
        return
      }
      logoUrl = supabase.storage.from('platform-branding').getPublicUrl(path).data.publicUrl
    }

    const updatedSettings = {
      id: 'global',
      company_name: settings.company_name.trim(),
      logo_url: logoUrl,
      support_email: settings.support_email.trim(),
      support_phone: settings.support_phone.trim(),
      updated_at: new Date().toISOString(),
    }
    const { data, error: saveError } = await supabase
      .from('platform_settings')
      .update(updatedSettings)
      .eq('id', 'global')
      .select('id,company_name,logo_url,support_email,support_phone')
      .single()

    if (saveError) {
      setError(`Unable to save platform settings: ${saveError.message}`)
      setSaving(false)
      return
    }

    setSettings(data)
    setLogoFile(null)
    window.dispatchEvent(new CustomEvent('platform-brand-updated', { detail: data }))
    setSuccess('Platform settings saved.')
    setSaving(false)
  }

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <header>
        <h1 className="text-xl font-bold text-gray-800">Platform settings</h1>
        <p className="mt-1 text-sm text-gray-500">Manage Agzus Technology Solutions branding and contact details. These settings do not change client workspace branding.</p>
      </header>

      {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {success && <p role="status" className="rounded-lg border border-green-200 bg-green-50 p-3 text-sm text-green-700">{success}</p>}

      {loading ? <p className="text-sm text-gray-500">Loading platform settings…</p> : (
        <form onSubmit={saveSettings} className="space-y-5 rounded-xl border border-gray-100 bg-white p-5">
          <label className="block text-sm font-medium text-gray-700">
            Platform name
            <input
              className="input mt-1 w-full"
              value={settings.company_name}
              onChange={event => setSettings(current => ({ ...current, company_name: event.target.value }))}
              maxLength={100}
              required
            />
          </label>

          <div className="space-y-2">
            <span className="block text-sm font-medium text-gray-700">Platform logo</span>
            {settings.logo_url && (
              <img src={settings.logo_url} alt={`${settings.company_name} logo`} className="h-16 max-w-48 rounded border border-gray-100 object-contain p-2" />
            )}
            <input
              className="input block w-full"
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={event => setLogoFile(event.target.files?.[0] || null)}
            />
            {settings.logo_url && (
              <button
                type="button"
                className="text-sm font-medium text-red-600 hover:text-red-700"
                onClick={() => {
                  setSettings(current => ({ ...current, logo_url: null }))
                  setLogoFile(null)
                }}
              >
                Remove current logo
              </button>
            )}
            <p className="text-xs text-gray-500">PNG, JPEG, or WebP; maximum 2 MB.</p>
          </div>

          <label className="block text-sm font-medium text-gray-700">
            Support email
            <input
              className="input mt-1 w-full"
              type="email"
              value={settings.support_email}
              onChange={event => setSettings(current => ({ ...current, support_email: event.target.value }))}
              maxLength={254}
            />
          </label>

          <label className="block text-sm font-medium text-gray-700">
            Support phone
            <input
              className="input mt-1 w-full"
              type="tel"
              value={settings.support_phone}
              onChange={event => setSettings(current => ({ ...current, support_phone: event.target.value }))}
              maxLength={30}
            />
          </label>

          <div className="flex justify-end">
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? 'Saving…' : 'Save platform settings'}
            </button>
          </div>
        </form>
      )}
    </div>
  )
}
