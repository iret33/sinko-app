// My box (src/state/myBox.ts) against a fake box that answers as FTL does: what a restore sends and says (a file Pi-hole refuses, one it takes
// nothing from, one without Sinko's groups, which puts the safety copy back), every way the password check can go on a box with two-factor
// sign-in (the page reads a wrong or reused code as a lost session and says nothing), and when the box is read, on a fake clock.
import assert from 'node:assert/strict';

import { ApiError, BoxClock, type CallOptions, type Client } from '../../src/api/client';
import { POLL, RESTORE_IMPORT, defaultState, parseState, timing, type SinkoState } from '../../src/core';
import { setLang } from '../../src/i18n';
import { createMyBox, createStore, type BoxFiles, type BoxSession, type BoxView, type BoxWatch, type MyBox } from '../../src/state';

type Call = { method: string; path: string; opts: CallOptions };
type Answer = (c: Call) => unknown;

const FTL_2FA_MISSING = new ApiError(400, 'No 2FA token found in JSON payload', { error: { key: 'bad_request', message: 'No 2FA token found in JSON payload', hint: null } });
const FTL_2FA_WRONG = new ApiError(401, 'Invalid 2FA token', { error: { key: 'unauthorized', message: 'Invalid 2FA token', hint: null } });
const FTL_2FA_REUSED = new ApiError(401, 'Reused 2FA token', { error: { key: 'unauthorized', message: 'Reused 2FA token', hint: 'wait for new token' } });
const wrongPassword = (totp: boolean) => new ApiError(401, 'Unauthorized', { session: { valid: false, totp, sid: null, validity: -1, message: 'password incorrect' } });
const SINKO_GROUPS = ['Default', 'pb-kids', 'pb-offline', 'pb-paused', 'pb-state', 'pb-svc-youtube'].map((name, id) => ({ id, name, enabled: false, comment: '' }));

/** A fake box with a fake phone: answers per request, records every call, and runs timers only when told. */
function harness(answer: Answer) {
  let phone = 1000000;
  const calls: Call[] = [];
  const toasts: { text: string; error: boolean }[] = [];
  const ended: string[] = [];
  const offered: { bytes: Uint8Array; name: string }[] = [];
  const writes: SinkoState[] = [];
  let changed: string | null = null;
  let lostHandler: (() => void) | null = null;
  let down = false;
  let state = defaultState();
  state.update.checked = 1;
  const timers: { at: number; f: () => void; id: number }[] = [];
  let ids = 0;
  const appState = { currentState: 'active' as string, addEventListener: () => ({ remove() {} }) };

  const client: Client = {
    clock: new BoxClock(() => phone),
    async call<T>(method: string, path: string, opts?: CallOptions): Promise<T> {
      const c = { method, path, opts: opts || {} };
      calls.push(c);
      if (down) throw new ApiError(0, 'Cannot reach the family box. Check that it is switched on and connected.');
      if (method === 'GET' && path === '/api/groups/pb-state') return { groups: [{ id: 4, name: 'pb-state', enabled: false, comment: JSON.stringify(state) }] } as T;
      const a = answer(c);
      if (a instanceof Error) throw a;
      return (await a) as T;
    },
  };
  const view = createStore<BoxView>({ model: null, banner: '', busy: false, action: null, outcome: null, catalog: null, domainMap: null,
    boxInfo: null, notice: null, loadedAt: 0 });
  const session = {
    view,
    load: async () => null,
    model: () => ({ state }),
    toast: (text: string, error?: boolean) => { toasts.push({ text, error: !!error }); },
    async writeState(mutate: (st: SinkoState) => void) {
      const next = parseState(JSON.stringify(state));
      mutate(next);
      state = next;
      writes.push(JSON.parse(JSON.stringify(next)) as SinkoState);
    },
  } as unknown as BoxSession;
  const watch = { sweep: () => {}, onUpdateWithdrawn: () => () => {} } as unknown as BoxWatch;
  const files: BoxFiles = {
    part: (bytes, name) => new Blob([bytes as BlobPart], { type: 'application/zip' + ';name=' + name }),
    offer: async (bytes, name) => { offered.push({ bytes, name }); },
  };
  const my: MyBox = createMyBox({
    session, client, watch, files, appState,
    account: {
      endSession: async (note?: string) => { ended.push(note || ''); },
      onSessionLost: (h) => { lostHandler = h; },
      changePassword: async (password, patch) => { await patch(); changed = password; },
    },
    now: () => phone,
    setTimeout: (f, ms) => { const id = ++ids; timers.push({ at: phone + ms, f, id }); return id; },
    clearTimeout: (id) => { const i = timers.findIndex((x) => x.id === id); if (i >= 0) timers.splice(i, 1); },
    random: () => 0.5,
    sleep: async () => {},
  });
  /** Moves the phone's clock, running every timer that falls due, in order (and what their answers start). */
  async function advance(ms: number) {
    const end = phone + ms;
    for (;;) {
      await new Promise((r) => setImmediate(r));
      timers.sort((a, b) => a.at - b.at);
      const next = timers[0];
      if (!next || next.at > end) break;
      timers.shift();
      phone = Math.max(phone, next.at);
      next.f();
    }
    phone = end;
    await new Promise((r) => setImmediate(r));
  }
  return {
    my, calls, toasts, ended, offered, writes, appState, advance,
    state: () => state, setState: (s: SinkoState) => { state = s; }, setDown: (d: boolean) => { down = d; },
    changed: () => changed, lost: () => lostHandler,
    paths: () => calls.map((c) => c.method + ' ' + c.path),
  };
}

beforeAll(() => { setLang('en'); });

describe('restore (pb-box.js onRestore)', () => {
  const file = (size = 1000) => ({ name: 'sinko-backup-2026-10-24.zip', size, part: new Blob(['PK zip'], { type: 'application/zip' }) });
  const groupsAnswer = (groups: unknown[]) => ({ groups });

  test('a file Pi-hole refuses (not a zip): "not a Sinko backup", nothing else is changed', async () => {
    const h = harness((c) => {
      if (c.method === 'GET' && c.path === '/api/teleporter') return { bytes: new Uint8Array([1, 2, 3]) };
      if (c.method === 'POST' && c.path === '/api/teleporter') return new ApiError(400, 'Invalid ZIP file uploaded', { error: { key: 'invalid_zip' } });
      return {};
    });
    assert.equal(await h.my.restore(file()), false);
    assert.deepEqual(h.paths(), ['GET /api/groups/pb-state', 'GET /api/teleporter', 'POST /api/teleporter']);
    const post = h.calls[2];
    const form = post.opts.form as FormData;
    assert.equal(form.get('import'), JSON.stringify(RESTORE_IMPORT), 'only the gravity tables, spelled out');
    assert.ok(form.get('file') instanceof Blob);
    assert.equal((form.get('file') as File).name, 'sinko-backup-2026-10-24.zip');
    assert.equal(h.writes.length, 0, 'the state is not touched');
    assert.deepEqual(h.my.view.get().restore, { busy: false, message: { text: 'That file is not a Sinko backup. Nothing was changed.', tone: 'bad' } });
  });

  test('a zip Pi-hole takes nothing from (it lists what it processed, and no group table is among it): also "not a Sinko backup"', async () => {
    const h = harness((c) => {
      if (c.path === '/api/teleporter' && c.method === 'GET') return { bytes: new Uint8Array([1]) };
      if (c.path === '/api/teleporter') return { files: ['etc/pihole/pihole.toml'] };
      return {};
    });
    assert.equal(await h.my.restore(file()), false);
    assert.equal(h.calls.filter((c) => c.path === '/api/teleporter' && c.method === 'POST').length, 1);
    assert.equal(h.my.view.get().restore.message!.text, 'That file is not a Sinko backup. Nothing was changed.');
  });

  test('a zip without Sinko\'s groups: the safety copy taken just before goes back, and the state is not written', async () => {
    const safety = new Uint8Array([80, 75, 3, 4, 9, 9]);
    let posts = 0;
    const h = harness((c) => {
      if (c.path === '/api/teleporter' && c.method === 'GET') return { bytes: safety };
      if (c.path === '/api/teleporter') { posts++; return { files: ['etc/pihole/gravity.db->group', 'etc/pihole/gravity.db->client'] }; }
      if (c.path === '/api/groups') return groupsAnswer(posts === 1 ? [{ id: 0, name: 'Default' }, { id: 1, name: 'pb-kids' }] : SINKO_GROUPS);
      return {};
    });
    assert.equal(await h.my.restore(file()), false);
    assert.deepEqual(h.paths(), ['GET /api/groups/pb-state', 'GET /api/teleporter', 'POST /api/teleporter', 'GET /api/groups', 'POST /api/teleporter']);
    const back = h.calls[4].opts.form as FormData;
    assert.equal((back.get('file') as File).name, 'safety.zip');
    assert.deepEqual(new Uint8Array(await (back.get('file') as Blob).arrayBuffer()), safety, 'exactly the copy taken before');
    assert.equal(back.get('import'), JSON.stringify(RESTORE_IMPORT));
    assert.equal(h.writes.length, 0);
    assert.equal(h.calls.some((c) => c.path === '/api/action/gravity'), false, 'nothing to rebuild');
    assert.equal(h.my.view.get().restore.message!.text, 'That file is not a Sinko backup. Nothing was changed.');
  });

  test('a good backup: the box keeps its own update, power, counter and setup fields, the lists are rebuilt, and it says how that went', async () => {
    for (const [text, tone, words] of [
      ['[i] x\n  [i] Target: https://a\r\x1b[K  [✓] Status: Retrieval successful\n[✓] Swapping databases\n', '', 'Restored. Devices, apps and rules are back as in the file, and filtering is ready.'],
      ['[i] x\n  [i] Target: https://a\r\x1b[K  [✗] Status: Connection Refused\n', 'warn', 'Restored, but the box could not confirm'],
      [null, 'warn', 'Restored, but the box could not confirm'],
    ] as const) {
      let groupReads = 0;
      const h = harness((c) => {
        if (c.path === '/api/teleporter' && c.method === 'GET') return { bytes: new Uint8Array([1]) };
        if (c.path === '/api/teleporter') {
          // The backup's own state comes with the file: an old update request and a restart that must not come back to life.
          const restored = defaultState();
          restored.update.request = 1700000000000;
          restored.power = { request: 1700000000001, action: 'reboot' };
          restored.schedule.enabled = true;
          h.setState(restored);
          return { files: ['etc/pihole/gravity.db->group'] };
        }
        if (c.path === '/api/groups') { groupReads++; return groupReads < 3 ? new ApiError(0, 'no answer') : groupsAnswer(SINKO_GROUPS); }
        if (c.path === '/api/action/gravity') return text === null ? new ApiError(0, 'cut off') : { text };
        return {};
      });
      const before = h.state();
      before.telemetry = { on: true };
      before.setup = { done: true };
      assert.equal(await h.my.restore(file()), true);
      assert.equal(groupReads, 3, 'Pi-hole may be busy right after an import: asked again');
      const gravity = h.calls.find((c) => c.path === '/api/action/gravity')!;
      assert.deepEqual([gravity.method, gravity.opts.text, gravity.opts.timeoutMs, gravity.opts.quiet401], ['POST', true, 0, true], 'no time limit, never signs out');
      const st = h.state();
      assert.equal(st.update.request, null, 'the backup\'s update request is gone');
      assert.deepEqual(st.power, { request: null, action: null });
      assert.deepEqual([st.telemetry, st.setup], [{ on: true }, { done: true }]);
      assert.equal(st.schedule.enabled, true, 'bedtime comes from the backup');
      const msg = h.my.view.get().restore.message!;
      assert.equal(msg.tone, tone);
      assert.ok(msg.text.startsWith(words), msg.text);
    }
  });

  test('a file over 20 MB is not a Sinko backup: nothing is sent', async () => {
    const h = harness(() => ({}));
    assert.equal(h.my.tooBig({ size: 20 * 1024 * 1024 + 1 }), true);
    assert.equal(h.my.tooBig({ size: 20 * 1024 * 1024 }), false);
    assert.equal(await h.my.restore(file(21 * 1024 * 1024)), false);
    assert.equal(h.calls.length, 0);
    assert.equal(h.my.view.get().restore.message!.text, 'That file is not a Sinko backup. Nothing was changed.');
  });

  test('another failure says what it was; a lost session says nothing here', async () => {
    let h = harness((c) => (c.path === '/api/teleporter' && c.method === 'GET' ? new ApiError(500, 'HTTP 500') : {}));
    await h.my.restore(file());
    assert.equal(h.my.view.get().restore.message!.text, 'The file could not be restored: HTTP 500');
    h = harness((c) => (c.path === '/api/teleporter' && c.method === 'GET' ? new ApiError(401, 'Your session ended.') : {}));
    await h.my.restore(file());
    assert.equal(h.my.view.get().restore.message, null);
    assert.equal(h.my.view.get().restore.busy, false);
  });
});

describe('backup (pb-box.js onBackup)', () => {
  test('the Teleporter archive, as bytes, offered under the day\'s name', async () => {
    const zip = new Uint8Array([80, 75, 3, 4]);
    const h = harness((c) => (c.path === '/api/teleporter' ? { bytes: zip } : {}));
    await h.my.backup();
    assert.deepEqual([h.calls[0].method, h.calls[0].opts.bytes], ['GET', true]);
    assert.equal(h.offered.length, 1);
    assert.equal(h.offered[0].bytes, zip);
    assert.match(h.offered[0].name, /^sinko-backup-\d{4}-\d\d-\d\d\.zip$/);
    assert.deepEqual(h.my.view.get().backup, { busy: false, message: { text: 'Backup made. Keep the file private.', tone: '' } });
    const failing = harness(() => new ApiError(0, 'Cannot reach the family box. Check that it is switched on and connected.'));
    await failing.my.backup();
    assert.equal(failing.my.view.get().backup.message!.tone, 'bad');
    assert.match(failing.my.view.get().backup.message!.text, /^The backup could not be made: Cannot reach/);
  });
});

describe('the parent password (pb-box.js onPassword)', () => {
  const form = (o: Partial<{ current: string; next: string; again: string; code: string; codeShown: boolean }> = {}) =>
    ({ current: 'old-password', next: 'new-password', again: 'new-password', code: '', codeShown: false, ...o });
  /** The box's answers to the proof (POST /api/auth) in turn; everything else works. */
  function box(...proofs: (ApiError | object)[]) {
    return harness((c) => {
      if (c.method === 'POST' && c.path === '/api/auth') { const p = proofs.shift(); return p instanceof ApiError ? p : p; }
      return {};
    });
  }
  const ok = { session: { valid: true, totp: false, sid: 'second-session', validity: 1800 } };

  test('the form\'s own checks come first, and send nothing', async () => {
    const h = box();
    assert.deepEqual(await h.my.changePassword(form({ current: '' })), { ok: false, error: 'Type your current password first.', focus: 'current', showCode: false });
    assert.equal((await h.my.changePassword(form({ next: 'short', again: 'short' }))).ok, false);
    assert.deepEqual(await h.my.changePassword(form({ again: 'other-password' })),
      { ok: false, error: 'The two new passwords are not the same.', focus: 'again', showCode: false });
    assert.deepEqual(await h.my.changePassword(form({ next: 'old-password', again: 'old-password' })),
      { ok: false, error: 'Choose a password that is different from the current one.', focus: 'next', showCode: false });
    assert.deepEqual(await h.my.changePassword(form({ codeShown: true, code: '12a456' })),
      { ok: false, error: 'Enter the 6-digit code too.', focus: 'code', showCode: true });
    assert.equal(h.calls.length, 0);
  });

  test('right: the current password is proved with a second session, which is deleted, then the new one is set and the session ends', async () => {
    const h = box(ok);
    assert.deepEqual(await h.my.changePassword(form()), { ok: true });
    assert.deepEqual(h.paths(), ['POST /api/auth', 'DELETE /api/auth', 'PATCH /api/config']);
    assert.deepEqual([h.calls[0].opts.body, h.calls[0].opts.noSid, h.calls[0].opts.quiet401], [{ password: 'old-password' }, true, true]);
    assert.deepEqual([h.calls[1].opts.sid, h.calls[1].opts.quiet401], ['second-session', true], 'only the second session is closed');
    assert.deepEqual(h.calls[2].opts.body, { config: { webserver: { api: { password: 'new-password' } } } });
    assert.equal(h.changed(), 'new-password', 'the connection ends the session (and keeps the new password when asked to)');
  });

  test('two-factor: the code is asked for once, then sent as a number', async () => {
    const h = box(FTL_2FA_MISSING, ok);
    assert.deepEqual(await h.my.changePassword(form()), { ok: false, error: 'Enter the 6-digit code too.', focus: 'code', showCode: true });
    assert.equal(h.paths().includes('PATCH /api/config'), false);
    assert.deepEqual(await h.my.changePassword(form({ codeShown: true, code: ' 012345 ' })), { ok: true });
    assert.deepEqual(h.calls.find((c, i) => i > 0 && c.path === '/api/auth' && c.method === 'POST')!.opts.body, { password: 'old-password', totp: 12345 });
  });

  test('two-factor: a wrong code and a code used already are the code\'s problems (the page says nothing for them)', async () => {
    let h = box(FTL_2FA_WRONG);
    assert.deepEqual(await h.my.changePassword(form({ codeShown: true, code: '111111' })),
      { ok: false, error: 'That code is not right. Enter the 6-digit code your authenticator app shows now.', focus: 'code', showCode: true });
    h = box(FTL_2FA_REUSED);
    assert.deepEqual(await h.my.changePassword(form({ codeShown: true, code: '111111' })),
      { ok: false, error: 'That code was just used. Wait for the next code, then enter it.', focus: 'code', showCode: true });
    h = box(FTL_2FA_WRONG);
    assert.equal((await h.my.changePassword(form())).ok, false, 'a code problem before the field was shown shows it');
    assert.equal(h.ended.length, 0, 'never taken for a lost session');
  });

  test('a wrong current password: on a box with two-factor the code is asked for first, then both are asked again', async () => {
    let h = box(wrongPassword(true), wrongPassword(true));
    assert.deepEqual(await h.my.changePassword(form()), { ok: false, error: 'Enter the 6-digit code too.', focus: 'code', showCode: true });
    assert.deepEqual(await h.my.changePassword(form({ codeShown: true, code: '123456' })),
      { ok: false, error: 'Enter the password and the 6-digit code.', focus: 'code', showCode: true });
    h = box(wrongPassword(false));
    assert.deepEqual(await h.my.changePassword(form()), { ok: false, error: 'The current password is not right.', focus: 'current', showCode: false });
    h = box({ session: { valid: false, totp: false, sid: null } });
    assert.equal((await h.my.changePassword(form())).ok, false, 'an answer without a valid session is a wrong password too');
  });

  test('too many sessions, too many tries, and a failure of the new password', async () => {
    let h = box(new ApiError(429, 'API seats exceeded', { error: { key: 'api_seats_exceeded', message: 'API seats exceeded' } }));
    assert.equal((await h.my.changePassword(form()) as { error: string }).error, 'Too many open sessions. Sign out on another device or wait 30 minutes.');
    h = box(new ApiError(429, 'Rate-limiting login attempts', { error: { key: 'rate_limiting', message: 'Rate-limiting login attempts' } }));
    assert.equal((await h.my.changePassword(form()) as { error: string }).error, 'Too many wrong tries. Wait a little, then try again.');
    h = harness((c) => (c.method === 'POST' ? ok : c.method === 'PATCH' ? new ApiError(500, 'HTTP 500') : {}));
    assert.deepEqual(await h.my.changePassword(form()), { ok: false, error: 'The password was not changed: HTTP 500', focus: null, showCode: false });
    assert.equal(h.changed(), null);
  });
});

describe('reading the box (startPolling, setFast)', () => {
  const reads = (h: ReturnType<typeof harness>, path: string) => h.calls.filter((c) => c.path === path).length;
  const healthOk = (c: Call) => (c.path === '/api/info/system' ? { system: { uptime: 100 } } : c.path === '/pb/version.txt' ? { text: '3.1.0\n' } : {});

  test('the state every 4 s, every 1.5 s while a request is on its way, the health every 15 s; nothing once the parent leaves', async () => {
    const h = harness(healthOk);
    const blur = h.my.focus();
    assert.equal(h.lost() !== null, true, 'a lost session is this screen\'s to judge while it is in front');
    await h.advance(200);
    assert.equal(reads(h, '/api/groups/pb-state'), 1, 'at once');
    assert.equal(reads(h, '/api/info/system'), 1);
    await h.advance(POLL.state * 3);
    assert.equal(reads(h, '/api/groups/pb-state'), 4);
    await h.my.check();
    await h.advance(POLL.state);                                   // the round planned before the request (the page's setFast changes the next ones)
    const before = reads(h, '/api/groups/pb-state');
    await h.advance(POLL.fast * 4 + 100);
    assert.equal(reads(h, '/api/groups/pb-state') - before, 4, 'every 1.5 s while the check is on its way');
    const health = reads(h, '/api/info/system');
    await h.advance(POLL.health);
    assert.equal(reads(h, '/api/info/system'), health + 1, 'the health every 15 s');
    blur();
    assert.equal(h.lost(), null, 'given back');
    const after = reads(h, '/api/groups/pb-state');
    await h.advance(60000);
    assert.equal(reads(h, '/api/groups/pb-state'), after);
  });

  test('nothing while the app is in the background', async () => {
    const h = harness(healthOk);
    h.appState.currentState = 'background';
    h.my.focus();
    await h.advance(30000);
    assert.equal(reads(h, '/api/groups/pb-state'), 0);
  });

  test('silence: the update card says the box is restarting, the health card gives up its readings after 6 s, and both come back', async () => {
    const h = harness(healthOk);
    h.my.focus();
    await h.advance(500);
    assert.ok(h.my.view.get().health, 'readings');
    h.setDown(true);
    await h.advance(POLL.state);
    assert.deepEqual([h.my.view.get().update!.waiting, h.my.view.get().healthStale], [true, false], 'one silence does not blank the readings');
    assert.ok(h.my.view.get().health);
    await h.advance(timing.healthDown + 100);
    assert.deepEqual([h.my.view.get().healthStale, h.my.view.get().health], [true, null]);
    h.setDown(false);
    const before = reads(h, '/api/info/system');
    await h.advance(POLL.maxBackoff + 100);
    assert.equal(h.my.view.get().update!.waiting, false);
    assert.ok(reads(h, '/api/info/system') > before, 'read again as soon as the box is back');
    assert.equal(h.my.view.get().healthStale, false);
    assert.ok(h.my.view.get().health);
  });

  test('a lost session: after this phone\'s restart sign in again with the note; during an update say so on the card; else end it', async () => {
    let h = harness(healthOk);
    h.my.focus();
    await h.advance(100);
    await h.my.power('reboot');
    assert.equal(h.state().power.action, 'reboot');
    h.lost()!();
    assert.deepEqual(h.ended, ['The box restarted. Sign in again.']);
    h = harness(healthOk);
    const st = defaultState();
    st.update.status = 'running';
    st.update.at = Math.round(Date.now() / 1000);
    h.setState(st);
    h.my.focus();
    await h.advance(100);
    h.lost()!();
    assert.deepEqual(h.ended, []);
    assert.equal(h.my.view.get().update!.signedOut, true);
    h.my.signInAgain();
    assert.deepEqual(h.ended, ['']);
    h = harness(healthOk);
    h.my.focus();
    h.lost()!();
    assert.deepEqual(h.ended, ['']);
  });

  test('leaving the screen takes back a restart this phone asked for that the box has not taken', async () => {
    const h = harness(healthOk);
    const blur = h.my.focus();
    await h.advance(100);
    await h.my.power('poweroff');
    assert.equal(typeof h.state().power.request, 'number');
    assert.equal(h.my.view.get().power.message, 'boxPowerSent');
    blur();
    await h.advance(10);
    assert.deepEqual(h.state().power, { request: null, action: null });
  });
});

test('timings used here are the page\'s', () => {
  assert.deepEqual([POLL.state, POLL.fast, POLL.health, timing.healthDown], [4000, 1500, 15000, 6000]);
});
