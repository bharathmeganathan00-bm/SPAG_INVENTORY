// Generate QR Code for Attendance Page
import QRCode from 'qrcode';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Configuration
const attendancePageUrl = 'http://localhost:5173/attendance'; // Change this for production
const outputDir = path.join(__dirname, 'public', 'qr-codes');
const filename = 'attendance-qr-code.png';

// Create directory if it doesn't exist
if (!fs.existsSync(outputDir)) {
  fs.mkdirSync(outputDir, { recursive: true });
}

const filepath = path.join(outputDir, filename);

// Generate QR Code
QRCode.toFile(
  filepath,
  attendancePageUrl,
  {
    width: 400,
    margin: 2,
    errorCorrectionLevel: 'H',
    type: 'image/png',
    quality: 0.95,
    color: {
      dark: '#000000',
      light: '#FFFFFF'
    }
  },
  (err) => {
    if (err) {
      console.error('❌ Error generating QR code:', err);
      process.exit(1);
    }
    console.log('✅ QR Code Generated Successfully!');
    console.log('📁 File:', filepath);
    console.log('🔗 URL:', attendancePageUrl);
    console.log('📏 Size: 400x400 pixels (4x4 inches at 100 DPI)');
    console.log('\n📋 Instructions:');
    console.log('1. Open: ' + filepath);
    console.log('2. Print this QR code (4x4 inches recommended)');
    console.log('3. Laminate for durability');
    console.log('4. Place at office entrance');
    console.log('5. Technicians scan with phone camera');
    console.log('6. Opens attendance page automatically');
    console.log('7. Click "Open Scanner" to scan another QR');
    console.log('\n✨ All done! QR code is ready to use.');
  }
);
