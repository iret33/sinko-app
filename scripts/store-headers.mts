// npm run store-headers [-- --locales en-GB,ar] [-- --devices iphone-6.9,...]: the store screenshots with a headline above them, for the
// store listings. Reads the plain screenshots of npm run screenshots (store/screenshots/<locale>/<device>/<n>-<screen>.png) and the
// headlines (store/drafts/screenshot-headlines.json), and writes store/screenshots-headed/<locale>/<device>/<n>-<screen>.png at the same
// size: the app's lagoon behind, the headline in IBM Plex Sans Arabic Bold (it has Latin too), the screenshot in Apple's device frame for
// the App Store sizes, unframed for Google Play (Koubou has no Android frames). PNG without alpha, as both stores take.
//
// Needs Koubou 0.20.0 (pip install koubou==0.20.0, then kou setup-frames once) in the Python named by KOUBOU_PYTHON (default python3). It
// runs through scripts/koubou-tall.py, which makes Koubou's text lines tall enough for Arabic.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (name: string, fallback: string) => { const i = args.indexOf(name); return i >= 0 && args[i + 1] ? args[i + 1] : fallback; };
const locales = opt('--locales', 'en-GB,ar').split(',');
const only = opt('--devices', '').split(',').filter(Boolean);

const PYTHON = process.env.KOUBOU_PYTHON || 'python3';
const FONT = join(root, 'assets', 'fonts', 'IBMPlexSansArabic-Bold.ttf');
const LAGOON = '#0F766E';
const IN = join(root, 'store', 'screenshots');
const OUT = join(root, 'store', 'screenshots-headed');
const headlines = JSON.parse(readFileSync(join(root, 'store', 'drafts', 'screenshot-headlines.json'), 'utf8')) as Record<string, Record<string, string>>;

/** Each store size: its canvas, Koubou's frame (null: unframed), the headline's size, and where and how big the screenshot sits. */
const DEVICES: { dir: string; size: [number, number]; frame: string | null; text: number; scale: number; y: string }[] = [
  { dir: 'iphone-6.9', size: [1320, 2868], frame: 'iPhone 17 Pro Max - Deep Blue - Portrait', text: 72, scale: 0.82, y: '58%' },
  { dir: 'iphone-6.3', size: [1206, 2622], frame: 'iPhone 17 Pro - Deep Blue - Portrait', text: 66, scale: 0.82, y: '58%' },
  { dir: 'ipad-13', size: [2064, 2752], frame: 'iPad Pro 13 - M4 - Space Gray - Portrait', text: 100, scale: 0.8, y: '57%' },
  { dir: 'android-phone', size: [1080, 1920], frame: null, text: 58, scale: 0.78, y: '57%' },
  { dir: 'android-tablet-7', size: [1080, 1920], frame: null, text: 58, scale: 0.78, y: '57%' },
  { dir: 'android-tablet-10', size: [1440, 2560], frame: null, text: 78, scale: 0.78, y: '57%' },
];

const work = mkdtempSync(join(tmpdir(), 'sinko-headers-'));
let made = 0;
try {
  for (const locale of locales) {
    const words = headlines[locale];
    if (!words) throw new Error(`no headlines for ${locale} in store/drafts/screenshot-headlines.json`);
    for (const d of DEVICES.filter((x) => !only.length || only.includes(x.dir))) {
      const src = join(IN, locale, d.dir);
      if (!existsSync(src)) { console.log(`skip ${locale}/${d.dir}: no screenshots (npm run screenshots)`); continue; }
      const shots = readdirSync(src).filter((f) => /^\d-.+\.png$/.test(f)).sort();
      const out = join(work, locale, d.dir);
      // Koubou's config is YAML, and JSON is YAML.
      const project = {
        project: { name: `Sinko ${locale} ${d.dir}`, device: d.frame || 'iPhone 17 Pro Max - Deep Blue - Portrait', output_size: d.size, output_dir: out },
        defaults: { background: { type: 'solid', colors: [LAGOON] } },
        screenshots: Object.fromEntries(shots.map((f) => {
          const id = f.replace(/\.png$/, '');
          if (!words[id]) throw new Error(`no headline for ${locale} ${id}`);
          return [id.replace(/-/g, '_'), { content: [
            { type: 'text', content: words[id], color: '#FFFFFF', font_family: FONT, weight: 'bold', size: d.text, position: ['50%', '8%'],
              max_width: Math.round(d.size[0] * 0.88), max_lines: 2 },
            { type: 'image', asset: join(src, f), frame: !!d.frame, position: ['50%', d.y], scale: d.scale },
          ] }];
        })),
      };
      const config = join(work, `${locale}-${d.dir}.yaml`);
      writeFileSync(config, JSON.stringify(project, null, 1));
      execFileSync(PYTHON, [join(root, 'scripts', 'koubou-tall.py'), 'generate', config], { cwd: work, stdio: ['ignore', 'ignore', 'inherit'] });
      // Koubou writes <output_dir>/<device>/<id>.png; the stores want no alpha.
      const dest = join(OUT, locale, d.dir);
      rmSync(dest, { recursive: true, force: true });
      mkdirSync(dest, { recursive: true });
      const sub = readdirSync(out).map((x) => join(out, x)).find((x) => !x.endsWith('.png')) || out;
      for (const f of shots) {
        const from = join(sub, f.replace(/\.png$/, '').replace(/-/g, '_') + '.png');
        const to = join(dest, f);
        execFileSync(PYTHON, ['-c', 'import sys; from PIL import Image; Image.open(sys.argv[1]).convert("RGB").save(sys.argv[2], optimize=True)', from, to]);
        made++;
      }
      console.log(`${locale}/${d.dir}: ${shots.length}`);
      renameSync(config, config + '.done');
    }
  }
} finally {
  rmSync(work, { recursive: true, force: true });
}
console.log(`Made ${made} screenshots with headlines in store/screenshots-headed.`);
