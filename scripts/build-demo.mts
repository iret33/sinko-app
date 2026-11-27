// npm run build-demo: the data of the app's demo box (src/demo/seed.json), taken from the development box.
//
// Starts the development box (mock/start.mts: Sinko's own mock Pi-hole after `sinko setup`, behind the proxy), signs in, and sets it up
// the way a parent would with the app: the two children of the mock's own demo traffic (Sara's iPad and Ali's phone, start_live and
// seed_history in tests/mock_pihole.py) added as children's devices, three apps blocked, bedtime on school nights, the guided setup
// done, and one address the box learned for TikTok. Then it reads back everything the app reads and writes it to src/demo/seed.json, with
// times kept as "seconds ago" so the demo box can move them to now. The demo box (src/demo/box.ts) serves that, and adds the traffic.
//
// Sinko is read from ../sinko (or SINKO_DIR) and never written to. Run it again when Sinko's catalog or the mock's data changes.
import { spawn } from 'node:child_process';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

type Dict = Record<string, unknown>;
type Group = { id: number; name: string; enabled: boolean; comment: string | null };

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const sinko = resolve(root, process.env.SINKO_DIR || '../sinko');

/** The children's devices: the mock's own two (tests/mock_pihole.py Store.devices), with a name in each language. */
const KIDS = [
  { mac: 'aa:bb:cc:00:00:01', en: 'Sara’s iPad', ar: 'آيباد سارة' },
  { mac: 'aa:bb:cc:00:00:02', en: 'Ali’s phone', ar: 'هاتف علي' },
];
/** The parents' phone of the mock's demo traffic: the phone the demo runs on ("This device"). The mock's device list does not have it. */
const PHONE = { id: 4, hwaddr: 'aa:bb:cc:00:00:09', macVendor: 'Apple, Inc.', lastQuery: 0, numQueries: 640, ips: [{ ip: '192.168.1.9', name: 'parents-phone' }] };
const BLOCKED = ['tiktok', 'snapchat', 'roblox'];
/** start_live and seed_history (tests/mock_pihole.py): who asks, how often, and the lookups that are not apps. */
const TRAFFIC = {
  devices: [['192.168.1.21', 'Sara-iPad', true, 4], ['192.168.1.22', 'ali-galaxy', true, 3], ['192.168.1.9', 'parents-phone', false, 2],
    ['192.168.1.1', 'router', false, 1]],
  apps: ['youtube', 'tiktok', 'instagram', 'roblox', 'snapchat', 'netflix', 'minecraft', 'discord'],
  noise: ['www.apple.com', 'api.github.com', 'time.android.com', 'www.bahrain.bh', 'fonts.gstatic.com', 'play.googleapis.com',
    'connectivitycheck.gstatic.com', 'mesu.apple.com', 'ocsp.digicert.com', 'www.msftconnecttest.com'],
  hourWeights: [1, 1, 1, 1, 1, 2, 2, 3, 3, 3, 3, 4, 4, 4, 5, 5, 6, 6, 7, 7, 7, 6, 4, 2],
};

function startBox(): Promise<{ url: string; stop: () => void }> {
  const child = spawn(process.execPath, [join(root, 'mock', 'start.mts'), '--port', '0'],
    { cwd: root, env: { ...process.env, SINKO_DIR: sinko }, stdio: ['ignore', 'pipe', 'pipe'] });
  let errors = '';
  child.stderr.on('data', (d: Buffer) => { errors += d.toString(); });
  return new Promise((res, rej) => {
    let out = '';
    const timer = setTimeout(() => rej(new Error('the development box did not start: ' + errors)), 60000);
    child.stdout.on('data', (d: Buffer) => {
      out += d.toString();
      const m = /READY (\d+)/.exec(out);
      if (m) { clearTimeout(timer); res({ url: 'http://127.0.0.1:' + m[1], stop: () => child.kill('SIGTERM') }); }
    });
    child.once('exit', (code) => { clearTimeout(timer); rej(new Error('the development box stopped (' + code + '): ' + errors)); });
  });
}

const box = await startBox();
let sid = '';
async function call(method: string, path: string, body?: unknown): Promise<Dict> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (sid) headers.sid = sid;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const r = await fetch(box.url + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  if (!r.ok) throw new Error(method + ' ' + path + ': ' + r.status + ' ' + text.slice(0, 200));
  return text ? JSON.parse(text) as Dict : {};
}

try {
  sid = String(((await call('POST', '/api/auth', { password: 'test' })).session as Dict).sid);
  const groupsOf = async () => {
    const out: Record<string, Group> = {};
    for (const g of (await call('GET', '/api/groups')).groups as Group[]) out[g.name] = g;
    return out;
  };
  let groups = await groupsOf();
  const catalog = await call('GET', '/pb/services.json');
  const services = (catalog.services as { id: string }[]).filter((s) => groups['pb-svc-' + s.id]);

  // The children's devices, as the app adds them (src/core/devices.ts deviceRequest: Default, pb-kids, pb-guard, pb-offline, every app).
  const kidGroups = [0, ...['pb-kids', 'pb-guard', 'pb-offline'].filter((n) => groups[n]).map((n) => groups[n].id),
    ...services.map((s) => groups['pb-svc-' + s.id].id)];
  for (const k of KIDS) await call('POST', '/api/clients', { client: k.mac, comment: k.en, groups: kidGroups });
  for (const id of BLOCKED) {
    const g = groups['pb-svc-' + id];
    if (g) await call('PUT', '/api/groups/' + encodeURIComponent(g.name), { name: g.name, comment: g.comment || '', enabled: true });
  }
  // One address the box learned (bin/sinko Learner: a deny regex in the app's group, "pb-learned:<app> <day>").
  const day = new Date(Date.now() - 2 * 86400000).toISOString().slice(0, 10);
  await call('PUT', '/api/domains/deny/regex/' + encodeURIComponent('(^|\\.)tiktok-minis\\.us$'),
    { type: 'deny', kind: 'regex', comment: 'pb-learned:tiktok ' + day, enabled: true, groups: [groups['pb-svc-tiktok'].id] });
  // The shared state: bedtime on school nights (Sunday to Thursday), the setup list done, the terms of use agreed (Sinko 3.2.1), the
  // counter answered, learning on.
  const st = JSON.parse(String(groups['pb-state'].comment || '{}')) as Dict;
  Object.assign(st, {
    schedule: { enabled: true, start: '21:00', end: '06:00', days: [0, 1, 2, 3, 4] },
    setup: { done: true }, terms: { agreed: 1 }, telemetry: { on: false }, learn: { on: true },
    update: { ...(st.update as Dict || {}), checked: Math.floor(Date.now() / 1000) - 5 * 3600 },
  });
  await call('PUT', '/api/groups/pb-state', { name: 'pb-state', comment: JSON.stringify(st), enabled: false });
  groups = await groupsOf();

  const now = Math.floor(Date.now() / 1000);
  const devices = ((await call('GET', '/api/network/devices?max_devices=200&max_addresses=50')).devices as Dict[])
    .map((d) => ({ ...d, lastQuery: undefined, ago: Math.max(0, now - Number(d.lastQuery)) }));
  devices.push({ ...PHONE, lastQuery: undefined, ago: 5 });
  const boxInfo = await call('GET', '/pb/box.json');
  delete boxInfo.at;
  const seed = {
    '//': 'Generated by npm run build-demo (scripts/build-demo.mts) from the development box. Do not edit by hand.',
    source: {
      sinkoVersion: readFileSync(join(sinko, 'VERSION'), 'utf8').trim(),
      commit: (() => { try { return execFileSync('git', ['-C', sinko, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(); } catch { return ''; } })(),
    },
    boxInfo,
    version: (await (await fetch(box.url + '/pb/version.txt')).text()).trim(),
    catalog,
    domainMap: (await call('GET', '/pb/domains.json')).domains,
    links: await call('GET', '/pb/links.json'),
    groups: Object.values(groups).sort((a, b) => a.id - b.id),
    clients: (await call('GET', '/api/clients')).clients,
    devices,
    domains: (await call('GET', '/api/domains')).domains,
    hosts: ((await call('GET', '/api/config/dns/hosts')).config as { dns: { hosts: string[] } }).dns.hosts,
    info: {
      version: await call('GET', '/api/info/version'),
      system: await call('GET', '/api/info/system'),
      sensors: await call('GET', '/api/info/sensors'),
      host: await call('GET', '/api/info/host'),
    },
    gravityDomains: ((await call('GET', '/api/stats/summary')).gravity as Dict).domains_being_blocked,
    myIp: PHONE.ips[0].ip,
    names: Object.fromEntries(KIDS.map((k) => [k.mac, { en: k.en, ar: k.ar }])),
    traffic: TRAFFIC,
  };
  for (const k of ['took'] as const) for (const v of Object.values(seed.info)) delete (v as Dict)[k];
  writeFileSync(join(root, 'src', 'demo', 'seed.json'), JSON.stringify(seed, null, 1) + '\n');
  console.log('src/demo/seed.json: ' + seed.groups.length + ' groups, ' + (seed.clients as unknown[]).length + ' children’s devices, '
    + devices.length + ' devices, ' + Object.keys(seed.domainMap as Dict).length + ' domains in the map.');
} finally {
  box.stop();
}
