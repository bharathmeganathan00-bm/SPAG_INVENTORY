// Attendance utility functions for Supabase operations
import { supabase } from './supabase';
import { SERVICE_TEAM_ROLES } from './roles';

const CHECKOUT_LOG_PAGE_SIZE = 500;

export const fetchCheckoutLogs = async ({ startAt, endAt, technicianId } = {}) => {
  const rows = [];

  for (let offset = 0; ; offset += CHECKOUT_LOG_PAGE_SIZE) {
    let query = supabase
      .from('checkout_logs')
      .select('*')
      .order('check_in_time', { ascending: false })
      .range(offset, offset + CHECKOUT_LOG_PAGE_SIZE - 1);

    if (startAt) query = query.gte('check_in_time', startAt);
    if (endAt) query = query.lt('check_in_time', endAt);
    if (technicianId) query = query.eq('technician_id', technicianId);

    const { data, error } = await query;
    if (error) throw error;

    rows.push(...(data || []));
    if (!data || data.length < CHECKOUT_LOG_PAGE_SIZE) return rows;
  }
};

/**
 * Check if employee already marked attendance today
 * @param {string} employeeId - Employee ID
 * @returns {Promise<boolean>} - True if already marked, false otherwise
 */
export const checkAttendanceAlreadyMarked = async (employeeId) => {
  try {
    const today = new Date().toISOString().split('T')[0];
    
    const { data, error } = await supabase
      .from('attendance')
      .select('id')
      .eq('employee_id', employeeId)
      .eq('attendance_date', today)
      .limit(1);

    if (error) throw error;
    return data && data.length > 0;
  } catch (error) {
    console.error('Error checking attendance:', error);
    throw error;
  }
};

/**
 * Enrich technician records with proper user names from users table
 * @param {array} data - Records with technician IDs
 * @param {string} idField - Field name containing the user ID (e.g., 'technician_id')
 * @param {string} nameField - Field name to populate with user name (e.g., 'technician_name')
 * @returns {Promise<array>} - Enriched records with updated names
 */
export const enrichTechnicianNamesFromIds = async (data, idField, nameField) => {
  try {
    if (!data || data.length === 0) return data;

    // Get unique IDs
    const uniqueIds = [...new Set(data.map(item => item[idField]))];
    
    // Fetch user data from app_users table
    const { data: users, error } = await supabase
      .from('app_users')
      .select('id, name')
      .in('id', uniqueIds);

    if (error) {
      console.error('Error fetching user names for enrichment:', error);
      return data; // Return original data if fetch fails
    }

    // Create user map
    const userMap = {};
    users?.forEach(user => {
      userMap[user.id] = user.name || user.email || 'Unknown User';
    });

    // Enrich data
    const enrichedData = data.map(item => ({
      ...item,
      [nameField]: userMap[item[idField]] || item[nameField] || 'Unknown'
    }));

    return enrichedData;
  } catch (error) {
    console.error('Error enriching technician names:', error);
    return data; // Return original data if enrichment fails
  }
};

/**
 * Enrich attendance records with proper user names from users table
 * @param {array} attendanceData - Attendance records
 * @returns {Promise<array>} - Enriched attendance records with employee_name from users
 */
export const enrichAttendanceWithUserNames = async (attendanceData) => {
  try {
    if (!attendanceData || attendanceData.length === 0) return attendanceData;

    // Get unique employee IDs
    const employeeIds = [...new Set(attendanceData.map(a => a.employee_id))];
    console.log('🔍 Enriching attendance - Employee IDs:', employeeIds);
    
    // Fetch user data from app_users table
    const { data: users, error } = await supabase
      .from('app_users')
      .select('id, name')
      .in('id', employeeIds);

    if (error) {
      console.error('❌ Error fetching user names:', error);
      return attendanceData; // Return original data if user fetch fails
    }

    console.log('✅ Fetched users:', users);

    // Create a map of user ID to name
    const userMap = {};
    users?.forEach(user => {
      userMap[user.id] = user.name || user.email || 'Unknown User';
    });

    console.log('📋 User map:', userMap);

    // Enrich attendance data with proper names
    const enrichedData = attendanceData.map(record => ({
      ...record,
      employee_name: userMap[record.employee_id] || record.employee_name || 'Unknown'
    }));

    console.log('✨ Enriched attendance data:', enrichedData);
    return enrichedData;
  } catch (error) {
    console.error('Error enriching attendance with user names:', error);
    return attendanceData; // Return original data if enrichment fails
  }
};

/**
 * Mark attendance for an employee
 * @param {string} employeeName - Employee name
 * @param {string} employeeId - Employee ID
 * @returns {Promise<object>} - Attendance record
 */
export const markAttendance = async (employeeName, employeeId) => {
  try {
    // Check if already marked
    const isMarked = await checkAttendanceAlreadyMarked(employeeId);
    if (isMarked) {
      throw new Error('Attendance already marked today');
    }

    // Insert new attendance record
    const { data, error } = await supabase
      .from('attendance')
      .insert([
        {
          employee_name: employeeName,
          employee_id: employeeId,
          check_in_time: new Date().toISOString(),
          attendance_date: new Date().toISOString().split('T')[0],
        },
      ])
      .select();

    if (error) throw error;
    return data[0];
  } catch (error) {
    console.error('Error marking attendance:', error);
    throw error;
  }
};

/**
 * Get today's attendance records
 * @returns {Promise<array>} - Array of attendance records
 */
export const getTodayAttendance = async () => {
  try {
    const today = getTodayDate();

    const { data, error } = await supabase
      .from('attendance')
      .select('*')
      .eq('attendance_date', today)
      .order('check_in_time', { ascending: false });

    if (error) throw error;
    
    console.log('📅 Raw attendance data from DB:', data);
    
    // Enrich with user names
    const enrichedData = await enrichAttendanceWithUserNames(data || []);
    console.log('✅ Final enriched attendance returned to component:', enrichedData);
    return enrichedData;
  } catch (error) {
    console.error('Error fetching today attendance:', error);
    throw error;
  }
};

/**
 * Get attendance records for a specific date range
 * @param {string} startDate - Start date (YYYY-MM-DD)
 * @param {string} endDate - End date (YYYY-MM-DD)
 * @returns {Promise<array>} - Array of attendance records
 */
export const getAttendanceByDateRange = async (startDate, endDate) => {
  try {
    const { data, error } = await supabase
      .from('attendance')
      .select('*')
      .gte('attendance_date', startDate)
      .lte('attendance_date', endDate)
      .order('attendance_date', { ascending: false })
      .order('check_in_time', { ascending: false });

    if (error) throw error;
    
    // Enrich with user names
    const enrichedData = await enrichAttendanceWithUserNames(data || []);
    return enrichedData;
  } catch (error) {
    console.error('Error fetching attendance by date range:', error);
    throw error;
  }
};

/**
 * Get attendance for a specific employee
 * @param {string} employeeId - Employee ID
 * @returns {Promise<array>} - Array of attendance records
 */
export const getEmployeeAttendance = async (employeeId) => {
  try {
    const { data, error } = await supabase
      .from('attendance')
      .select('*')
      .eq('employee_id', employeeId)
      .order('attendance_date', { ascending: false });

    if (error) throw error;
    
    // Enrich with user names
    const enrichedData = await enrichAttendanceWithUserNames(data || []);
    return enrichedData;
  } catch (error) {
    console.error('Error fetching employee attendance:', error);
    throw error;
  }
};

/**
 * Format time for display in IST (Indian Standard Time)
 * @param {string} timestamp - ISO timestamp
 * @returns {string} - Formatted time (HH:MM:SS) in IST
 */
export const formatTime = (timestamp) => {
  if (!timestamp) return '—';
  try {
    // Always render in IST regardless of the device's timezone
    return new Date(timestamp).toLocaleTimeString('en-IN', {
      timeZone: 'Asia/Kolkata',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
  } catch (error) {
    console.error('Error formatting time:', error);
    return '—';
  }
};

/**
 * Format date for display in IST
 * @param {string} dateString - Date string (YYYY-MM-DD)
 * @returns {string} - Formatted date
 */
export const formatDate = (dateString) => {
  if (!dateString) return '—';
  const date = new Date(dateString + 'T00:00:00');
  return date.toLocaleDateString('en-IN', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    timeZone: 'Asia/Kolkata'
  });
};

/**
 * Get today's date in YYYY-MM-DD format in IST
 * @returns {string} - Today's date in IST
 */
export const getTodayDate = () => {
  // Get current time in IST timezone
  const now = new Date();
  const formatter = new Intl.DateTimeFormat('en-CA', { 
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  });
  return formatter.format(now);
};

// ============================================================
// QR-BASED TECHNICIAN ATTENDANCE TRACKING FUNCTIONS
// ============================================================

const toAttendanceDashboardRecord = record => {
  const totalMinutes = record.check_out_time
    ? calculateTotalMinutes(record.check_in_time, record.check_out_time)
    : null
  return {
    id: record.id,
    technician_id: record.technician_id || '',
    technician_name: record.technician_name || 'Unknown',
    branch: record.branch || 'HEAD_OFFICE',
    attendance_date: getTodayDateForTimestamp(record.check_in_time),
    start_time: record.check_in_time,
    end_time: record.check_out_time || null,
    total_minutes: totalMinutes,
    total_hours: totalMinutes === null ? null : Number((totalMinutes / 60).toFixed(2)),
    status: record.check_out_time ? 'Completed' : 'Working',
  }
}

const getTodayDateForTimestamp = timestamp => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kolkata',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
}).format(new Date(timestamp))

const getCheckoutLogsForDate = async date => {
  const start = new Date(`${date}T00:00:00+05:30`)
  const end = new Date(start)
  end.setUTCDate(end.getUTCDate() + 1)
  const { data, error } = await supabase
    .from('checkout_logs')
    .select('*')
    .gte('check_in_time', start.toISOString())
    .lt('check_in_time', end.toISOString())
    .order('check_in_time', { ascending: false })
  if (error) throw error
  return (data || []).map(toAttendanceDashboardRecord)
}

/**
 * Start attendance by scanning START QR code
 * @param {string} technicianId - Technician ID
 * @param {string} technicianName - Technician name
 * @param {string} branch - Branch name (optional)
 * @returns {Promise<object>} - Created attendance record
 */
export const startAttendanceQR = async (technicianId, technicianName, branch = 'HEAD_OFFICE') => {
  try {
    const today = getTodayDate();
    
    // Validation: Check if technician already has active session
    const activeSession = await getActiveTechnicianSession(technicianId);
    if (activeSession) {
      throw new Error('⚠️ Technician already has an active session. Must end previous session first.');
    }

    // Validation: Check for any session already started today (prevent duplicate)
    const { data: todaySessions, error: checkError } = await supabase
      .from('technician_attendance_tracking')
      .select('*')
      .eq('technician_id', technicianId)
      .eq('attendance_date', today);

    if (checkError) throw checkError;

    // If there's already a completed session today, that's ok. But if there's any started session, it's not ok.
    const startedToday = todaySessions?.some(s => s.start_time && (!s.end_time || s.status === 'Working'));
    if (startedToday) {
      throw new Error('⚠️ You already have a session started today. End it before starting a new one.');
    }

    const currentTime = new Date().toISOString();

    // Create new attendance record
    const { data, error } = await supabase
      .from('technician_attendance_tracking')
      .insert([
        {
          technician_id: technicianId,
          technician_name: technicianName,
          branch: branch,
          attendance_date: today,
          start_time: currentTime,
          start_qr_scanned_at: currentTime,
          status: 'Working',
        },
      ])
      .select();

    if (error) throw error;
    
    console.log(`✅ Attendance started for ${technicianName} at ${formatTime(currentTime)} - Timing Started!`);
    return data[0];
  } catch (error) {
    console.error('Error starting attendance:', error);
    throw error;
  }
};

/**
 * End attendance by scanning END QR code
 * @param {string} technicianId - Technician ID
 * @returns {Promise<object>} - Updated attendance record with duration
 */
export const endAttendanceQR = async (technicianId) => {
  try {
    // Get active session
    const activeSession = await getActiveTechnicianSession(technicianId);
    if (!activeSession) {
      throw new Error('No active session found. Must scan START QR first.');
    }

    const currentTime = new Date().toISOString();

    // Update the attendance record
    const { data: updateData, error: updateError } = await supabase
      .from('technician_attendance_tracking')
      .update({
        end_time: currentTime,
        end_qr_scanned_at: currentTime,
        status: 'Completed',
      })
      .eq('id', activeSession.id)
      .select();

    if (updateError) throw updateError;

    // Fetch the updated record again to get trigger-calculated values (total_minutes, total_hours)
    // This ensures we have the calculated duration values
    const { data: fetchData, error: fetchError } = await supabase
      .from('technician_attendance_tracking')
      .select('*')
      .eq('id', activeSession.id)
      .single();

    if (fetchError) throw fetchError;

    console.log(`✅ Attendance ended for ${activeSession.technician_name} - Duration: ${formatDuration(fetchData.total_minutes)}`);
    return fetchData;
  } catch (error) {
    console.error('Error ending attendance:', error);
    throw error;
  }
};

/**
 * Get active session for a technician
 * @param {string} technicianId - Technician ID
 * @returns {Promise<object|null>} - Active session or null
 */
export const getActiveTechnicianSession = async (technicianId) => {
  try {
    const today = getTodayDate();

    const { data, error } = await supabase
      .from('technician_attendance_tracking')
      .select('*')
      .eq('technician_id', technicianId)
      .eq('attendance_date', today)
      .eq('status', 'Working')
      .single();

    if (error && error.code !== 'PGRST116') {
      // PGRST116 is "no rows found" error
      throw error;
    }

    return data || null;
  } catch (error) {
    console.error('Error getting active session:', error);
    return null;
  }
};

/**
 * Get today's attendance for a technician
 * @param {string} technicianId - Technician ID
 * @returns {Promise<array>} - Array of attendance records
 */
export const getTodayTechnicianAttendance = async (technicianId) => {
  try {
    const today = getTodayDate();

    const { data, error } = await supabase
      .from('technician_attendance_tracking')
      .select('*')
      .eq('technician_id', technicianId)
      .eq('attendance_date', today)
      .order('start_time', { ascending: false });

    if (error) throw error;
    return data || [];
  } catch (error) {
    console.error('Error fetching today technician attendance:', error);
    return [];
  }
};

/**
 * Get all active technicians (currently working)
 * @returns {Promise<array>} - Array of active technicians
 */
export const getActiveTechnicians = async () => {
  const rows = await getCheckoutLogsForDate(getTodayDate())
  return rows.filter(record => record.status === 'Working')
}

/**
 * Get completed attendance for today
 * @returns {Promise<array>} - Array of completed attendance records
 */
export const getCompletedAttendanceToday = async () => {
  const rows = await getCheckoutLogsForDate(getTodayDate())
  return rows.filter(record => record.status === 'Completed')
};

/**
 * Get attendance by date range for technician
 * @param {string} technicianId - Technician ID
 * @param {string} startDate - Start date (YYYY-MM-DD)
 * @param {string} endDate - End date (YYYY-MM-DD)
 * @returns {Promise<array>} - Array of attendance records
 */
export const getTechnicianAttendanceByDateRange = async (technicianId, startDate, endDate) => {
  const records = []
  const start = new Date(`${startDate}T00:00:00+05:30`)
  const end = new Date(`${endDate}T00:00:00+05:30`)
  for (const date = new Date(start); date <= end; date.setUTCDate(date.getUTCDate() + 1)) {
    records.push(...await getCheckoutLogsForDate(getTodayDateForTimestamp(date)))
  }
  return records.filter(record => record.technician_id === technicianId)
};

/**
 * Get all attendance records by date
 * @param {string} date - Date (YYYY-MM-DD)
 * @returns {Promise<array>} - Array of attendance records
 */
export const getAttendanceByDate = async (date) => {
  return getCheckoutLogsForDate(date)
};

/**
 * Get attendance summary for today
 * @returns {Promise<object>} - Attendance summary
 */
export const getAttendanceSummaryToday = async () => {
  const today = getTodayDate()
  const [records, users] = await Promise.all([
    getCheckoutLogsForDate(today),
    supabase.from('app_users').select('id').in('role', SERVICE_TEAM_ROLES).eq('status', 'active'),
  ])
  if (users.error) throw users.error
  const completedMinutes = records.reduce((sum, record) => {
    if (record.total_minutes !== null) return sum + record.total_minutes
    if (record.status === 'Working') return sum + calculateTotalMinutes(record.start_time, new Date().toISOString())
    return sum
  }, 0)
  const completedHours = records
    .filter(record => record.status === 'Completed')
    .map(record => record.total_hours || 0)
  return {
    attendance_date: today,
    total_technicians: users.data?.length || 0,
    currently_working: records.filter(record => record.status === 'Working').length,
    completed: records.filter(record => record.status === 'Completed').length,
    avg_hours_worked: completedHours.length
      ? Number((completedHours.reduce((sum, hours) => sum + hours, 0) / completedHours.length).toFixed(2))
      : 0,
    total_hours_worked: Number((completedMinutes / 60).toFixed(2)),
    days_tracked: records.length ? 1 : 0,
  }
}

/**
 * Format duration from minutes to readable format (e.g., 9h 30m)
 * @param {number} minutes - Total minutes
 * @returns {string} - Formatted duration
 */
export const formatDuration = (minutes) => {
  if (!minutes || minutes < 0) return '0m';

  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;

  if (hours === 0) return `${mins}m`;
  if (mins === 0) return `${hours}h`;
  return `${hours}h ${mins}m`;
};

/**
 * Calculate elapsed time from start time
 * @param {string} startTime - ISO timestamp
 * @returns {object} - Object with hours, minutes, and formatted string
 */
export const calculateElapsedTime = (startTime) => {
  const now = new Date();
  const start = new Date(startTime);
  const diffMs = now - start;
  const diffMins = Math.floor(diffMs / 60000);

  const hours = Math.floor(diffMins / 60);
  const minutes = diffMins % 60;

  return {
    hours,
    minutes,
    totalMinutes: diffMins,
    formatted: formatDuration(diffMins),
  };
};

/**
 * Manually calculate total minutes between start and end times
 * Used as fallback if database trigger doesn't calculate properly
 * @param {string} startTime - ISO timestamp
 * @param {string} endTime - ISO timestamp
 * @returns {number} - Total minutes
 */
export const calculateTotalMinutes = (startTime, endTime) => {
  if (!startTime || !endTime) return 0;
  
  const start = new Date(startTime);
  const end = new Date(endTime);
  const diffMs = end - start;
  const diffMins = Math.floor(diffMs / 60000);
  
  return Math.max(0, diffMins); // Ensure non-negative value
};

/**
 * Format total minutes as decimal hours
 * @param {number} minutes - Total minutes
 * @returns {string} - Formatted as "X.Xh" (e.g., "1.5h" for 90 minutes)
 */
export const formatTotalHours = (minutes) => {
  if (!minutes || minutes < 0) return '0h';
  const hours = (minutes / 60).toFixed(1);
  return `${hours}h`;
};

/**
 * Get QR scan history
 * @param {string} attendanceId - Attendance record ID
 * @returns {Promise<array>} - Array of QR scan records
 */
export const getQRScanHistory = async (attendanceId) => {
  try {
    const { data, error } = await supabase
      .from('qr_scan_history')
      .select('*')
      .eq('attendance_id', attendanceId)
      .order('scanned_at', { ascending: true });

    if (error) throw error;
    return data || [];
  } catch (error) {
    console.error('Error fetching QR scan history:', error);
    return [];
  }
};

/**
 * Check security rules before allowing QR scan
 * @param {string} technicianId - Technician ID
 * @param {string} qrType - 'START' or 'END'
 * @returns {Promise<object>} - Security check result
 */
export const checkQRSecurityRules = async (technicianId, qrType) => {
  try {
    const today = getTodayDate();

    // Get today's sessions for this technician
    const { data: sessions, error } = await supabase
      .from('technician_attendance_tracking')
      .select('*')
      .eq('technician_id', technicianId)
      .eq('attendance_date', today);

    if (error) throw error;

    // Check for START QR
    if (qrType === 'START') {
      // Rule 1: Prevent duplicate START on same day
      const existingStart = sessions?.some(s => s.start_time);
      if (existingStart) {
        return {
          allowed: false,
          reason: 'Attendance already started today. Must end previous session first.',
        };
      }

      return { allowed: true, reason: 'Can start attendance' };
    }

    // Check for END QR
    if (qrType === 'END') {
      // Rule 1: Technician must have scanned START QR first
      const activeSession = sessions?.find(s => s.status === 'Working');
      if (!activeSession) {
        return {
          allowed: false,
          reason: 'No active session found. Must scan START QR first.',
        };
      }

      return { allowed: true, reason: 'Can end attendance' };
    }

    return { allowed: false, reason: 'Invalid QR code type' };
  } catch (error) {
    console.error('Error checking security rules:', error);
    return { allowed: false, reason: 'Error validating QR code' };
  }
};

/**
 * Get technician stats for a date range
 * @param {string} technicianId - Technician ID
 * @param {string} startDate - Start date (YYYY-MM-DD)
 * @param {string} endDate - End date (YYYY-MM-DD)
 * @returns {Promise<object>} - Technician statistics
 */
export const getTechnicianStats = async (technicianId, startDate, endDate) => {
  try {
    const { data, error } = await supabase
      .from('technician_attendance_tracking')
      .select('*')
      .eq('technician_id', technicianId)
      .eq('status', 'Completed')
      .gte('attendance_date', startDate)
      .lte('attendance_date', endDate);

    if (error) throw error;

    const totalDays = data?.length || 0;
    const totalHours = data?.reduce((sum, record) => sum + (record.total_hours || 0), 0) || 0;
    const avgHours = totalDays > 0 ? (totalHours / totalDays).toFixed(2) : 0;

    return {
      totalDays,
      totalHours: totalHours.toFixed(2),
      avgHours,
      records: data || [],
    };
  } catch (error) {
    console.error('Error fetching technician stats:', error);
    return { totalDays: 0, totalHours: 0, avgHours: 0, records: [] };
  }
};
