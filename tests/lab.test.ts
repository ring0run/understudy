import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { Ring0Error, type Ring0Client, type Sandbox, type RaceView } from '@ring0/sdk';
import { Store, capture } from '../src/config';
import { Lab } from '../src/lab';
import { Fleet, verifyRace, verifyVM, report } from '../src/infra';
import type { Settings, Experiment } from '../src/types';
import { answer } from '../src/models';
import { server } from '../src/server';

let dir: string;
let store: Store;
let lab: Lab;
const cfg: Settings = {
  orgId: 'org-test',
  maxTurns: 2,
  limit: 0.5,
  ttl: 3600,
  providers: [{ id: 'local', url: 'http://127.0.0.1:1234/v1', models: ['test', 'second'] }],
};
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'understudy-test-'));
  store = new Store(dir);
  lab = new Lab(cfg, store, () => {
    throw new Error('unexpected live connection');
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  rmSync(dir, { recursive: true, force: true });
});
function practice() {
  return lab.create('Experiment', store.sources[0].digest, [], true, true);
}

it('stages only explicit reviewed files with a stable digest', () => {
  const write = (file: string, text: string) => writeFileSync(join(dir, file), text);
  write('city.toml', '[workspace]');
  write('work.md', 'tasks');
  write('notes.md', 'old\r\n');
  write('else.md', 'unselected');
  const a = capture(dir, 'A', ['work.md', 'notes.md']);
  expect(a.digest).toBe(capture(dir, 'B', ['notes.md', 'work.md']).digest);
  expect(a.files).toEqual({ 'project/work.md': 'tasks', 'project/notes.md': 'old\n' });
  write('work.md', 'api_key = "this-should-be-rejected"');
  symlinkSync(join(dir, 'notes.md'), join(dir, 'link.md'));
  write('large.md', 'a'.repeat(16385));
  for (const file of ['work.md', 'link.md', '../notes.md', 'city.toml', 'large.md', '.env', '/etc/hosts'])
    expect(() => capture(dir, 'test', [file])).toThrow();
});
it('keeps a blind comparison private, attributes prompts, locks jobs and persists only local state', async () => {
  const id = practice();
  const e = lab.find(id);
  const visible = () => lab.catalog().experiments[0].branches[0];
  expect(visible().model).toBe('Hidden');
  lab.act(id, 'ask', 'all', 'First');
  expect(() => lab.act(id, 'archive')).toThrow(/busy/);
  await lab.wait(id);
  expect(e.branches[0].turns[0].started).toBe(e.branches[1].turns[0].started);
  lab.act(id, 'ask', 'B', 'Follow-up');
  await lab.wait(id);
  expect(e.branches.map((b) => b.turns.length)).toEqual([1, 2]);
  lab.act(id, 'favorite', 'A');
  lab.act(id, 'blind');
  expect(visible().model).toMatch(/^sample\//);
  expect(visible().favorite).toBe(true);
  lab.act(id, 'reset', 'B');
  await lab.wait(id);
  expect(e.branches.map((b) => b.turns.length)).toEqual([1, 0]);
  expect(() => lab.act(id, 'ask', 'all', 'Attempt 3')).toThrow(/limit/);
  lab.act(id, 'archive');
  await lab.wait(id);
  expect(new Store(dir).experiments[0].closed).toBe(true);
  expect(statSync(store.file).mode & 0o777).toBe(0o600);
  expect(() => lab.act(id, 'ask', 'A', 'Oops')).toThrow(/archived/);
});
it('rejects unknown sources, unconfigured model IDs and excess inputs before provisioning', () => {
  const digest = store.sources[0].digest;
  expect(() => lab.create('x', 'oops', [], false)).toThrow(/source/);
  expect(() => lab.create('x', digest, ['local/test'], false)).toThrow(/two/);
  expect(() => lab.create('x', digest, ['local/test', 'https://example.org'], false)).toThrow(/configured/);
  expect(() => lab.act(practice(), 'ask', 'A', 'x'.repeat(4001))).toThrow(/4,000/);
});

function experiment(): Experiment {
  const e = lab.find(practice());
  e.mode = 'ring0';
  e.org = cfg.orgId;
  e.seed = 'seed';
  e.race = 'race';
  for (const b of e.branches) b.vm = `vm${b.label}`;
  return e;
}
function view(e: Experiment) {
  const name = `understudy-${e.id}`;
  const branches = e.branches.map(
    (b) =>
      ({
        id: b.vm,
        name: `${name}-${b.label.toLowerCase()}`,
        hard_ttl_secs: 3600,
        ttl_action: 'destroy',
        state: 'running',
        network_policy: { inbound: 'ring0-only', outbound: 'deny' },
      }) as Sandbox,
  );
  const race = {
    id: e.race,
    org_id: e.org,
    source_sandbox_id: e.seed,
    name,
    branch_ids: branches.map((v) => v.id),
  };
  return { race, branches } as RaceView;
}
const orgs = { active_org_id: 'org-test', orgs: [{ id: 'org-test', auto_attach_default_vlan: false }] };
it.each([
  { ...orgs, active_org_id: 'org-else' },
  { ...orgs, orgs: [{ id: 'org-test', auto_attach_default_vlan: true }] },
  { ...orgs, orgs: [] },
])('blocks remote writes when organization checks fail', async (state) => {
  const createSandbox = vi.fn();
  const client = { listOrgs: async () => state, createSandbox } as unknown as Ring0Client;
  const fleet = new Fleet(cfg, client);
  const e = experiment();
  await expect(fleet.create(e, vi.fn())).rejects.toThrow(/organization/);
  await expect(fleet.destroy(e)).rejects.toThrow(/organization/);
  expect(createSandbox).not.toHaveBeenCalled();
});
it('rejects an unexpected source, branch, VLAN, mounted volume, expired TTL or open network', () => {
  const e = experiment();
  const v = view(e);
  verifyRace(e, v);
  for (const patch of [
    { org_id: 'another' },
    { name: 'another' },
    { source_sandbox_id: 'unrelated' },
    { branch_ids: ['vmA', 'vmA'] },
  ]) {
    expect(() => verifyRace(e, { ...v, race: { ...v.race, ...patch } })).toThrow();
  }
  const vm = v.branches[0];
  for (const patch of [
    { name: 'another' },
    { id: 'seed' },
    { vlan_id: 'x' },
    { attached_volumes: [{}] },
    { ttl_action: 'hibernate' },
    { hard_ttl_secs: 0 },
    { network_policy: { outbound: 'allow', inbound: 'ring0-only' } },
  ]) {
    expect(() => verifyVM({ ...vm, ...patch } as Sandbox, vm.id, vm.name ?? '')).toThrow();
  }
});
it('only purges an owned race, detects survivors and tolerates expired resources', async () => {
  const e = experiment(),
    v = view(e);
  const cancelRace = vi.fn(async () => ({}));
  const missing = new Ring0Error('missing', { status: 404 });
  const client = {
    listOrgs: async () => orgs,
    getRace: vi.fn(async () => v),
    getSandbox: vi.fn(async (): Promise<Sandbox> => {
      throw missing;
    }),
    cancelRace,
  };
  const fleet = new Fleet(cfg, client as unknown as Ring0Client);
  v.race.name = 'outside';
  await expect(fleet.destroy(e)).rejects.toThrow(/ownership/);
  expect(cancelRace).not.toHaveBeenCalled();
  v.race.name = `understudy-${e.id}`;
  client.getSandbox.mockResolvedValueOnce(v.branches[0]);
  await expect(fleet.destroy(e)).rejects.toThrow(/still exists/);
  expect(cancelRace).toHaveBeenCalledWith('race', { purge: true });
  client.getRace.mockRejectedValueOnce(missing);
  await fleet.destroy(e);
  expect(cancelRace).toHaveBeenCalledTimes(1);
});
it('keeps cleanup errors visible and never exposes raw provider errors', async () => {
  const invalid = new Lab(
    cfg,
    store,
    () =>
      ({
        create: async () => {
          throw new Error('private');
        },
        destroy: async () => {
          throw new Error('private');
        },
      }) as unknown as Fleet,
  );
  const id = invalid.create('x', store.sources[0].digest, ['local/test', 'local/second'], false);
  const e = await invalid.wait(id);
  expect(e.closed).toBeFalsy();
  expect(e.failure).toContain('cleanup');
  expect(e.failure).not.toContain('private');
  expect(report(new Ring0Error('private', { status: 403 }))).not.toContain('private');
});
function api(message: object) {
  return Response.json({ choices: [{ message }], usage: { cost: 0.001, total_tokens: 100 } });
}
function edit(path: string) {
  return api({
    tool_calls: [
      {
        id: '123',
        type: 'function',
        function: { name: 'write_file', arguments: JSON.stringify({ path, text: 'new' }) },
      },
    ],
  });
}
it('feeds back successful writes and aggregates inference metrics across calls', async () => {
  const branch = experiment().branches[0];
  branch.model = 'local/test';
  const mock = vi
    .fn()
    .mockResolvedValueOnce(edit('project/incident.md'))
    .mockResolvedValueOnce(api({ content: 'Saved' }));
  vi.stubGlobal('fetch', mock);
  const write = vi.fn();
  const turn = { input: 'update incident', started: 0, edits: [] };
  await answer(cfg, branch, turn, write);
  expect(turn).toMatchObject({ output: 'Saved', edits: ['project/incident.md'], tokens: 200, cost: 0.002 });
  expect(write).toHaveBeenCalledOnce();
  expect(mock.mock.calls[0][0]).toBe('http://127.0.0.1:1234/v1/chat/completions');
  expect(mock.mock.calls[1][1].body).toContain('Saved in this branch');
});
it('blocks unauthorized tools and bounds repeated edits', async () => {
  const branch = experiment().branches[0];
  branch.model = 'local/test';
  const write = vi.fn();
  const run = () => answer(cfg, branch, { input: 'test', started: 1, edits: [] }, write);
  for (const path of ['../city.toml', 'memory/MEMORY.md', 'project/new.md']) {
    vi.stubGlobal('fetch', async () => edit(path));
    await expect(run()).rejects.toThrow(/Blocked/);
  }
  expect(write).not.toHaveBeenCalled();
  const repeat = vi.fn(async () => edit('project/incident.md'));
  vi.stubGlobal('fetch', repeat);
  await expect(run()).rejects.toThrow(/limit/);
  expect(repeat).toHaveBeenCalledTimes(3);
});
it('rejects cross-site reads and writes, unconfirmed organization and arbitrary file paths', async () => {
  const app = server(lab);
  await new Promise<void>((resolve) => app.listen(0, '127.0.0.1', resolve));
  const addr = app.address();
  if (!addr || typeof addr === 'string') throw Error('missing address');
  const url = `http://127.0.0.1:${addr.port}`;
  const body = JSON.stringify({
    name: 'test',
    models: ['local/test', 'local/second'],
    digest: store.sources[0].digest,
    practice: false,
    blind: false,
  });
  try {
    const headers = { 'content-type': 'application/json', 'x-understudy': '1' };
    expect((await fetch(`${url}/api/state`, { headers: { Origin: 'https://example.org' } })).status).toBe(
      403,
    );
    expect((await fetch(`${url}/api/create`, { method: 'POST', body })).status).toBe(400);
    expect((await fetch(`${url}/api/create`, { method: 'POST', body, headers })).status).toBe(400);
    expect((await fetch(`${url}/assets/..%2fconfig.json`)).status).toBe(404);
    expect((await fetch(`${url}/api/state`)).status).toBe(200);
    expect(store.experiments).toHaveLength(0);
  } finally {
    app.close();
  }
});

it('supports read-only chat endpoints and rejects unsolicited writes', async () => {
  const branch = experiment().branches[0];
  branch.model = 'local/test';
  const readonly = { ...cfg, providers: [{ ...cfg.providers[0], tools: false }] };
  const mock = vi
    .fn()
    .mockResolvedValueOnce(api({ content: 'A reply', tool_calls: null }))
    .mockResolvedValueOnce(edit('project/incident.md'));
  vi.stubGlobal('fetch', mock);
  const write = vi.fn();
  const ask = () => answer(readonly, branch, { input: 'hello', started: 1, edits: [] }, write);
  await ask();
  expect(JSON.parse(mock.mock.calls[0][1].body)).not.toHaveProperty('tools');
  await expect(ask()).rejects.toThrow(/read-only/);
  expect(write).not.toHaveBeenCalled();
});
