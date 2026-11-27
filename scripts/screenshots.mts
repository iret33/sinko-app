// npm run screenshots [-- --platform ios|android] [-- --locales en-GB,ar]: the stores' screenshots, in both languages, through the demo
// (store/screenshots/demo.yaml, run by Maestro), saved as store/screenshots/<locale>/<device>/<n>-<screen>.png.
//
// The sizes the stores ask for today (checked October 2026):
//   App Store   iPhone 6.9" (1320 × 2868, required unless 6.5" is given), iPhone 6.3" (1206 × 2622, the "Dynamic Island, medium" size that is
//               now required too), iPad 13" (2064 × 2752, required because the app runs on iPad). PNG without alpha, 1 to 10 a size.
//   Google Play phone (at least 2; 4 or more at 1080 px or larger, 9:16, to be shown in recommendations: 1080 × 1920), and the large-screen
//               sets for 7" and 10" tablets (4 or more, 9:16, 1080 to 7680 px: 1080 × 1920 and 1440 × 2560 drawn at tablet densities).
//
// Needs a Release build installed or built (iOS: `npx expo run:ios --configuration Release`; Android: `npx expo run:android --variant
// release`), the iOS Simulators named below, an Android emulator or phone on adb, and Maestro (~/.maestro/bin/maestro, with JDK 17).
// Clean status bars: 9:41, full battery, full signal.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (name: string, fallback: string) => { const i = args.indexOf(name); return i >= 0 && args[i + 1] ? args[i + 1] : fallback; };
const platforms = opt('--platform', 'ios,android').split(',');
const locales = opt('--locales', 'en-GB,ar').split(',');
const only = opt('--devices', '').split(',').filter(Boolean);

const MAESTRO = process.env.MAESTRO || join(homedir(), '.maestro', 'bin', 'maestro');
const JAVA_HOME = process.env.JAVA_HOME || '/usr/local/opt/openjdk@17';
const FLOW = join(root, 'store', 'screenshots', 'demo.yaml');
const SHOTS = ['1-home', '2-apps', '3-activity', '4-devices', '5-bedtime', '6-my-box'];

interface IosDevice { dir: string; name: string; size: [number, number] }
const IOS: IosDevice[] = [
  { dir: 'iphone-6.9', name: 'iPhone 17 Pro Max', size: [1320, 2868] },
  { dir: 'iphone-6.3', name: 'iPhone 17 Pro', size: [1206, 2622] },
  { dir: 'ipad-13', name: 'iPad Pro 13-inch (M5)', size: [2064, 2752] },
];
interface AndroidProfile { dir: string; size: [number, number]; density: number }
const ANDROID: AndroidProfile[] = [
  { dir: 'android-phone', size: [1080, 1920], density: 420 },
  { dir: 'android-tablet-7', size: [1080, 1920], density: 240 },
  { dir: 'android-tablet-10', size: [1440, 2560], density: 280 },
];

/** The words the flow taps, in each language, read from the app's own strings. */
function words(lang: 'en' | 'ar'): Record<string, string> {
  const appFile = readFileSync(join(root, 'src', 'i18n', lang + '.ts'), 'utf8');
  const page = JSON.parse(readFileSync(join(root, 'src', 'i18n', 'sinko-strings.json'), 'utf8'))[lang] as Record<string, string>;
  const app = (key: string) => {
    const m = new RegExp('\\n\\s+' + key + ": '([^']*)'").exec(appFile);
    if (!m) throw new Error('no ' + key + ' in src/i18n/' + lang + '.ts');
    return m[1];
  };
  // The question before the restart is asked in the language the app speaks then: English, which the run starts in.
  const english = readFileSync(join(root, 'src', 'i18n', 'en.ts'), 'utf8');
  const go = (/\n\s+langSwitchGo: '([^']*)'/.exec(english) || [])[1];
  if (!go) throw new Error('no langSwitchGo in src/i18n/en.ts');
  return { LANG: lang, LANG_GO: go, DEMO_TRY: app('demoTry'), TAB_HOME: app('tabHome'), TAB_APPS: app('tabApps'),
    TAB_DEVICES: app('tabDevices'), TAB_ACTIVITY: app('tabActivity'), TAB_BOX: page.boxButton };
}

function run(cmd: string, a: string[], quiet = false): string {
  return execFileSync(cmd, a, { encoding: 'utf8', stdio: quiet ? ['ignore', 'pipe', 'ignore'] : ['ignore', 'pipe', 'inherit'] });
}

function maestro(device: string, env: Record<string, string>): void {
  const flags = Object.entries(env).flatMap(([k, v]) => ['-e', k + '=' + v]);
  const r = spawnSync(MAESTRO, ['--device', device, 'test', ...flags, FLOW], {
    // A Simulator that has just booted can take minutes to let Maestro's driver in on a busy machine.
    stdio: 'inherit', env: { ...process.env, JAVA_HOME, MAESTRO_CLI_NO_ANALYTICS: '1', MAESTRO_CLI_ANALYSIS_NOTIFICATION_DISABLED: 'true',
      MAESTRO_DRIVER_STARTUP_TIMEOUT: process.env.MAESTRO_DRIVER_STARTUP_TIMEOUT || '240000' },
  });
  if (r.status !== 0) throw new Error('maestro failed on ' + device + ' (' + env.LANG + ')');
}

function outDir(locale: string, dir: string): string {
  const out = join(root, 'store', 'screenshots', locale, dir);
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  return out;
}

function sizeOf(png: string): [number, number] {
  const o = run('sips', ['-g', 'pixelWidth', '-g', 'pixelHeight', png], true);
  return [Number(/pixelWidth: (\d+)/.exec(o)![1]), Number(/pixelHeight: (\d+)/.exec(o)![1])];
}

const problems: string[] = [];
function check(out: string, size: [number, number]): void {
  for (const s of SHOTS) {
    const file = join(out, s + '.png');
    if (!existsSync(file)) { problems.push(file + ': missing'); continue; }
    const [w, h] = sizeOf(file);
    if (w !== size[0] || h !== size[1]) problems.push(file + ': ' + w + '×' + h + ', not ' + size.join('×'));
  }
}

// ------------------------------------------------------------------ iOS
function iosApp(): string {
  const found: string[] = [];
  const derived = join(homedir(), 'Library', 'Developer', 'Xcode', 'DerivedData');
  for (const d of existsSync(derived) ? readdirSync(derived) : []) {
    const app = join(derived, d, 'Build', 'Products', 'Release-iphonesimulator', 'Sinko.app');
    if (d.startsWith('Sinko-') && existsSync(app)) found.push(app);
  }
  if (!found.length) throw new Error('no Release build for the Simulator: run npx expo run:ios --configuration Release first');
  return found[0];
}

function simulators(): Record<string, { udid: string; booted: boolean }> {
  const j = JSON.parse(run('xcrun', ['simctl', 'list', 'devices', 'available', '-j'], true)) as
    { devices: Record<string, { name: string; udid: string; state: string }[]> };
  const out: Record<string, { udid: string; booted: boolean }> = {};
  Object.values(j.devices).flat().forEach((d) => { out[d.name] = { udid: d.udid, booted: d.state === 'Booted' }; });
  return out;
}

if (platforms.includes('ios')) {
  const app = iosApp();
  const sims = simulators();
  for (const d of IOS.filter((x) => !only.length || only.includes(x.dir))) {
    const sim = sims[d.name];
    if (!sim) { problems.push(d.name + ': no such Simulator'); continue; }
    const udid = sim.udid;
    spawnSync('xcrun', ['simctl', 'boot', udid], { stdio: 'ignore' });
    run('xcrun', ['simctl', 'bootstatus', udid, '-b'], true);
    run('xcrun', ['simctl', 'ui', udid, 'appearance', 'light'], true);
    run('xcrun', ['simctl', 'status_bar', udid, 'override', '--time', '9:41', '--dataNetwork', 'wifi', '--wifiMode', 'active', '--wifiBars', '3',
      '--cellularMode', 'active', '--cellularBars', '4', '--batteryState', 'charged', '--batteryLevel', '100'], true);
    run('xcrun', ['simctl', 'install', udid, app], true);
    for (const locale of locales) {
      const out = outDir(locale, d.dir);
      try { maestro(udid, { ...words(locale.startsWith('ar') ? 'ar' : 'en'), OUT: out }); } catch (e) { problems.push(String(e)); }
      check(out, d.size);
    }
    run('xcrun', ['simctl', 'status_bar', udid, 'clear'], true);
    if (!sim.booted) spawnSync('xcrun', ['simctl', 'shutdown', udid], { stdio: 'ignore' });      // as it was found
  }
}

// ------------------------------------------------------------------ Android
if (platforms.includes('android')) {
  const sdk = process.env.ANDROID_HOME || '/usr/local/share/android-commandlinetools';
  const adb = join(sdk, 'platform-tools', 'adb');
  const serial = run(adb, ['devices'], true).split('\n').slice(1).map((l) => l.split('\t')).filter((p) => p[1] === 'device').map((p) => p[0])[0];
  if (!serial) problems.push('Android: no emulator or phone on adb');
  else {
    const sh = (...a: string[]) => run(adb, ['-s', serial, 'shell', ...a], true);
    const apk = join(root, 'android', 'app', 'build', 'outputs', 'apk', 'release', 'app-release.apk');
    if (!existsSync(apk)) throw new Error('no release APK: run npx expo run:android --variant release first');
    run(adb, ['-s', serial, 'install', '-r', apk], true);
    // System UI demo mode: a clean status bar.
    sh('settings', 'put', 'global', 'sysui_demo_allowed', '1');
    const demo = (cmd: string, extra: string[] = []) => sh('am', 'broadcast', '-a', 'com.android.systemui.demo', '-e', 'command', cmd, ...extra);
    demo('enter');
    demo('clock', ['-e', 'hhmm', '0941']);
    demo('battery', ['-e', 'level', '100', '-e', 'plugged', 'false']);
    demo('network', ['-e', 'wifi', 'show', '-e', 'level', '4']);
    demo('notifications', ['-e', 'visible', 'false']);
    sh('cmd', 'uimode', 'night', 'no');
    try {
      for (const p of ANDROID.filter((x) => !only.length || only.includes(x.dir))) {
        sh('wm', 'size', p.size.join('x'));
        sh('wm', 'density', String(p.density));
        for (const locale of locales) {
          const out = outDir(locale, p.dir);
          try { maestro(serial, { ...words(locale.startsWith('ar') ? 'ar' : 'en'), OUT: out }); } catch (e) { problems.push(String(e)); }
          check(out, p.size);
        }
      }
    } finally {
      sh('wm', 'size', 'reset');
      sh('wm', 'density', 'reset');
      demo('exit');
    }
  }
}

if (problems.length) {
  console.error('\nScreenshots are not complete:\n  ' + problems.join('\n  '));
  process.exit(1);
}
console.log('\nScreenshots: ' + locales.join(', ') + ' × ' + platforms.join(', ') + ', every size the stores ask for.');
