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
    <div className="min-h-screen bg-gradient-to-br from-blue-50 to-gray-100 flex items-center justify-center p-3 sm:p-4">
      <div className="w-full max-w-4xl">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 md:gap-8 items-center">
          {/* Image Section - Hidden on mobile, shown on md+ */}
          <div className="hidden md:flex justify-center">
            <img src={spagImage} alt="SPAG System" className="w-full max-w-sm rounded-xl shadow-lg"/>
          </div>
          
          {/* Form Section */}
          <div className="bg-white border border-gray-100 rounded-xl p-4 sm:p-6 md:p-8 shadow-xl">
            {/* Mobile Header - Only show on small screens */}
            <div className="md:hidden mb-6">
              <img src={spagImage} alt="SPAG System" className="w-24 h-24 mx-auto mb-4 rounded-lg"/>
            </div>
            
            <div className="mb-6 sm:mb-8">
              <h1 className="text-2xl sm:text-3xl font-bold text-gray-900 mb-1 sm:mb-2">SPAG Inventory</h1>
              <p className="text-xs sm:text-sm text-gray-600 leading-relaxed">
                Store Stock & Spare Parts Tracker
              </p>
              <p className="text-xs sm:text-sm text-gray-600 leading-relaxed">
                Real-time Job Assignment & Service Call Management
              </p>
            </div>
            
            <h2 className="font-medium text-sm sm:text-base mb-0.5 sm:mb-1">RO Inventory System</h2>
            <p className="text-xs text-gray-500 mb-4 sm:mb-6">Service & Spare Parts Management</p>
            
            <form onSubmit={handle} className="space-y-3 sm:space-y-4">
              <div>
                <label className="label text-xs sm:text-sm">Phone number</label>
                <input 
                  className="input text-sm sm:text-base py-2 sm:py-2.5 px-3 sm:px-4" 
                  placeholder="9XXXXXXXXX" 
                  maxLength={10}
                  value={phone} 
                  onChange={e=>setPhone(e.target.value)} 
                  required
                />
              </div>
              <div>
                <label className="label text-xs sm:text-sm">Password</label>
                <input 
                  className="input text-sm sm:text-base py-2 sm:py-2.5 px-3 sm:px-4" 
                  type="password" 
                  placeholder="Password"
                  value={pass} 
                  onChange={e=>setPass(e.target.value)} 
                  required
                />
              </div>
              {error && <p className="text-xs sm:text-sm text-red-500 bg-red-50 p-2 sm:p-3 rounded">{error}</p>}
              <button 
                type="submit" 
                disabled={loading} 
                className="btn-primary w-full py-2.5 sm:py-3 rounded-lg disabled:opacity-60 text-sm sm:text-base font-medium transition-all active:scale-95"
              >
                {loading ? 'Logging in…' : 'Login'}
              </button>
            </form>
          </div>
        </div>
      </div>
    </div>
  )
}
