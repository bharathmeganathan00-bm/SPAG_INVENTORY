// Generate START and END QR Codes for Technician Attendance Tracking
import QRCode from 'qrcode';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Configuration
const baseUrl = process.env.BASE_URL || 'http://localhost:5173';
const outputDir = path.join(__dirname, 'public', 'qr-codes');

// QR Code data - these contain the action type and route
const qrCodes = [
  {
    name: 'attendance-start-qr.png',
    data: JSON.stringify({
      action: 'START_ATTENDANCE',
      timestamp: new Date().toISOString(),
      url: `${baseUrl}/attendance?action=start&type=technician`
    }),
    label: '📍 START ATTENDANCE'
  },
  {
    name: 'attendance-end-qr.png',
    data: JSON.stringify({
      action: 'END_ATTENDANCE',
      timestamp: new Date().toISOString(),
      url: `${baseUrl}/attendance?action=end&type=technician`
    }),
    label: '🏁 END ATTENDANCE'
  }
];

// QR Code options
const qrOptions = {
  width: 400,
  margin: 2,
  errorCorrectionLevel: 'H',
  type: 'image/png',
  quality: 0.95,
  color: {
    dark: '#000000',
    light: '#FFFFFF'
  }
};

// Create directory if it doesn't exist
if (!fs.existsSync(outputDir)) {
  fs.mkdirSync(outputDir, { recursive: true });
  console.log(`✅ Created directory: ${outputDir}`);
}

// Generate QR codes
async function generateQRCodes() {
  console.log('\n🚀 Starting QR Code Generation...\n');
  console.log('═'.repeat(60));

  let successCount = 0;
  let errorCount = 0;

  for (const qr of qrCodes) {
    try {
      const filepath = path.join(outputDir, qr.name);
      
      await QRCode.toFile(filepath, qr.data, qrOptions);
      
      console.log(`\n✅ ${qr.label}`);
      console.log(`   📁 File: ${filepath}`);
      console.log(`   💾 Size: 400x400 pixels`);
      console.log(`   📋 Data encoded: ${qr.data.substring(0, 50)}...`);
      
      successCount++;
    } catch (error) {
      console.error(`\n❌ Error generating ${qr.label}:`);
      console.error(`   ${error.message}`);
      errorCount++;
    }
  }

  console.log('\n' + '═'.repeat(60));
  console.log('\n📊 Generation Summary:');
  console.log(`   ✅ Success: ${successCount}/${qrCodes.length}`);
  console.log(`   ❌ Errors: ${errorCount}/${qrCodes.length}`);
  console.log(`\n📂 Output Directory: ${outputDir}`);
  console.log(`\n📋 Instructions for Use:`);
  console.log(`   1. Files are saved in: ${outputDir}`);
  console.log(`   2. Print both QR codes (4x4 inches recommended at 100 DPI)`);
  console.log(`   3. Laminate the printed QR codes for durability`);
  console.log(`   4. Place START QR code at office/job entry point`);
  console.log(`   5. Place END QR code at office/job exit point`);
  console.log(`\n🔍 Testing:`);
  console.log(`   • Scan START QR to begin attendance`);
  console.log(`   • Scan END QR to end attendance`);
  console.log(`   • Timer will automatically calculate duration\n`);
  
  if (successCount === qrCodes.length) {
    console.log('✨ All QR codes generated successfully!\n');
    process.exit(0);
  } else {
    console.error('⚠️ Some QR codes failed to generate.\n');
    process.exit(1);
  }
}

// Run generation
generateQRCodes().catch((error) => {
  console.error('Fatal error:', error);
  process.exit(1);
});
