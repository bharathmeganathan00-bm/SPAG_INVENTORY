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
    <div className="min-h-screen bg-[#f2f5f6] lg:grid lg:grid-cols-2">
      <section className="relative hidden min-h-screen overflow-hidden bg-[#0c3032] px-12 py-10 text-white lg:flex lg:flex-col lg:justify-between xl:px-16">
        <div className="pointer-events-none absolute -right-36 top-24 h-[36rem] w-[36rem] rounded-full border border-white/10" />
        <div className="pointer-events-none absolute -right-20 top-40 h-[28rem] w-[28rem] rounded-full border border-white/10" />
        <div className="pointer-events-none absolute -right-4 top-56 h-[20rem] w-[20rem] rounded-full border border-white/10" />
        <div className="relative flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/20 text-[#8ad0c8]" aria-hidden="true">
            <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.8">
              <path d="M12 3.5S6.5 10 6.5 14a5.5 5.5 0 0 0 11 0c0-4-5.5-10.5-5.5-10.5Z" />
              <path d="M9.5 15.5a2.5 2.5 0 0 0 2.5 2" />
            </svg>
          </div>
          <span className="font-bold tracking-tight">H2O AQUA</span>
        </div>
        <div className="relative max-w-xl">
          <p className="mb-5 text-xs font-bold uppercase tracking-[0.2em] text-[#7cc4bb]">RO shop operations</p>
          <h1 className="text-5xl font-semibold leading-[1.08] tracking-tight xl:text-6xl">Good water.<br />Well managed.</h1>
          <p className="mt-6 max-w-md text-base leading-7 text-white/70">
            One clear view of the service work, stock, and customer care behind every clean-water install.
          </p>
          <div className="mt-10 flex items-center gap-3 text-sm text-white/75">
            <span className="text-lg text-[#7cc4bb]" aria-hidden="true">≋</span>
            Service, stock &amp; sales in sync
          </div>
        </div>
        <p className="relative text-xs text-white/50">A calmer way to run your water business.</p>
      </section>

      <section className="flex min-h-screen items-center justify-center px-5 py-10 sm:px-8">
        <div className="w-full max-w-md">
          <div className="mb-10 flex items-center gap-3 lg:hidden">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-light text-brand" aria-hidden="true">
              <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.8">
                <path d="M12 3.5S6.5 10 6.5 14a5.5 5.5 0 0 0 11 0c0-4-5.5-10.5-5.5-10.5Z" />
                <path d="M9.5 15.5a2.5 2.5 0 0 0 2.5 2" />
              </svg>
            </div>
            <span className="font-bold tracking-tight text-slate-800">H2O AQUA</span>
          </div>
          <p className="mb-3 text-xs font-bold uppercase tracking-[0.18em] text-brand">Staff portal</p>
          <h2 className="text-3xl font-semibold tracking-tight text-slate-800 sm:text-4xl">Welcome back</h2>
          <p className="mt-3 text-sm text-gray-500">Sign in with your staff account to continue.</p>

          <form onSubmit={handle} className="mt-8 space-y-5">
            <div>
              <label className="label font-semibold text-slate-600">Work email</label>
              <input
                className="input py-3"
                type="email"
                autoComplete="email"
                placeholder="name@yourshop.com"
                value={email}
                onChange={e=>setEmail(e.target.value)}
                required
              />
            </div>
            <div>
              <label className="label font-semibold text-slate-600">Password</label>
              <input
                className="input py-3"
                type="password"
                placeholder="Enter your password"
                autoComplete="current-password"
                value={pass}
                onChange={e=>setPass(e.target.value)}
                required
              />
            </div>
            {error && <p className="rounded-lg border border-red-100 bg-red-50 p-3 text-sm text-red-700">{error}</p>}
            <button
              type="submit"
              disabled={loading}
              className="btn-primary flex w-full items-center justify-center gap-2 rounded-lg py-3 font-semibold disabled:opacity-60"
            >
              {loading ? 'Signing in…' : <>Sign in <span aria-hidden="true">→</span></>}
            </button>
          </form>
          <p className="mt-10 text-center text-xs text-gray-400">Access is provided by your shop administrator.</p>
        </div>
      </section>
    </div>
  )
}
