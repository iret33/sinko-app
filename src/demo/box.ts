// The demo box: a pretend Sinko box that lives in the app's memory, for "Try without a box" (store reviewers, and parents deciding whether
// to buy one). It answers the requests the app makes as Pi-hole v6 and Sinko would, with the development box's data (src/demo/seed.json,
// made by npm run build-demo from mock/), and it never touches the network: the app's client is given this box's fetch() and host rule
// instead of the phone's (src/state/connection.ts enterDemo).
//
// What it imitates, and from where:
//   Pi-hole's API   groups, clients, domains, devices, /api/info/*, the statistics and the query log, in the shapes of Sinko's mock
//                   (tests/mock_pihole.py Store and Handler), with a query from a child's device stopped the way Pi-hole stops it: by the
//                   catch-all rule of the offline and paused groups, by an app's group, or by a learned address.
//   the traffic     a day of history and a new lookup every second or so (tests/mock_pihole.py seed_history and start_live), made as it is
//                   asked for rather than by a timer, from a seeded random number, so the demo looks the same every time.
//   the scheduler   mock/scheduler.ts itself (bin/sinko Controller.tick and the request protocol): timers end, bedtime switches, Check again
//                   and Update now finish, and a restart takes the box away for a while, as on a real box. A box switched off comes back by
//                   itself after the same while: the demo has nobody to plug it in again.
import { defaultConfig, Scheduler, type Box as SchedulerBox, type Caller } from '../../mock/scheduler';
import type { HostGuard } from '../api/hosts';
import seed from './seed.json';
import { storedZip, utf8 } from './zip';

type Dict = Record<string, unknown>;
type Group = { id: number; name: string; enabled: boolean; comment: string | null };
type Client = { id: number; client: string; comment: string | null; groups: number[]; name: string | null; [k: string]: unknown };
type DomainRow = { id: number; domain: string; type: string; kind: string; comment: string | null; enabled: boolean; groups: number[] };
type Device = { hwaddr: string; macVendor?: string; lastQuery: number; ips: { ip: string; name: string | null }[]; [k: string]: unknown };
type Query = {
  id: number; time: number; type: string; domain: string; status: string; client: { ip: string; name: string | null }; dnssec: string;
  reply: { type: string; time: number }; upstream: string | null; list_id: number | null; cname: null; ede: { code: number; text: null };
};

/** The address the demo box says it has (box.json's ip): an address, so the host rule never looks a name up. */
export const DEMO_HOST = (seed.boxInfo as { ip?: string }).ip || '192.168.1.50';
/** The session the demo box hands out: it is signed in from the start. */
export const DEMO_SID = 'demo';

// tests/mock_pihole.py BLOCKED, CACHED, FORWARDED
const BLOCKED = ['GRAVITY', 'REGEX', 'DENYLIST'];
const CACHED = ['CACHE', 'CACHE_STALE'];
const FORWARDED = ['FORWARDED', 'RETRIED'];
/** start_live: a new lookup every 0.25 to 1.1 s. */
const GAP_MIN = 0.25, GAP_SPREAD = 0.85;
/** seed_history: a day of lookups. */
const HISTORY_COUNT = 2600;
/** What the log keeps: the last day, and at most this many. */
const LOG_MAX = 9000;
/** After a long time in the background the traffic does not make up the whole gap, only its last ten minutes. */
const CATCH_UP_MAX = 600;
/** How long a restart (or a switch-off) keeps the demo box away. */
const RESTART_SECONDS = 25;

/** A small, seeded random number generator (mulberry32): the demo is the same on every phone. */
function random(seedValue: number): () => number {
  let a = seedValue >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function copy<T>(x: T): T { return JSON.parse(JSON.stringify(x)) as T; }

export interface DemoBoxOptions {
  /** The language of the children's device names (the parent's own typing, in the demo). */
  lang: 'en' | 'ar';
  /** The phone's clock (ms). */
  now?: () => number;
  /** Play the scheduler (default true). The tests switch it off, or drive it themselves. */
  scheduler?: boolean;
}

export interface DemoBox {
  /** The client's fetch(): every request is answered here. */
  fetch: typeof fetch;
  /** The client's host rule: the demo box's address, with no lookup. */
  hosts: HostGuard;
  scheduler: Scheduler;
  /** How many requests it answered (the tests). */
  requests(): number;
  stop(): void;
}

export function createDemoBox(options: DemoBoxOptions): DemoBox {
  const nowMs = options.now || Date.now;
  const nowSec = () => nowMs() / 1000;
  const rng = random(11);
  const utcOffsetMin = (() => {
    const m = /^([+-])(\d\d):(\d\d)$/.exec(String((seed.boxInfo as Dict).utcOffset || ''));
    return m ? (m[1] === '-' ? -1 : 1) * (+m[2] * 60 + +m[3]) : 0;
  })();

  // ---- the box's tables, from the seed
  const groups: Group[] = copy(seed.groups as Group[]);
  const names = seed.names as Record<string, { en: string; ar: string }>;
  const clients: Client[] = copy(seed.clients as Client[]).map((c) => {
    const n = names[c.client.toLowerCase()];
    return n ? { ...c, comment: n[options.lang] } : c;
  });
  const domains: DomainRow[] = copy(seed.domains as DomainRow[]);
  const start = nowSec();
  const devices: Device[] = (seed.devices as (Dict & { ago: number })[]).map((d) => {
    const { ago, ...rest } = copy(d);
    return { ...(rest as unknown as Device), lastQuery: Math.floor(start - ago) };
  });
  let hosts: string[] = copy(seed.hosts as string[]);
  let nextId = Math.max(0, ...groups.map((g) => g.id), ...clients.map((c) => c.id), ...domains.map((d) => d.id)) + 1;
  let bootAt = start - Number(((seed.info.system as Dict).system as Dict).uptime || 0);
  let requests = 0;

  // ---- the traffic (seed_history, start_live)
  const traffic = seed.traffic as { devices: [string, string, boolean, number][]; apps: string[]; noise: string[]; hourWeights: number[] };
  const appDomains: Record<string, string[]> = {};
  Object.entries(seed.domainMap as Record<string, string>).forEach(([domain, app]) => {
    if (traffic.apps.indexOf(app) >= 0) (appDomains[app] = appDomains[app] || []).push(domain);
  });
  const apps = traffic.apps.filter((a) => appDomains[a] && appDomains[a].length);
  const log: Query[] = [];
  let queryId = 1;
  const pick = <T>(xs: T[]): T => xs[Math.floor(rng() * xs.length)];
  const deviceWeight = traffic.devices.reduce((n, d) => n + d[3], 0);
  function pickDevice(): [string, string, boolean, number] {
    let r = rng() * deviceWeight;
    for (const d of traffic.devices) { r -= d[3]; if (r < 0) return d; }
    return traffic.devices[0];
  }

  /** The client row a device's lookups are judged by (Pi-hole: by its hardware address, else its address). */
  function rowFor(ip: string): Client | null {
    const dev = devices.find((d) => d.ips.some((x) => x.ip === ip));
    const keys = [ip.toLowerCase()].concat(dev ? [dev.hwaddr.toLowerCase()] : []);
    return clients.find((c) => keys.indexOf(c.client.toLowerCase()) >= 0) || null;
  }
  /** Pi-hole's answer to a lookup of `domain` (of app `app`, or none) from `ip`. */
  function status(ip: string, domain: string, app: string | null): string {
    const row = rowFor(ip);
    if (row) {
      const on = groups.filter((g) => g.enabled && row.groups.indexOf(g.id) >= 0).map((g) => g.id);
      const rules = domains.filter((d) => d.enabled && d.type === 'deny' && d.groups.some((g) => on.indexOf(g) >= 0));
      if (rules.some((d) => d.kind === 'regex' && d.domain === '^.*$')) return 'REGEX';
      if (app && groups.some((g) => g.name === 'pb-svc-' + app && on.indexOf(g.id) >= 0)) return 'GRAVITY';
      if (rules.some((d) => d.kind === 'regex' && d.domain !== '^.*$' && matches(d.domain, domain))) return 'REGEX';
    }
    return rng() < 0.4 ? 'CACHE' : 'FORWARDED';
  }
  function matches(regex: string, domain: string): boolean {
    try { return new RegExp(regex).test(domain); } catch { return false; }
  }
  function add(time: number, appShare: { child: number; adult: number }): void {
    const [ip, name, child] = pickDevice();
    let domain: string, app: string | null = null;
    if (apps.length && rng() < (child ? appShare.child : appShare.adult)) {
      app = pick(apps);
      domain = pick(appDomains[app].slice(0, 10));
    } else domain = pick(traffic.noise);
    const st = status(ip, domain, app);
    const blocked = BLOCKED.indexOf(st) >= 0, cached = CACHED.indexOf(st) >= 0;
    log.push({ id: queryId++, time, type: 'A', domain, status: st, client: { ip, name }, dnssec: 'UNKNOWN',
      reply: { type: 'IP', time: cached ? 0.0002 : 0.03 }, upstream: blocked || cached ? null : '1.1.1.3#53', list_id: blocked ? 1 : null,
      cname: null, ede: { code: -1, text: null } });
    const dev = devices.find((d) => d.ips.some((x) => x.ip === ip));
    if (dev && time > dev.lastQuery) dev.lastQuery = Math.floor(time);
  }
  // seed_history: busier in the afternoon and evening, on the box's own clock.
  (() => {
    const times: number[] = [];
    while (times.length < HISTORY_COUNT) {
      const at = start - 86400 + rng() * 86400;
      const hour = new Date((at + utcOffsetMin * 60) * 1000).getUTCHours();
      if (rng() * 7 > traffic.hourWeights[hour]) continue;
      times.push(at);
    }
    times.sort((a, b) => a - b).forEach((at) => add(at, { child: 0.5, adult: 0.12 }));
  })();
  let liveAt = start;
  /** start_live, up to now: the lookups that happened since the last request. */
  function catchUp(): void {
    const now = nowSec();
    if (now - liveAt > CATCH_UP_MAX) liveAt = now - CATCH_UP_MAX;
    for (;;) {
      const next = liveAt + GAP_MIN + rng() * GAP_SPREAD;
      if (next > now) break;
      liveAt = next;
      add(liveAt, { child: 0.55, adult: 0.55 });
    }
    const cutoff = now - 86400;
    while (log.length && (log[0].time < cutoff || log.length > LOG_MAX)) log.shift();
  }
  const recent = () => { const cutoff = nowSec() - 86400; return log.filter((q) => q.time >= cutoff); };

  // ---- the scheduler (mock/scheduler.ts), against this box
  let outageUntil = 0;
  const schedulerBox: SchedulerBox = {
    now: nowSec,
    utcOffsetMin: () => utcOffsetMin,
    version: String(seed.version),
    get outageUntil() { return outageUntil; },
    set outageUntil(v: number) {
      // A restart, or a switch-off that the demo ends by itself; either way the box comes back as if it had just started.
      outageUntil = isFinite(v) ? v : nowMs() + RESTART_SECONDS * 1000;
      bootAt = outageUntil / 1000;
    },
    endSessions: () => undefined,
  };
  const caller: Caller = {
    call: async (method, path, body) => {
      const a = handle(method, path, body === undefined ? undefined : JSON.stringify(body), DEMO_SID);
      if (a.status >= 400) throw new Error(method + ' ' + path + ': ' + a.status);
      return a.json === undefined ? {} : a.json;
    },
  };
  const config = defaultConfig();
  config.tickSeconds = 15;                                  // bin/sinko TICK_SECONDS
  config.update.runSeconds = 8;
  config.check.seconds = 2;
  config.power.restartSeconds = RESTART_SECONDS;
  const scheduler = new Scheduler(caller, schedulerBox, config);
  const serviceIds = ((seed.catalog as { services: { id: string }[] }).services).map((s) => s.id)
    .filter((id) => groups.some((g) => g.name === 'pb-svc-' + id));
  if (options.scheduler !== false) scheduler.start(serviceIds);

  // ---- the answers
  interface Answer { status: number; json?: unknown; text?: string; bytes?: Uint8Array; type?: string }
  const ok = (json: unknown): Answer => ({ status: 200, json });
  const err = (status: number, key: string, message: string): Answer => ({ status, json: { error: { key, message, hint: null }, took: 0.0001 } });
  const parse = (body: string | undefined): Dict => { try { const d = JSON.parse(body || '{}'); return d && typeof d === 'object' ? d as Dict : {}; } catch { return {}; } };
  const setGroups = (row: { groups: number[] }, b: Dict) => { if (Array.isArray(b.groups)) row.groups = Array.from(new Set(b.groups as number[])).sort((x, y) => x - y); };

  function boxInfo(): Dict {
    return { at: Math.floor(nowSec()), ...(seed.boxInfo as Dict), version: schedulerBox.version };
  }

  function summary(): Dict {
    const qs = recent(), total = qs.length;
    const blocked = qs.filter((q) => BLOCKED.indexOf(q.status) >= 0).length;
    const statuses: Record<string, number> = {};
    qs.forEach((q) => { statuses[q.status] = (statuses[q.status] || 0) + 1; });
    const ips = new Set(qs.map((q) => q.client.ip));
    return {
      queries: { total, blocked, percent_blocked: total ? Math.round(10000 * blocked / total) / 100 : 0,
        unique_domains: new Set(qs.map((q) => q.domain)).size, forwarded: qs.filter((q) => FORWARDED.indexOf(q.status) >= 0).length,
        cached: qs.filter((q) => CACHED.indexOf(q.status) >= 0).length, frequency: Math.round(10000 * total / 86400) / 10000,
        types: { A: total }, status: statuses, replies: {} },
      clients: { active: ips.size, total: ips.size },
      gravity: { domains_being_blocked: seed.gravityDomains, last_update: Math.floor(nowSec()) - 3600 },
      took: 0.001,
    };
  }

  function history(): Dict {
    const now = Math.floor(nowSec()), first = now - (now % 600) - 143 * 600;
    const slots = Array.from({ length: 144 }, (_, i) => ({ timestamp: first + i * 600, total: 0, cached: 0, blocked: 0, forwarded: 0 }));
    recent().forEach((q) => {
      const i = Math.floor((Math.floor(q.time) - first) / 600);
      if (i < 0 || i >= 144) return;
      slots[i].total++;
      if (BLOCKED.indexOf(q.status) >= 0) slots[i].blocked++;
      if (CACHED.indexOf(q.status) >= 0) slots[i].cached++;
      if (FORWARDED.indexOf(q.status) >= 0) slots[i].forwarded++;
    });
    return { history: slots };
  }

  function topDomains(query: URLSearchParams): Dict {
    const qs = recent(), blockedOnly = query.get('blocked') === 'true', count = Number(query.get('count') || 10);
    const tally: Record<string, number> = {};
    qs.forEach((q) => { if ((BLOCKED.indexOf(q.status) >= 0) === blockedOnly) tally[q.domain] = (tally[q.domain] || 0) + 1; });
    const top = Object.entries(tally).sort((a, b) => b[1] - a[1]).slice(0, count);
    return { domains: top.map(([domain, n]) => ({ domain, count: n })), total_queries: qs.length,
      blocked_queries: qs.filter((q) => BLOCKED.indexOf(q.status) >= 0).length };
  }

  function queries(query: URLSearchParams): Dict {
    const from = Number(query.get('from') || 0), until = query.get('until');
    let rows = log.filter((q) => q.time >= from);
    if (until) rows = rows.filter((q) => q.time <= Number(until));
    const length = Math.max(1, Math.min(Number(query.get('length') || 100), 1000));
    return { queries: rows.slice().sort((a, b) => b.id - a.id).slice(0, length).map(copy), cursor: log.length ? log[log.length - 1].id : null,
      recordsTotal: log.length, recordsFiltered: rows.length, draw: 0, took: 0.001 };
  }

  function handle(method: string, url: string, body: string | undefined, sid: string): Answer {
    const [path, search] = url.split('?');
    const query = new URLSearchParams(search || '');
    if (path.indexOf('/pb/') === 0) {
      if (method !== 'GET') return err(405, 'method_not_allowed', 'Method not allowed');
      const file = path.slice(4);
      if (file === 'box.json') return ok(boxInfo());
      if (file === 'services.json') return ok(seed.catalog);
      if (file === 'domains.json') return ok({ domains: seed.domainMap });
      if (file === 'links.json') return ok(seed.links);
      if (file === 'version.txt') return { status: 200, text: schedulerBox.version + '\n', type: 'text/plain; charset=utf-8' };
      return err(404, 'not_found', 'Not found');
    }
    if (path.indexOf('/api/') !== 0) return err(404, 'not_found', 'Not found');
    const parts = path.split('/').slice(2).map((p) => decodeURIComponent(p));
    const b = method === 'GET' || method === 'DELETE' ? {} : parse(body);
    if (parts[0] === 'auth' && parts.length === 1) {
      const session = (valid: boolean, extra?: Dict) => ({ session: { valid, totp: false, sid: valid ? DEMO_SID : null, validity: valid ? 1800 : -1,
        csrf: null, message: valid ? 'correct password' : 'no SID provided', ...extra }, took: 0.0001 });
      if (method === 'GET') return sid === DEMO_SID ? ok(session(true)) : { status: 401, json: session(false) };
      if (method === 'POST') return typeof b.password === 'string' && b.password ? ok(session(true)) : { status: 401, json: session(false, { message: 'password incorrect' }) };
      if (method === 'DELETE') return { status: 204 };
    }
    if (sid !== DEMO_SID) return err(401, 'unauthorized', 'Unauthorized');
    catchUp();
    const p = parts.join('/');
    if (method === 'GET') {
      if (p === 'info/client') return ok({ remote_addr: seed.myIp });
      if (p === 'info/version') return ok(seed.info.version);
      if (p === 'info/system') {
        const sys = copy(seed.info.system) as { system: Dict };
        sys.system.uptime = Math.max(0, Math.floor(nowSec() - bootAt));
        return ok(sys);
      }
      if (p === 'info/sensors') return ok(seed.info.sensors);
      if (p === 'info/host') return ok(seed.info.host);
      if (p === 'network/devices') {
        const max = Number(query.get('max_devices') || 10), maxIps = Number(query.get('max_addresses') || 3);
        return ok({ devices: devices.slice(0, max).map((d) => ({ ...copy(d), ips: d.ips.slice(0, maxIps) })) });
      }
      if (p === 'groups') return ok({ groups: copy(groups) });
      if (parts[0] === 'groups' && parts.length === 2) return ok({ groups: copy(groups.filter((g) => g.name === parts[1])) });
      if (p === 'clients') return ok({ clients: copy(clients) });
      if (p === 'domains') return ok({ domains: copy(domains) });
      if (p === 'config/dns/hosts') return ok({ config: { dns: { hosts: copy(hosts) } } });
      if (p === 'config') return ok({ config: { dns: { hosts: copy(hosts) }, webserver: { api: { password: '********', max_sessions: 16 } } } });
      if (p === 'dns/blocking') return ok({ blocking: 'enabled', timer: null, took: 0.0002 });
      if (p === 'stats/summary') return ok(summary());
      if (p === 'history') return ok(history());
      if (p === 'stats/top_domains') return ok(topDomains(query));
      if (p === 'queries') return ok(queries(query));
      if (p === 'teleporter') {
        return { status: 200, type: 'application/zip',
          bytes: storedZip('sinko-demo.txt', 'A backup of the Sinko demo box. It holds nothing: the demo box is pretend.\n') };
      }
      return err(404, 'not_found', 'Not found');
    }
    if (parts[0] === 'groups' && parts.length === 2 && method === 'PUT') {
      let g = groups.find((x) => x.name === parts[1]);
      if (!g) { g = { id: nextId++, name: parts[1], enabled: true, comment: null }; groups.push(g); }
      g.name = typeof b.name === 'string' ? b.name : parts[1];
      g.enabled = b.enabled === undefined ? true : !!b.enabled;
      g.comment = typeof b.comment === 'string' && b.comment ? b.comment : null;
      if (g.name === 'pb-state' && options.scheduler !== false) scheduler.stateWritten();
      return ok({ groups: [copy(g)] });
    }
    if (parts[0] === 'clients') {
      if (method === 'POST' && parts.length === 1) {
        const c = String(b.client || '');
        if (!c || clients.some((x) => x.client.toLowerCase() === c.toLowerCase())) return err(400, 'database_error', 'UNIQUE constraint failed');
        const row: Client = { id: nextId++, client: c, comment: typeof b.comment === 'string' && b.comment ? b.comment : null, groups: [0], name: null };
        setGroups(row, b);
        clients.push(row);
        return { status: 201, json: { clients: [copy(row)] } };
      }
      const i = clients.findIndex((x) => x.client.toLowerCase() === (parts[1] || '').toLowerCase());
      if (method === 'PUT' && parts.length === 2) {
        if (i < 0) clients.push({ id: nextId++, client: parts[1], comment: null, groups: [0], name: null });
        const row = clients[i < 0 ? clients.length - 1 : i];
        row.comment = typeof b.comment === 'string' && b.comment ? b.comment : null;
        setGroups(row, b);
        return ok({ clients: [copy(row)] });
      }
      if (method === 'DELETE' && parts.length === 2) {
        if (i < 0) return err(404, 'not_found', 'Not found');
        clients.splice(i, 1);
        return { status: 204 };
      }
    }
    if (parts[0] === 'domains' && parts.length === 4 && (method === 'PUT' || method === 'DELETE')) {
      const [, type, kind, domain] = parts;
      const i = domains.findIndex((d) => d.domain === domain && d.type === type && d.kind === kind);
      if (method === 'DELETE') { if (i < 0) return err(404, 'not_found', 'Not found'); domains.splice(i, 1); return { status: 204 }; }
      if (i < 0) domains.push({ id: nextId++, domain, type, kind, comment: null, enabled: true, groups: [0] });
      const row = domains[i < 0 ? domains.length - 1 : i];
      row.comment = typeof b.comment === 'string' && b.comment ? b.comment : null;
      row.enabled = b.enabled === undefined ? true : !!b.enabled;
      setGroups(row, b);
      return ok({ domains: [copy(row)] });
    }
    if (p === 'config' && method === 'PATCH') {
      const dns = b.config && typeof b.config === 'object' ? (b.config as Dict).dns as Dict | undefined : undefined;
      if (dns && Array.isArray(dns.hosts)) hosts = (dns.hosts as unknown[]).map(String);
      return ok({ config: b.config || {}, took: 0.002 });
    }
    if (p === 'teleporter' && method === 'POST') return ok({ files: ['etc/pihole/gravity.db->group', 'etc/pihole/gravity.db->client'], took: 0.012 });
    if (p === 'action/restartdns' && method === 'POST') return ok({ status: 'success' });
    if (p === 'action/gravity' && method === 'POST') {
      return { status: 200, type: 'text/plain', text: '[i] Neutrino emissions detected...\n\n  [✓] Pulling blocklist source list into range\n[✓] Swapping databases\n[✓] Pi-hole blocking is enabled\n' };
    }
    return err(404, 'not_found', 'Not found');
  }

  /** An answer as fetch() gives it: only what src/api/client.ts reads of a Response. */
  function response(a: Answer): Response {
    const date = new Date(nowMs()).toUTCString();
    const text = a.text !== undefined ? a.text : a.json !== undefined ? JSON.stringify(a.json) : '';
    const type = a.type || 'application/json';
    const headers = { get: (name: string) => (/^date$/i.test(name) ? date : /^content-type$/i.test(name) ? type : null) };
    const bytes = () => a.bytes || utf8(text);
    return {
      status: a.status, ok: a.status >= 200 && a.status < 300, headers,
      text: async () => text,
      json: async () => JSON.parse(text || '{}'),
      arrayBuffer: async () => { const u = bytes(); return u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength); },
    } as unknown as Response;
  }

  const demoFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    requests++;
    if (nowMs() < outageUntil) throw new TypeError('Network request failed');      // restarting: nothing answers
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const path = url.replace(/^https?:\/\/[^/]+/, '');
    const headers = (init && init.headers ? init.headers : {}) as Record<string, string>;
    const body = init && typeof init.body === 'string' ? init.body : undefined;
    return response(handle((init && init.method) || 'GET', path, body, headers.sid || ''));
  }) as typeof fetch;

  const demoHosts: HostGuard = {
    origin: async () => 'http://' + DEMO_HOST,
    address: async () => DEMO_HOST,
  };

  return { fetch: demoFetch, hosts: demoHosts, scheduler, requests: () => requests, stop: () => scheduler.stop() };
}
