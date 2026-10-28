// My box (src/state/myBox.ts) against the development box, which plays the scheduler's side of the request protocol (mock/scheduler.ts):
// Update now followed to the end (the box goes quiet while it installs, then runs and says the new version), Check again while the box is
// offline, a restart (the box goes away and comes back, and the app signs in again with the note), a restart nobody picks up, and backups:
// one restored as it was, a file that is not a backup, and a backup without Sinko's groups, which the safety copy undoes.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { Client } from '../../src/api/client';
import { timing } from '../../src/core';
import { setLang } from '../../src/i18n';
import {
  createBoxesStore, createConnection, createMyBox, createSessions, createWatch, type BoxFiles, type BoxSession, type Connection, type KeyValueStorage,
  type Model, type MyBox, type SecretStorage,
} from '../../src/state';
import { eventually, newerVersions, startMockBox, type MockBox } from '../mockBox';

const memory = (): KeyValueStorage => {
  const m = new Map<string, string>();
  return { getItem: async (k) => m.get(k) ?? null, setItem: async (k, v) => { m.set(k, v); }, removeItem: async (k) => { m.delete(k); } };
};
const secrets = (): SecretStorage => {
  const m = new Map<string, string>();
  return { getItemAsync: async (k) => m.get(k) ?? null, setItemAsync: async (k, v) => { m.set(k, v); }, deleteItemAsync: async (k) => { m.delete(k); } };
};

let box: MockBox;
let conn: Connection;
let session: BoxSession;
let client: Client;
let my: MyBox;
const offered: { bytes: Uint8Array; name: string }[] = [];
const notices: string[] = [];
const files: BoxFiles = {
  part: (bytes) => new Blob([bytes as BlobPart], { type: 'application/zip' }),
  offer: async (bytes, name) => { offered.push({ bytes, name }); },
};
const blocked = (m: Model) => m.services.filter((s) => s.blocked).map((s) => s.meta.id).sort();
const groupNames = (m: Model | null) => (m ? Object.keys(m.groups).sort() : []);
const zipFile = (bytes: Uint8Array, name: string) => ({ name, size: bytes.length, part: new Blob([bytes as BlobPart], { type: 'application/zip' }) });

/** The backup without Sinko's own groups (Pi-hole drops the relations to the groups that are gone), made with Python's zipfile. */
function withoutSinkoGroups(zip: Uint8Array): Uint8Array {
  const dir = mkdtempSync(join(tmpdir(), 'sinko-zip-'));
  try {
    const src = join(dir, 'in.zip'), out = join(dir, 'out.zip');
    writeFileSync(src, zip);
    const py = [
      'import json, sys, zipfile',
      'with zipfile.ZipFile(sys.argv[1]) as z, zipfile.ZipFile(sys.argv[2], "w") as o:',
      '    for n in z.namelist():',
      '        data = z.read(n)',
      '        if n == "group.json":',
      '            data = json.dumps([g for g in json.loads(data) if not str(g.get("name", "")).startswith("pb-")]).encode()',
      '        o.writestr(n, data)',
    ].join('\n');
    execFileSync('python3', ['-I', '-c', py, src, out]);
    return new Uint8Array(readFileSync(out));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

beforeAll(async () => {
  setLang('en');
  box = await startMockBox();
  await box.dev('/scheduler', { tickSeconds: 600, pickupSeconds: 0.3 });
  conn = createConnection({ boxes: createBoxesStore(memory()), sessions: createSessions(secrets()) });
  await conn.addBox(box.url);
  assert.deepEqual(await conn.signIn('test'), { ok: true });
  session = conn.current.get().session!;
  client = conn.current.get().client!;
  await session.load();
  const watch = createWatch({ session, client });
  my = createMyBox({ session, client, watch, account: conn, files, appState: { currentState: 'active', addEventListener: () => ({ remove() {} }) } });
  session.view.subscribe(() => {
    const n = session.view.get().notice;
    if (n && notices[notices.length - 1] !== n.text) notices.push(n.text);
  });
});
afterAll(async () => { await box.stop(); });

test('Update now, followed to the end: starting, running while the box goes quiet, updated, and the box\'s version read again', async () => {
  const v = await newerVersions(box);
  await box.dev('/scheduler', { latest: v.next, update: { outcome: 'ok', rolledBack: null, runSeconds: 10, outageSeconds: 4 } });
  const blur = my.focus();
  try {
    await eventually(() => my.view.get().installed !== '', 5000, 'the installed version');
    const before = my.view.get().installed;
    assert.equal(before, v.installed);
    await my.check();
    await eventually(() => my.view.get().update?.phase === 'available', 10000, 'the newer version');
    assert.equal(my.view.get().update!.v, v.next);
    await my.update();
    assert.deepEqual([my.view.get().update!.phase, my.view.get().update!.locked], ['starting', true], 'at once');
    const phases = new Set<string>();
    const waiting = new Set<boolean>();
    const stop = my.view.subscribe(() => { const u = my.view.get().update; if (u) { phases.add(u.phase); waiting.add(u.waiting); } });
    try {
      await eventually(() => my.view.get().update?.phase === 'ok', 30000, 'updated');
    } finally { stop(); }
    assert.ok(phases.has('running'), [...phases].join());
    assert.ok(waiting.has(true), 'the box went quiet while it installed');
    await eventually(() => my.view.get().updatedTo === v.next, 10000, 'the version read again');
    assert.equal(my.view.get().installed, v.next, '/pb/version.txt');
    assert.equal(session.view.get().boxInfo!.version, v.next, 'box.json');
    assert.ok(notices.includes('Your box is updated to Sinko ⁦' + v.next + '⁩.'), notices.join(' | '));
    assert.equal(my.view.get().update!.locked, false);
  } finally {
    blur();
  }
});

test('Check again while the box cannot reach the internet: it takes the request, nothing moves, and the card says so', async () => {
  const saved = { ...timing };
  timing.checkOffline = 1500;
  await box.dev('/scheduler', { check: { offline: true } });
  const blur = my.focus();
  try {
    await my.check();
    assert.equal(my.view.get().update!.checking, true);
    await eventually(() => my.view.get().update?.notice === 'boxCheckOffline', 15000, 'could not reach the internet');
    assert.equal(my.view.get().update!.checking, false);
  } finally {
    blur();
    Object.assign(timing, saved);
    await box.dev('/scheduler', { check: { offline: false } });
  }
});

test('Restart: asked, picked up, the box goes away and comes back, and the app signs in again with the note', async () => {
  await box.dev('/scheduler', { power: { outcome: 'act', restartSeconds: 3 } });
  const blur = my.focus();
  try {
    await eventually(() => my.canPower(), 5000, 'the buttons');
    await my.power('reboot');
    assert.equal(my.view.get().power.disabled, true);
    await eventually(() => my.view.get().power.message === 'boxPowerRestarting', 10000, 'restarting');
    await eventually(() => conn.gate.get().phase === 'signIn', 30000, 'signed out when the box is back');
    assert.deepEqual(conn.gate.get(), { phase: 'signIn', note: 'The box restarted. Sign in again.', totp: false });
  } finally {
    blur();
  }
  assert.deepEqual(await conn.signIn('test'), { ok: true });
});

test('A restart nobody picks up: "did not react", and this phone\'s request is taken back', async () => {
  const saved = { ...timing };
  timing.powerStuck = 2000;
  await box.dev('/scheduler', { power: { outcome: 'ignore' } });
  const blur = my.focus();
  try {
    await eventually(() => my.canPower(), 5000, 'the buttons');
    await my.power('reboot');
    await eventually(() => my.view.get().power.message === 'boxPowerStuck', 15000, 'did not react');
    assert.equal(my.view.get().power.bad, true);
    await eventually(async () => (await session.load())!.state.power.request === null, 5000, 'taken back');
  } finally {
    blur();
    Object.assign(timing, saved);
    await box.dev('/scheduler', { power: { outcome: 'act' } });
  }
});

test('Backup and restore: the file brings the children\'s apps back as they were, the box keeps its own fields, and the lists are rebuilt', async () => {
  const blur = my.focus();
  try {
    await my.backup();
    const file = offered[offered.length - 1];
    assert.deepEqual([file.bytes[0], file.bytes[1]], [0x50, 0x4b], 'a zip');
    assert.match(file.name, /^sinko-backup-\d{4}-\d\d-\d\d\.zip$/);
    assert.equal(my.view.get().backup.message!.text, 'Backup made. Keep the file private.');
    let m = (await session.load())!;
    const before = blocked(m);
    const yt = m.services.find((s) => s.meta.id === 'youtube')!;
    await session.putGroup(yt.group, !yt.blocked);
    await session.writeState((st) => { st.setup = { done: true }; });
    m = (await session.load())!;
    assert.notDeepEqual(blocked(m), before);
    assert.equal(await my.restore(zipFile(file.bytes, file.name)), true);
    m = (await session.load())!;
    assert.deepEqual(blocked(m), before, 'as in the file');
    assert.equal(m.state.setup.done, true, 'the box keeps its own setup field (keepBoxFields)');
    assert.deepEqual(my.view.get().restore, { busy: false,
      message: { text: 'Restored. Devices, apps and rules are back as in the file, and filtering is ready.', tone: '' } });
  } finally {
    blur();
  }
});

test('A file that is not a backup changes nothing; a backup without Sinko\'s groups is undone with the safety copy', async () => {
  const blur = my.focus();
  try {
    await my.backup();
    const zip = offered[offered.length - 1].bytes;
    const groups = groupNames(await session.load());
    assert.equal(await my.restore(zipFile(new TextEncoder().encode('not a zip'), 'photo.zip')), false);
    assert.equal(my.view.get().restore.message!.text, 'That file is not a Sinko backup. Nothing was changed.');
    const stripped = withoutSinkoGroups(zip);
    assert.equal(await my.restore(zipFile(stripped, 'other.zip')), false);
    assert.equal(my.view.get().restore.message!.text, 'That file is not a Sinko backup. Nothing was changed.');
    assert.deepEqual(groupNames(await session.load()), groups, 'Sinko\'s groups are back');
  } finally {
    blur();
  }
});
