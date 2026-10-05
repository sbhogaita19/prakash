#!/usr/bin/env node
// Fails if the built APK's merged manifest holds any health permission other than READ_STEPS,
// or any permission outside the allow-list. Usage: node scripts/check-manifest.mjs <apk>
import { execFileSync } from 'node:child_process';
const apk = process.argv[2]; if (!apk) { console.error('usage: check-manifest.mjs <apk>'); process.exit(1); }
const aapt2 = (process.env.ANDROID_HOME || process.env.HOME + '/Library/Android/sdk') + '/build-tools/36.0.0/aapt2';
const out = execFileSync(aapt2, ['dump', 'permissions', apk], { encoding: 'utf8' });
const perms = [...out.matchAll(/(?:uses-permission|permission): name='([^']+)'/g)].map(m => m[1]);
const ALLOWED = new Set(['android.permission.INTERNET', 'android.permission.CAMERA', 'android.permission.RECORD_AUDIO', 'android.permission.MODIFY_AUDIO_SETTINGS', 'android.permission.POST_NOTIFICATIONS', 'android.permission.health.READ_STEPS', 'android.permission.ACCESS_NETWORK_STATE', 'android.permission.ACCESS_COARSE_LOCATION', 'android.permission.FOREGROUND_SERVICE', 'android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK', 'android.permission.WAKE_LOCK']);   // 1.19.3: talks keep playing with the screen off   // COARSE_LOCATION (1.18.0): optional, approximate only; FINE and BACKGROUND stay forbidden   // ACCESS_NETWORK_STATE arrived with Google sign-in (1.17.0): a normal permission, no prompt
const own = p => /\.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION$/.test(p);
const bad = perms.filter(p => !ALLOWED.has(p) && !own(p));
console.log('permissions:', perms.filter(p => !own(p)).join(', '));
if (bad.length) { console.error('NOT ALLOWED:', bad.join(', ')); process.exit(2); }
if (perms.some(p => /health\..*WRITE/.test(p))) { console.error('a health WRITE permission is present'); process.exit(2); }
if (!perms.includes('android.permission.health.READ_STEPS')) { console.error('READ_STEPS is missing'); process.exit(2); }
console.log('OK: read-only steps; nothing else.');
