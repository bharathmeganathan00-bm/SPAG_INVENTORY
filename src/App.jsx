import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom'
import { AuthProvider, useAuth } from './context/AuthContext'
import { BusinessProvider } from './context/BusinessContext'
import { SERVICE_TEAM_ROLES } from './lib/roles'
import Layout from './components/Layout'
import Login      from './pages/Login'
import Dashboard  from './pages/Dashboard'
import Inventory  from './pages/Inventory'
import Sales      from './pages/Sales'
import Vendors    from './pages/Vendors'
import VendorPayments from './pages/VendorPayments'
import Jobs       from './pages/Jobs'
import TechTracker from './pages/TechTracker'
import Analytics  from './pages/Analytics'
import Customers  from './pages/Customers'
import EMI        from './pages/EMI'
import Updates    from './pages/Updates'
import Users      from './pages/Users'
import JobHistory from './pages/JobHistory'
import JobReports from './pages/JobReports'
import Attendance from './pages/Attendance'
import QRScanner from './pages/QRScanner'
import AttendanceTracker from './pages/AttendanceTracker'
import AttendanceDashboard from './pages/AttendanceDashboard'
import LeavePermission from './pages/LeavePermission'
import Enquiry from './pages/Enquiry'
import NextService from './pages/NextService'
import Warranty from './pages/Warranty'
import Settings from './pages/Settings'
import TenantControl from './pages/TenantControl'
import PlatformSettings from './pages/PlatformSettings'
import TenantActivity from './pages/TenantActivity'

function Protected({ children, roles }) {
  const { user, loading } = useAuth()
  const { pathname } = useLocation()
  if (loading) return <div className="min-h-screen flex items-center justify-center text-gray-500">Loading…</div>
  if (!user) return <Navigate to="/login" replace />
  if (user.platformOwner && !['/tenant-control', '/tenant-activity', '/owner-settings'].includes(pathname)) {
    return <Navigate to="/tenant-activity" replace />
  }
  if (roles && !roles.includes(user.role) && !user.platformOwner) return <Navigate to="/" replace />
  return children
}

function PlatformOwnerOnly({ children }) {
  const { user, loading } = useAuth()
  if (loading) return <div className="min-h-screen flex items-center justify-center text-gray-500">Loading…</div>
  if (!user) return <Navigate to="/login" replace />
  if (!user.platformOwner) return <Navigate to="/" replace />
  return children
}

function AppRoutes() {
  const { user } = useAuth()
  return (
    <Routes>
      <Route path="/login" element={user ? <Navigate to="/" replace /> : <Login />} />
      
      {/* Protected attendance marking - requires login */}
      <Route path="/attendance" element={<Protected><Attendance /></Protected>} />
      
      {/* Public QR scanner route - can scan, then redirects to /attendance */}
      <Route path="/qr-scanner" element={<QRScanner />} />
      
      <Route path="/" element={<Protected><Layout /></Protected>}>
        <Route index element={user?.platformOwner ? <Navigate to="/tenant-activity" replace /> : <Dashboard />} />
        <Route path="sales"      element={<Protected roles={['admin','manager']}><Sales /></Protected>} />
        <Route path="vendors"    element={<Protected roles={['admin','manager']}><Vendors /></Protected>} />
        <Route path="vendor-products" element={<Protected roles={['admin','manager']}><Vendors productsOnly /></Protected>} />
        <Route path="vendors/:vendorId" element={<Protected roles={['admin','manager']}><VendorPayments /></Protected>} />
        <Route path="vendor-payments" element={<Protected roles={['admin','manager']}><VendorPayments /></Protected>} />
        <Route path="inventory"  element={<Protected roles={['admin','manager']}><Inventory /></Protected>} />
        <Route path="jobs"       element={<Jobs />} />
        <Route path="tracker"    element={<Protected roles={['admin', 'manager', ...SERVICE_TEAM_ROLES]}><TechTracker /></Protected>} />
        <Route path="analytics"  element={<Protected roles={['admin','manager']}><Analytics /></Protected>} />
        <Route path="customers"  element={<Customers />} />
        <Route path="next-service" element={<NextService />} />
        <Route path="warranty" element={<Protected roles={['admin', 'manager', ...SERVICE_TEAM_ROLES]}><Warranty /></Protected>} />
        <Route path="settings" element={<Protected roles={['admin']}><Settings /></Protected>} />
        <Route path="tenant-control" element={<PlatformOwnerOnly><TenantControl /></PlatformOwnerOnly>} />
        <Route path="tenant-activity" element={<PlatformOwnerOnly><TenantActivity /></PlatformOwnerOnly>} />
        <Route path="owner-settings" element={<PlatformOwnerOnly><PlatformSettings /></PlatformOwnerOnly>} />
        <Route path="emi"        element={<EMI />} />
        <Route path="updates"    element={<Protected roles={['admin','manager']}><Updates /></Protected>} />
        <Route path="users"      element={<Protected roles={['admin','manager']}><Users /></Protected>} />
        <Route path="jobhistory" element={<Protected roles={['admin','manager']}><JobHistory /></Protected>} />
        <Route path="jobreports" element={<Protected roles={['admin','manager']}><JobReports /></Protected>} />
        <Route path="enquiry" element={<Protected roles={['admin','manager']}><Enquiry /></Protected>} />
        {/* Attendance tracking route - requires authentication */}
        <Route path="attendance-tracker" element={<Protected roles={['admin','manager']}><AttendanceTracker /></Protected>} />
        {/* Attendance Dashboard - admin can mark attendance for technicians */}
        <Route path="attendance-dashboard" element={<Protected roles={['admin','manager']}><AttendanceDashboard /></Protected>} />
        {/* Leave & Permission - accessible to all authenticated users */}
        <Route path="leave-permission" element={<Protected><LeavePermission /></Protected>} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}

export default function App() {
  return (
    <AuthProvider>
      <BusinessProvider>
        <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
          <AppRoutes />
        </BrowserRouter>
      </BusinessProvider>
    </AuthProvider>
  )
}
