// Integration Guide - Adding Attendance Links to Navigation

// If your Layout.jsx or sidebar uses a navigation menu, add these entries:

const attendanceMenuItems = [
  {
    name: 'Attendance Tracker',
    path: '/attendance-tracker',
    icon: '📊',
    roles: ['admin', 'manager'], // Only admins and managers can see
    description: 'View and track employee attendance'
  },
  {
    name: 'Mark Attendance',
    path: '/attendance',
    icon: '✓',
    roles: ['all'], // Public
    description: 'Mark your daily attendance'
  },
  {
    name: 'QR Scanner',
    path: '/qr-scanner',
    icon: '📱',
    roles: ['all'], // Public
    description: 'Scan QR code to mark attendance'
  }
];

// Example: Adding to Sidebar Navigation (if you have one)
// 
// In your Layout.jsx or Sidebar component:
//
// {attendanceMenuItems.map(item => (
//   <Link 
//     to={item.path} 
//     key={item.path}
//     className="nav-item"
//   >
//     <span className="icon">{item.icon}</span>
//     <span className="name">{item.name}</span>
//   </Link>
// ))}

// Example: Navbar Links
// <nav>
//   <a href="/">Dashboard</a>
//   <a href="/inventory">Inventory</a>
//   <a href="/jobs">Jobs</a>
//   <a href="/attendance-tracker">Attendance</a>  ← Add this
// </nav>

// Example: Floating Action Button for quick access
// <a href="/attendance" className="fab" title="Mark Attendance">
//   ✓
// </a>

// Example: Mobile Bottom Tab Bar
// <nav className="bottom-tabs">
//   <a href="/">Home</a>
//   <a href="/attendance">Check-in</a>
//   <a href="/profile">Profile</a>
// </nav>

// Routes already added in App.jsx:
// - /attendance           (public)
// - /qr-scanner          (public)
// - /attendance-tracker  (protected)

// Components imported in App.jsx:
// import Attendance from './pages/Attendance'
// import QRScanner from './pages/QRScanner'
// import AttendanceTracker from './pages/AttendanceTracker'

// To use attendanceUtils functions in other components:
// import {
//   markAttendance,
//   getTodayAttendance,
//   checkAttendanceAlreadyMarked,
//   formatTime,
//   formatDate,
// } from './lib/attendanceUtils'

export { attendanceMenuItems };
