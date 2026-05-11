// Test data setup for Attendance System
// Use this to populate sample attendance data for testing
// This file should NOT be used in production

const { supabase } = require('./src/lib/supabase.js');

/**
 * Generate sample attendance data for testing
 * @param {number} daysBack - How many days of data to generate (default: 7)
 * @param {number} employeesCount - How many employees (default: 10)
 * @param {number} attendanceRate - Percentage of possible attendance (default: 85)
 */
async function generateTestData(daysBack = 7, employeesCount = 10, attendanceRate = 85) {
  try {
    console.log('🔄 Generating test attendance data...');

    const employees = [
      { name: 'Alice Johnson', id: 'EMP001' },
      { name: 'Bob Smith', id: 'EMP002' },
      { name: 'Carol Davis', id: 'EMP003' },
      { name: 'David Wilson', id: 'EMP004' },
      { name: 'Eva Martinez', id: 'EMP005' },
      { name: 'Frank Brown', id: 'EMP006' },
      { name: 'Grace Lee', id: 'EMP007' },
      { name: 'Henry Taylor', id: 'EMP008' },
      { name: 'Isabel Garcia', id: 'EMP009' },
      { name: 'Jack Anderson', id: 'EMP010' },
    ];

    const dataToInsert = [];

    // Generate data for each day
    for (let day = daysBack; day >= 1; day--) {
      const date = new Date();
      date.setDate(date.getDate() - day);
      const dateStr = date.toISOString().split('T')[0];

      // For each employee
      for (let i = 0; i < employees.length; i++) {
        // Randomly decide if employee marks attendance
        const shouldMark = Math.random() * 100 < attendanceRate;

        if (shouldMark) {
          // Random check-in time between 8 AM and 11 AM
          const hour = 8 + Math.floor(Math.random() * 3);
          const minute = Math.floor(Math.random() * 60);
          const second = Math.floor(Math.random() * 60);

          const checkInTime = new Date(date);
          checkInTime.setHours(hour, minute, second);

          dataToInsert.push({
            employee_name: employees[i].name,
            employee_id: employees[i].id,
            check_in_time: checkInTime.toISOString(),
            attendance_date: dateStr,
          });
        }
      }
    }

    if (dataToInsert.length === 0) {
      console.log('⚠️  No data to insert. Adjust attendance rate.');
      return;
    }

    // Insert in batches to avoid overloading
    const batchSize = 50;
    for (let i = 0; i < dataToInsert.length; i += batchSize) {
      const batch = dataToInsert.slice(i, i + batchSize);
      
      const { error } = await supabase
        .from('attendance')
        .insert(batch);

      if (error) {
        // Ignore duplicate key errors - might happen if retrying
        if (error.message.includes('duplicate')) {
          console.log('⚠️  Some duplicates skipped (expected)');
        } else {
          throw error;
        }
      }

      console.log(`✓ Inserted batch ${Math.ceil((i + batchSize) / batchSize)}`);
    }

    console.log(`\n✅ Test data generation complete!`);
    console.log(`   Total records: ${dataToInsert.length}`);
    console.log(`   Days: ${daysBack}`);
    console.log(`   Employees: ${employees.length}`);
    console.log(`   Attendance rate: ${attendanceRate}%`);
  } catch (error) {
    console.error('❌ Error generating test data:', error);
    throw error;
  }
}

/**
 * Clear all attendance data (use with caution!)
 */
async function clearTestData() {
  try {
    console.log('⚠️  Clearing all attendance data...');

    const { error } = await supabase
      .from('attendance')
      .delete()
      .neq('id', -1); // Deletes all records

    if (error) throw error;

    console.log('✅ All attendance data cleared!');
  } catch (error) {
    console.error('❌ Error clearing data:', error);
    throw error;
  }
}

/**
 * Get statistics about current attendance data
 */
async function getAttendanceStats() {
  try {
    console.log('📊 Fetching attendance statistics...');

    const { data, error } = await supabase
      .from('attendance')
      .select('*');

    if (error) throw error;

    if (!data || data.length === 0) {
      console.log('📭 No attendance records found');
      return;
    }

    // Calculate stats
    const uniqueEmployees = new Set(data.map(a => a.employee_id));
    const uniqueDates = new Set(data.map(a => a.attendance_date));
    const earliestDate = data.reduce((min, a) => 
      a.attendance_date < min ? a.attendance_date : min, 
      data[0].attendance_date
    );
    const latestDate = data.reduce((max, a) => 
      a.attendance_date > max ? a.attendance_date : max, 
      data[0].attendance_date
    );

    console.log('\n📊 Attendance Statistics:');
    console.log(`   Total records: ${data.length}`);
    console.log(`   Unique employees: ${uniqueEmployees.size}`);
    console.log(`   Days tracked: ${uniqueDates.size}`);
    console.log(`   Date range: ${earliestDate} to ${latestDate}`);
    console.log(`   Avg records per day: ${(data.length / uniqueDates.size).toFixed(1)}`);
  } catch (error) {
    console.error('❌ Error fetching statistics:', error);
    throw error;
  }
}

/**
 * Insert a single test record (for manual testing)
 */
async function addTestRecord(name = 'Test Employee', id = 'TEST001') {
  try {
    console.log(`📝 Adding test record: ${name} (${id})`);

    const { data, error } = await supabase
      .from('attendance')
      .insert([
        {
          employee_name: name,
          employee_id: id,
          check_in_time: new Date().toISOString(),
          attendance_date: new Date().toISOString().split('T')[0],
        },
      ])
      .select();

    if (error) {
      if (error.message.includes('duplicate')) {
        console.log('⚠️  Employee already marked today');
      } else {
        throw error;
      }
    } else {
      console.log('✅ Test record added successfully!');
      console.log(`   Name: ${data[0].employee_name}`);
      console.log(`   ID: ${data[0].employee_id}`);
      console.log(`   Time: ${data[0].check_in_time}`);
    }
  } catch (error) {
    console.error('❌ Error adding test record:', error);
    throw error;
  }
}

// Export for use in other files
module.exports = {
  generateTestData,
  clearTestData,
  getAttendanceStats,
  addTestRecord,
};

// If running directly from command line:
// npx node src/lib/testDataSetup.js

// Examples:
// generateTestData(7, 10, 85)  - 7 days, 10 employees, 85% attendance
// clearTestData()               - Delete all test data
// getAttendanceStats()          - View current statistics
// addTestRecord('John', 'EMP123') - Add single record
