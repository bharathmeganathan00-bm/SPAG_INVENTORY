import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import spagImage from '../images/spag-image.png'

export default function Login() {
  const [phone, setPhone]   = useState('')
  const [pass, setPass]     = useState('')
  const [error, setError]   = useState('')
  const { login, loading }  = useAuth()
  const navigate             = useNavigate()

  const handle = async e => {
    e.preventDefault(); setError('')
    const { error } = await login(phone, pass)
    if (error) { setError(error); return }
    navigate('/')
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-blue-50 to-gray-100 flex items-center justify-center p-4">
      <div className="w-full max-w-4xl">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-8 items-center">
          {/* Image Section */}
          <div className="hidden md:flex justify-center">
            <img src={spagImage} alt="SPAG System" className="w-full max-w-sm rounded-xl shadow-lg"/>
          </div>
          {/* Form Section */}
          <div className="bg-white border border-gray-100 rounded-xl p-8 shadow-xl">
            <div className="mb-8">
              <h1 className="text-3xl font-bold text-gray-900 mb-2">SPAG Inventory</h1>
              <p className="text-xs text-gray-600 leading-relaxed">
                Store Stock & Spare Parts Tracker for Technicians
              </p>
              <p className="text-xs text-gray-600 leading-relaxed">
                Real-time Job Assignment & Service Call Management
              </p>
            </div>
        <h1 className="font-medium text-base mb-1">RO Inventory System</h1>
        <p className="text-xs text-gray-500 mb-6">Service & Spare Parts Management</p>
        <form onSubmit={handle} className="space-y-4">
          <div>
            <label className="label">Phone number</label>
            <input className="input" placeholder="9XXXXXXXXX" maxLength={10}
              value={phone} onChange={e=>setPhone(e.target.value)} required/>
          </div>
          <div>
            <label className="label">Password</label>
            <input className="input" type="password" placeholder="Password"
              value={pass} onChange={e=>setPass(e.target.value)} required/>
          </div>
          {error && <p className="text-xs text-red-500">{error}</p>}
          <button type="submit" disabled={loading} className="btn-primary w-full py-2 rounded-lg disabled:opacity-60">
            {loading ? 'Logging in…' : 'Login'}
          </button>
        </form>
          </div>
        </div>
      </div>
    </div>
  )
}
