import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'

const EMPTY_FORM = {
  name: '',
  phone: '',
  email: '',
  password: '',
  role: 'technician',
  area: 'ALL',
}

async function getFunctionErrorMessage(error, functionName) {
  if (error?.name === 'FunctionsFetchError') {
    const cause = error.context?.message
    return `Could not reach the team-account Edge Function${cause ? ` (${cause})` : ''}. Check your internet connection and confirm this app uses the same Supabase project where "${functionName}" is deployed. If it is not deployed yet, deploy it with: supabase functions deploy ${functionName}`
  }

  if (error?.name === 'FunctionsRelayError') {
    return `Supabase could not connect to ${functionName}. Check the function deployment and its Supabase logs.`
  }

  if (error?.name === 'FunctionsHttpError' && error.context instanceof Response) {
    if (error.context.status === 404) {
      return `${functionName} is not deployed in this Supabase project. Deploy it with: supabase functions deploy ${functionName}`
    }

    try {
      const body = await error.context.clone().json()
      if (body?.error) return body.error
    } catch {
      // The response body may not be JSON; use the HTTP status below.
    }
    return `The team-account Edge Function returned HTTP ${error.context.status}. Check its Supabase logs.`
  }

  return error?.message || 'An unexpected error occurred.'
}

export default function Users() {
  const { user: currentUser } = useAuth()
  const [users, setUsers] = useState([])
  const [loading, setLoading] = useState(true)
  const [creating, setCreating] = useState(false)
  const [deletingId, setDeletingId] = useState('')
  const [showForm, setShowForm] = useState(false)
  const [form, setForm] = useState(EMPTY_FORM)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    const { data, error: loadError } = await supabase
      .from('app_users')
      .select('id, name, phone, email, role, area, status, created_at')
      .order('role')
      .order('name')

    if (loadError) {
      setError(loadError.message)
      setUsers([])
    } else {
      setUsers(data || [])
    }
    setLoading(false)
  }, [])

  useEffect(() => { void load() }, [load])

  const setField = (field) => (event) => {
    setForm(current => ({ ...current, [field]: event.target.value }))
  }

  const createUser = async (event) => {
    event.preventDefault()
    setError('')
    setSuccess('')
    setCreating(true)

    try {
      const { data, error: createError } = await supabase.functions.invoke('create-team-user', {
        body: {
          name: form.name.trim(),
          phone: form.phone.trim(),
          email: form.email.trim(),
          password: form.password,
          role: form.role,
          area: form.area.trim() || 'ALL',
        },
      })

      if (createError) {
        setError(`Unable to create team account: ${await getFunctionErrorMessage(createError, 'create-team-user')}`)
        return
      }
      if (data?.error) {
        setError(`Unable to create team account: ${data.error}`)
        return
      }

      setSuccess(`${form.role} account created. Share the temporary password securely.`)
      setForm(EMPTY_FORM)
      setShowForm(false)
      await load()
    } catch (createError) {
      setError(`Unable to create team account: ${await getFunctionErrorMessage(createError, 'create-team-user')}`)
    } finally {
      setCreating(false)
    }
  }

  const deleteUser = async target => {
    if (target.id === currentUser?.id) return
    if (!window.confirm(`Permanently delete ${target.name}'s team account? They will lose access. Historical records will be retained.`)) return

    setError('')
    setSuccess('')
    setDeletingId(target.id)
    try {
      const { data, error: deleteError } = await supabase.functions.invoke('delete-team-user', {
        body: { targetUserId: target.id },
      })

      if (deleteError) {
        setError(`Unable to delete team account: ${await getFunctionErrorMessage(deleteError, 'delete-team-user')}`)
        return
      }
      if (data?.error) {
        setError(`Unable to delete team account: ${data.error}`)
        return
      }

      setSuccess(`${target.name}'s account was deleted.`)
      await load()
    } catch (deleteError) {
      setError(`Unable to delete team account: ${await getFunctionErrorMessage(deleteError, 'delete-team-user')}`)
    } finally {
      setDeletingId('')
    }
  }

  return (
    <div className="p-2 sm:p-4">
      <div className="flex items-center justify-between gap-3 mb-4">
        <h1 className="page-title mb-0 text-2xl sm:text-3xl">Team accounts</h1>
        <div className="flex gap-2">
          <button className="btn btn-sm" onClick={load} disabled={loading || creating}>
            {loading ? 'Loading…' : 'Refresh'}
          </button>
          <button
            className="btn btn-sm"
            onClick={() => { setShowForm(value => !value); setError(''); setSuccess('') }}
            disabled={creating}
          >
            {showForm ? 'Cancel' : 'Add user'}
          </button>
        </div>
      </div>

      <p className="mb-4 rounded-lg border border-cyan-100 bg-cyan-50 p-3 text-sm text-cyan-900">
        Create team accounts with an email, phone number, or both. Passwords are handled by Supabase Auth and are never stored in the profile table.
      </p>

      {error && <p role="alert" className="mb-4 rounded bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {success && <p role="status" className="mb-4 rounded bg-green-50 p-3 text-sm text-green-700">{success}</p>}

      {showForm && (
        <form onSubmit={createUser} className="mb-5 grid gap-3 rounded-xl border border-gray-200 bg-white p-4 sm:grid-cols-2">
          <label className="text-sm font-medium text-gray-700">
            Name
            <input className="input mt-1 w-full" value={form.name} onChange={setField('name')} required maxLength={100} autoComplete="name" />
          </label>
          <label className="text-sm font-medium text-gray-700">
            Role
            <select className="input mt-1 w-full" value={form.role} onChange={setField('role')}>
              <option value="admin">Admin</option>
              <option value="manager">Manager</option>
              <option value="technician">Technician</option>
              <option value="staff">Staff</option>
            </select>
          </label>
          <label className="text-sm font-medium text-gray-700">
            Phone number
            <input className="input mt-1 w-full" type="tel" value={form.phone} onChange={setField('phone')} placeholder="+91 9384149660" autoComplete="tel" />
          </label>
          <label className="text-sm font-medium text-gray-700">
            Email address
            <input className="input mt-1 w-full" type="email" value={form.email} onChange={setField('email')} placeholder="user@example.com" autoComplete="email" />
          </label>
          <label className="text-sm font-medium text-gray-700">
            Temporary password
            <input className="input mt-1 w-full" type="password" value={form.password} onChange={setField('password')} required minLength={6} maxLength={128} autoComplete="new-password" />
            <span className="mt-1 block text-xs font-normal text-gray-500">Use at least 6 characters. Share it securely and have the user change it after signing in.</span>
          </label>
          <label className="text-sm font-medium text-gray-700">
            Area
            <input className="input mt-1 w-full" value={form.area} onChange={setField('area')} placeholder="ALL" maxLength={100} />
          </label>
          <p className="text-xs text-gray-500 sm:col-span-2">Enter at least one sign-in identifier: phone or email. Phone sign-in requires the Phone provider to be enabled in Supabase.</p>
          <div className="flex justify-end sm:col-span-2">
            <button type="submit" className="btn btn-primary" disabled={creating}>
              {creating ? 'Creating…' : 'Create account'}
            </button>
          </div>
        </form>
      )}

      {loading && <p className="text-sm text-gray-500">Loading team accounts…</p>}
      {!loading && !error && users.length === 0 && (
        <p className="rounded-lg border border-gray-200 bg-white p-4 text-sm text-gray-500">
          No team profiles yet. Add an account to get started.
        </p>
      )}

      {!loading && users.length > 0 && (
        <div className="overflow-x-auto rounded-xl border border-gray-100 bg-white">
          <table className="w-full text-xs">
            <thead><tr>
              <th className="th">Name</th>
              <th className="th">Phone</th>
              <th className="th">Email</th>
              <th className="th">Role</th>
              <th className="th">Area</th>
              <th className="th">Status</th>
              <th className="th">Actions</th>
            </tr></thead>
            <tbody>
              {users.map(user => (
                <tr key={user.id} className="hover:bg-gray-50">
                  <td className="td font-medium">{user.name}</td>
                  <td className="td">{user.phone || '—'}</td>
                  <td className="td">{user.email || '—'}</td>
                  <td className="td"><span className={`badge role-${user.role}`}>{user.role}</span></td>
                  <td className="td text-gray-500">{user.area || 'ALL'}</td>
                  <td className="td">
                    <span className={`badge ${user.status === 'active' ? 'badge-ok' : 'badge-danger'}`}>
                      {user.status}
                    </span>
                  </td>
                  <td className="td">
                    <button
                      type="button"
                      className="btn btn-sm border-red-200 text-red-600 hover:bg-red-50"
                      onClick={() => deleteUser(user)}
                      disabled={creating || Boolean(deletingId) || user.id === currentUser?.id}
                      title={user.id === currentUser?.id ? 'You cannot delete your own account' : 'Delete team account'}
                    >
                      {deletingId === user.id ? 'Deleting…' : user.id === currentUser?.id ? 'Current user' : 'Delete'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
