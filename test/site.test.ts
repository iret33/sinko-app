// The box's page (docs/, published by GitHub Pages) and the QR code printed on the box (print/, from npm run box-qr): every page has each
// language, every link inside the site lands on a file, the store links are empty or the stores' own, and the address in the code, the
// script, the AI messages and the page that GitHub shows for a missing address are one and the same.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, normalize, relative } from 'node:path';
import { runInNewContext } from 'node:vm';

const root = join(__dirname, '..');
const docs = join(root, 'docs');
const pages = ['index.html', 'guide/index.html'];
const read = (p: string) => readFileSync(join(root, p), 'utf8');

const script: string = JSON.parse(read('package.json')).scripts['box-qr'];
const ADDRESS = /box-qr\.swift (\S+) print$/.exec(script)?.[1] ?? '';

test('the address printed on the box is the site, with its trailing slash', () => {
  expect(ADDRESS).toMatch(/^https:\/\/[a-z0-9.-]+\.github\.io\/[a-z0-9-]+\/$/);
  expect(read('print/sinko-qr.svg')).toContain('<title>' + ADDRESS + '</title>');
  expect(read('docs/404.html')).toContain('href="' + new URL(ADDRESS).pathname + '"');
});

test.each(pages)('%s has every block in both languages', (page) => {
  const html = read('docs/' + page);
  const count = (lang: string) => (html.match(new RegExp('class="[^"]*\\bonly-' + lang + '\\b', 'g')) ?? []).length;
  expect(count('en')).toBeGreaterThan(0);
  expect(count('ar')).toBe(count('en'));
  expect(html).toContain('data-title-en=');
  expect(html).toContain('data-title-ar=');
});

test.each(pages)('every link inside %s lands on a file, by a relative path', (page) => {
  const html = read('docs/' + page);
  const targets = [...html.matchAll(/(?:href|src)="([^"]*)"/g)].map((m) => m[1])
    .filter((u) => !/^(https?:|mailto:|#|\?)/.test(u));
  expect(targets.length).toBeGreaterThan(0);
  for (const u of targets) {
    expect(u.startsWith('/')).toBe(false);  // GitHub serves the site from a sub-folder
    let file = normalize(join(dirname(join(docs, page)), u.split(/[?#]/)[0]));
    if (u.split(/[?#]/)[0].endsWith('/') || u === '') file = join(file, 'index.html');
    expect(relative(docs, file).startsWith('..')).toBe(false);
    expect(existsSync(file)).toBe(true);
  }
});

test('the store links are empty or the stores’ own pages of the app', () => {
  const window: { SINKO_LINKS?: Record<string, string> } = {};
  runInNewContext(read('docs/links.js'), { window, Object });
  const links = window.SINKO_LINKS!;
  expect(Object.keys(links).sort()).toEqual(['appStore', 'googlePlay', 'help']);
  if (links.appStore) expect(links.appStore).toMatch(/^https:\/\/apps\.apple\.com\/(?:[a-z]{2}\/)?app\/(?:[^/]+\/)?id\d+$/);
  if (links.googlePlay) expect(links.googlePlay).toBe('https://play.google.com/store/apps/details?id=' + JSON.parse(read('app.json')).expo.android.package);
  if (links.help) expect(links.help).toMatch(/^(https:\/\/|mailto:)/);
});

test('the messages for an AI point to this guide and never ask for a password', () => {
  const html = read('docs/guide/index.html');
  const prompts = [...html.matchAll(/<textarea id="prompt-(en|ar)"[^>]*>([^<]+)<\/textarea>/g)];
  expect(prompts.map((m) => m[1])).toEqual(['en', 'ar']);
  for (const [, , text] of prompts) {
    expect(text).toContain(ADDRESS + 'guide/');
    expect(text).toContain('http://sinko.local');
  }
  expect(prompts[0][2]).toContain('never ask me for a password');
  expect(prompts[1][2]).toContain('لا تطلب مني أي كلمة مرور');
});
