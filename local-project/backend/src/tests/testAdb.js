const { execSync } = require('child_process');
const adb = 'C:\\Program Files\\BlueStacks_nxt\\HD-Adb.exe';
try {
  const out = execSync(`"${adb}" -s emulator-5554 shell getprop ro.build.version.release`, { encoding: 'utf-8', timeout: 5000 }).trim();
  console.log('Android release:', out);
} catch (e) {
  console.error('Error:', e.message);
}
