// Attendance utility functions for Supabase operations
import { supabase } from './supabase';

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
    const today = new Date().toISOString().split('T')[0];

    const { data, error } = await supabase
      .from('attendance')
      .select('*')
      .eq('attendance_date', today)
      .order('check_in_time', { ascending: false });

    if (error) throw error;
    return data || [];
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
    return data || [];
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
    return data || [];
  } catch (error) {
    console.error('Error fetching employee attendance:', error);
    throw error;
  }
};

/**
 * Format time for display
 * @param {string} timestamp - ISO timestamp
 * @returns {string} - Formatted time (HH:MM:SS)
 */
export const formatTime = (timestamp) => {
  const date = new Date(timestamp);
  return date.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
};

/**
 * Format date for display
 * @param {string} dateString - Date string (YYYY-MM-DD)
 * @returns {string} - Formatted date
 */
export const formatDate = (dateString) => {
  const date = new Date(dateString + 'T00:00:00');
  return date.toLocaleDateString('en-IN', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
};

/**
 * Get today's date in YYYY-MM-DD format
 * @returns {string} - Today's date
 */
export const getTodayDate = () => {
  return new Date().toISOString().split('T')[0];
};
