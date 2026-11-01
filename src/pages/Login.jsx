import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'

export default function Login() {
  const [email, setEmail]   = useState('')
  const [pass, setPass]     = useState('')
  const [error, setError]   = useState('')
  const { login, loading }  = useAuth()
  const navigate             = useNavigate()

  const handle = async e => {
    e.preventDefault(); setError('')
    const { error } = await login(email, pass)
    if (error) { setError(error); return }
    navigate('/')
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-blue-50 to-gray-100 flex items-center justify-center p-3 sm:p-4">
      <div className="w-full max-w-4xl">
        <div className="flex justify-center">
          <div className="w-full max-w-lg bg-white border border-gray-100 rounded-xl p-4 sm:p-6 md:p-8 shadow-xl">
            <div className="mb-6 sm:mb-8">
              <h1 className="text-2xl sm:text-3xl font-bold text-gray-900 mb-1 sm:mb-2">H2O Water Purifier</h1>
              <p className="text-xs sm:text-sm text-gray-600 leading-relaxed">
                Water purifier inventory and service management
              </p>
              <p className="text-xs sm:text-sm text-gray-600 leading-relaxed">
                Stock, attendance, jobs, customers and enquiries
              </p>
            </div>
            
            <h2 className="font-medium text-sm sm:text-base mb-0.5 sm:mb-1">Team sign in</h2>
            <p className="text-xs text-gray-500 mb-4 sm:mb-6">Sign in with the email address and password created by your administrator.</p>
            
            <form onSubmit={handle} className="space-y-3 sm:space-y-4">
              <div>
                <label className="label text-xs sm:text-sm">Email</label>
                <input 
                  className="input text-sm sm:text-base py-2 sm:py-2.5 px-3 sm:px-4" 
                  type="email"
                  autoComplete="email"
                  placeholder="name@example.com"
                  value={email}
                  onChange={e=>setEmail(e.target.value)}
                  required
                />
              </div>
              <div>
                <label className="label text-xs sm:text-sm">Password</label>
                <input 
                  className="input text-sm sm:text-base py-2 sm:py-2.5 px-3 sm:px-4" 
                  type="password" 
                  placeholder="Password"
                  autoComplete="current-password"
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
                {loading ? 'Signing in…' : 'Sign in'}
              </button>
            </form>
          </div>
        </div>
      </div>
    </div>
  )
}
