// Quick utility to generate QR codes for attendance
// Install: npm install qrcode

const QRCode = require('qrcode');
const fs = require('fs');
const path = require('path');

/**
 * Generate QR code for attendance page
 * @param {string} baseUrl - Your domain URL (e.g., https://example.com)
 * @param {string} location - Location name (e.g., "Main Entrance")
 * @param {string} outputDir - Directory to save QR codes
 */
async function generateAttendanceQR(baseUrl, location, outputDir = './public/qr-codes') {
  try {
    // Create output directory if it doesn't exist
    if (!fs.existsSync(outputDir)) {
      fs.mkdirSync(outputDir, { recursive: true });
    }

    const url = `${baseUrl}/attendance`;
    const filename = `${location.replace(/\s+/g, '-').toLowerCase()}-qr.png`;
    const filepath = path.join(outputDir, filename);

    // Generate QR code with styling
    await QRCode.toFile(filepath, url, {
      width: 400,
      margin: 2,
      color: {
        dark: '#000000',
        light: '#FFFFFF'
      },
      type: 'image/png',
      quality: 0.95
    });

    console.log(`✓ QR code generated: ${filepath}`);
    console.log(`  Location: ${location}`);
    console.log(`  URL: ${url}`);
    return filepath;
  } catch (error) {
    console.error(`Error generating QR code: ${error.message}`);
    throw error;
  }
}

/**
 * Batch generate QR codes for multiple locations
 * @param {string} baseUrl - Your domain URL
 * @param {array} locations - Array of location names
 */
async function generateBatchQR(baseUrl, locations) {
  console.log('🔄 Generating QR codes for multiple locations...\n');

  for (const location of locations) {
    try {
      await generateAttendanceQR(baseUrl, location);
    } catch (error) {
      console.error(`Failed for ${location}: ${error.message}`);
    }
  }

  console.log('\n✓ Batch QR code generation complete!');
}

// Example usage:
// generateAttendanceQR('https://your-domain.com', 'Main Entrance');
// generateBatchQR('https://your-domain.com', ['Main Entrance', 'HR Department', 'Tech Lab', 'Meeting Room 1']);

module.exports = { generateAttendanceQR, generateBatchQR };
