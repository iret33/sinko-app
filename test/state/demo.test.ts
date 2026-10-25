// "Try without a box" (src/state/demo.ts) and the demo box (src/demo/box.ts): the app's own connection, model, controls and live picture
// against the pretend box, with the phone's fetch() watched to prove the demo never reaches the network.
import { createDemoBox, DEMO_HOST, DEMO_SID, type DemoBox } from '../../src/demo/box';
import seed from '../../src/demo/seed.json';
import { setLang } from '../../src/i18n';
import { createBoxesStore, type KeyValueStorage } from '../../src/state/boxes';
import { createConnection, type Connection } from '../../src/state/connection';
import { createControls } from '../../src/state/controls';
import { createDemoMode, DEMO_KEY, demoBoxEntry } from '../../src/state/demo';
import { createLive } from '../../src/state/live';
import { createSessions, type SecretStorage } from '../../src/state/session';

const memory = (): KeyValueStorage & { data: Map<string, string> } => {
  const data = new Map<string, string>();
  return { data, getItem: async (k) => data.get(k) ?? null, setItem: async (k, v) => { data.set(k, v); }, removeItem: async (k) => { data.delete(k); } };
};
const secrets = (): SecretStorage & { data: Map<string, string> } => {
  const data = new Map<string, string>();
  return { data, getItemAsync: async (k) => data.get(k) ?? null, setItemAsync: async (k, v) => { data.set(k, v); }, deleteItemAsync: async (k) => { data.delete(k); } };
};
const ACTIVE = { currentState: 'active', addEventListener: () => ({ remove: () => undefined }) };

let netFetch: jest.SpyInstance;
const boxes: DemoBox[] = [];
beforeEach(() => {
  setLang('en');
  netFetch = jest.spyOn(globalThis, 'fetch').mockImplementation(() => { throw new Error('the demo used the network'); });
});
afterEach(() => {
  expect(netFetch).not.toHaveBeenCalled();
  netFetch.mockRestore();
  boxes.splice(0).forEach((b) => b.stop());
});

function demoBox(lang: 'en' | 'ar' = 'en', now?: () => number): DemoBox {
  const b = createDemoBox({ lang, scheduler: false, now });
  boxes.push(b);
  return b;
}

/** A phone in the demo: a connection on empty storage, given the demo box (as the find screen's link does). */
async function inDemo(box: DemoBox): Promise<{ connection: Connection; keychain: ReturnType<typeof secrets>; storage: ReturnType<typeof memory> }> {
  const storage = memory(), keychain = secrets();
  const connection = createConnection({ boxes: createBoxesStore(storage), sessions: createSessions(keychain) });
  await connection.enterDemo({ box: demoBoxEntry(DEMO_HOST), fetch: box.fetch, hosts: box.hosts, sid: DEMO_SID });
  return { connection, keychain, storage };
}

describe('the demo box', () => {
  test('signs the app in at once and loads the family of the development box', async () => {
    const box = demoBox();
    const { connection, keychain, storage } = await inDemo(box);
    expect(connection.gate.get()).toEqual({ phase: 'ready' });
    expect(connection.inDemo()).toBe(true);
    const m = await connection.current.get().session!.load();
    expect(m).not.toBeNull();
    expect(m!.kids.map((k) => k.name)).toEqual(['Sara’s iPad', 'Ali’s phone']);
    expect(m!.services.filter((s) => s.blocked).map((s) => s.meta.id).sort()).toEqual(['roblox', 'snapchat', 'tiktok']);
    expect(m!.state.schedule).toEqual({ enabled: true, start: '21:00', end: '06:00', days: [0, 1, 2, 3, 4] });
    expect(m!.state.setup.done).toBe(true);
    expect(m!.myIp).toBe(seed.myIp);
    expect(m!.learned.map((r) => r.zone)).toEqual(['tiktok-minis.us']);
    // Nothing of the demo is kept on the phone: no session in the keychain, no box in the list.
    expect(keychain.data.size).toBe(0);
    expect(storage.data.get('sinko.boxes') || '').not.toContain(DEMO_HOST);
  });

  test('names the children’s devices in the language of the demo', async () => {
    setLang('ar');
    const { connection } = await inDemo(demoBox('ar'));
    const m = await connection.current.get().session!.load();
    expect(m!.kids.map((k) => k.name)).toEqual(['آيباد سارة', 'هاتف علي']);
  });

  test('takes the controls of the main screens as a box does', async () => {
    const { connection } = await inDemo(demoBox());
    const { session, client } = connection.current.get();
    await session!.load();
    const controls = createControls(session!, client!);
    expect(await controls.toggleService('youtube')).toBe(true);
    expect(session!.model()!.services.find((s) => s.meta.id === 'youtube')!.blocked).toBe(true);
    expect(await controls.setInternet(true)).toBe(true);
    expect(session!.model()!.offline).toBe(true);
    expect(await controls.togglePause('aa:bb:cc:00:00:02')).toBe(true);
    expect(session!.model()!.kids.find((k) => k.row.client === 'aa:bb:cc:00:00:02')!.paused).toBe(true);
    expect(await controls.startTimer('free', 30)).toBe(true);
    expect(session!.model()!.state.timer && session!.model()!.state.timer!.mode).toBe('free');
  });

  test('plays the scheduler: a timer that has run out ends, and the rules from before it come back', async () => {
    const box = demoBox('en', () => Date.UTC(2026, 9, 25, 15, 0, 0));   // a Sunday afternoon on the box's clock: not bedtime
    const { connection } = await inDemo(box);
    const { session, client } = connection.current.get();
    await session!.load();
    const controls = createControls(session!, client!);
    expect(await controls.startTimer('block', 30)).toBe(true);
    expect(session!.model()!.offline).toBe(true);
    await box.scheduler.endTimer();                     // the dev menu's "End the timer now", on the demo box
    const m = await session!.load();
    expect(m!.state.timer).toBeNull();
    expect(m!.offline).toBe(false);
  });

  test('makes traffic as time goes on, and stops a child’s lookups the way Pi-hole does', async () => {
    let now = Date.UTC(2026, 9, 25, 15, 0, 0);
    const box = demoBox('en', () => now);
    const { connection } = await inDemo(box);
    const { session, client } = connection.current.get();
    await session!.load();
    const live = createLive({ session: session!, client: client!, appState: ACTIVE });
    const day = await client!.call<{ queries: { total: number; blocked: number } }>('GET', '/api/stats/summary');
    expect(day.queries.total).toBeGreaterThan(2000);              // seed_history's day
    expect(day.queries.blocked).toBeGreaterThan(50);              // TikTok, Snapchat and Roblox on the children's devices
    now += 60000;
    const after = await client!.call<{ queries: { time: number; client: { ip: string }; status: string }[] }>('GET', '/api/queries?from=' + (now / 1000 - 60));
    expect(after.queries.length).toBeGreaterThan(40);              // start_live: about one a second
    // The internet off: every lookup of the children's devices is stopped from then on.
    const controls = createControls(session!, client!);
    expect(await controls.setInternet(true)).toBe(true);
    const from = now / 1000;
    now += 60000;
    const off = await client!.call<{ queries: { client: { ip: string }; status: string }[] }>('GET', '/api/queries?from=' + from);
    const kids = off.queries.filter((q) => q.client.ip === '192.168.1.21' || q.client.ip === '192.168.1.22');
    expect(kids.length).toBeGreaterThan(5);
    expect(kids.every((q) => q.status === 'REGEX')).toBe(true);
    expect(off.queries.some((q) => q.client.ip === '192.168.1.9' && q.status !== 'REGEX')).toBe(true);    // the parents' phone is not a child's
    const d = await live.detail();
    expect(d.hours && d.hours.length).toBe(24);
    live.stop();
  });

  test('a restart takes the box away for a while, then it answers again', async () => {
    let now = Date.UTC(2026, 9, 25, 15, 0, 0);
    const box = createDemoBox({ lang: 'en', now: () => now, scheduler: false });
    boxes.push(box);
    box.scheduler.box.outageUntil = now + 25000;                  // what the scheduler does with a restart request
    await expect(box.fetch('http://' + DEMO_HOST + '/pb/box.json')).rejects.toThrow();
    now += 26000;
    const r = await box.fetch('http://' + DEMO_HOST + '/pb/box.json');
    expect(r.status).toBe(200);
    const info = await r.json() as { at: number; ip: string };
    expect(info.ip).toBe(DEMO_HOST);
    expect(info.at).toBe(Math.floor(now / 1000));                 // the heartbeat is always fresh: the scheduler is never "silent"
    box.scheduler.box.outageUntil = Infinity;                     // switched off: the demo has nobody to plug it in, so it comes back
    now += 26000;
    expect((await box.fetch('http://' + DEMO_HOST + '/pb/version.txt')).status).toBe(200);
  });

  test('backs up to a real ZIP file', async () => {
    const box = demoBox();
    const r = await box.fetch('http://' + DEMO_HOST + '/api/teleporter', { headers: { sid: DEMO_SID } });
    const bytes = new Uint8Array(await r.arrayBuffer());
    expect(Array.from(bytes.slice(0, 4))).toEqual([0x50, 0x4B, 0x03, 0x04]);
    expect(Array.from(bytes.slice(-22, -18))).toEqual([0x50, 0x4B, 0x05, 0x06]);
  });
});

describe('demo mode', () => {
  test('starts, says so, survives the restart for a language, and leaves to the find screen', async () => {
    const storage = memory(), keychain = secrets();
    const connection = createConnection({ boxes: createBoxesStore(storage), sessions: createSessions(keychain) });
    const deps = { connection, storage, host: DEMO_HOST, sid: DEMO_SID, createBox: (lang: 'en' | 'ar') => demoBox(lang) };
    const mode = createDemoMode(deps);
    await mode.start();
    expect(mode.active.get()).toBe(true);
    expect(storage.data.get(DEMO_KEY)).toBe('1');
    expect(connection.gate.get().phase).toBe('ready');

    // The restart: a new app on the same storage comes back to the demo.
    const again = createConnection({ boxes: createBoxesStore(storage), sessions: createSessions(keychain) });
    const mode2 = createDemoMode({ ...deps, connection: again });
    expect(await mode2.restore()).toBe(true);
    expect(again.gate.get().phase).toBe('ready');

    await mode2.leave();
    expect(mode2.active.get()).toBe(false);
    expect(storage.data.has(DEMO_KEY)).toBe(false);
    expect(again.gate.get().phase).toBe('find');
    expect(again.inDemo()).toBe(false);
  });

  test('"Look for the box" in the demo leaves it', async () => {
    const storage = memory();
    const connection = createConnection({ boxes: createBoxesStore(storage), sessions: createSessions(secrets()) });
    const mode = createDemoMode({ connection, storage, host: DEMO_HOST, sid: DEMO_SID, createBox: (lang) => demoBox(lang) });
    await mode.start();
    connection.findAgain();
    await new Promise((r) => setTimeout(r, 0));
    expect(mode.active.get()).toBe(false);
    expect(storage.data.has(DEMO_KEY)).toBe(false);
  });
});
