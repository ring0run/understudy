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
function commandCall(command: string, name = 'bash') {
  return api({
    tool_calls: [
      {
        id: '123',
        type: 'function',
        function: { name, arguments: JSON.stringify({ command }) },
      },
    ],
  });
}
it('runs unrestricted guest commands through multiple tool rounds and reports usage', async () => {
  const branch = experiment().branches[0];
  branch.model = 'local/test';
  const commands = ['id -u', 'df -h /', 'printf ok > /root/sample', 'cat /etc/os-release'];
  const mock = vi.fn();
  for (const command of commands) mock.mockResolvedValueOnce(commandCall(command));
  mock.mockResolvedValueOnce(api({ content: 'Done' }));
  vi.stubGlobal('fetch', mock);
  const shell = vi.fn(async () => ({ output: 'guest output', pid: 212, exitCode: 0 }));
  const turn = { input: 'inspect the machine', started: 0, edits: [] };
  await answer(cfg, branch, turn, shell);
  expect(turn).toMatchObject({
    output: 'Done',
    edits: [],
    tokens: 500,
    cost: 0.005,
    commands: commands.map((command) => ({ command, pid: 212, exitCode: 0 })),
  });
  expect(shell.mock.calls).toEqual(commands.map((c) => [c]));
  expect(mock.mock.calls[0][0]).toBe('http://127.0.0.1:1234/v1/chat/completions');
  const request = JSON.parse(mock.mock.calls[0][1].body);
  expect(request.tools[0].function.name).toBe('bash');
  expect(request).not.toHaveProperty('max_tokens');
  expect(request).not.toHaveProperty('reasoning_effort');
  expect(mock.mock.calls[1][1].body).toContain('guest output');
});
it('rejects unknown tools and stops dispatching commands on cancellation', async () => {
  const branch = experiment().branches[0];
  branch.model = 'local/test';
  const controller = new AbortController();
  const shell = vi.fn(async () => {
    controller.abort();
    return { output: '', exitCode: null, log: '/tmp/progress', pid: 1 };
  });
  const run = () => answer(cfg, branch, { input: 'test', started: 1, edits: [] }, shell, controller.signal);
  vi.stubGlobal('fetch', async () => commandCall('hello', 'unknown'));
  await expect(run()).rejects.toThrow(/unsupported/);
  expect(shell).not.toHaveBeenCalled();
  const mock = vi.fn(async () => commandCall('sleep 30'));
  vi.stubGlobal('fetch', mock);
  await expect(run()).rejects.toMatchObject({ name: 'AbortError' });
  expect(shell).toHaveBeenCalledOnce();
  expect(mock).toHaveBeenCalledOnce();
});
it('routes commands as data to the owned root guest and rejects network or identity drift', async () => {
  const e = experiment(),
    b = e.branches[0];
  const vm = view(e).branches[0];
  b.root = true;
  const open = { ...vm, network_policy: { inbound: 'ring0-only', outbound: 'open' } } as Sandbox;
  const exec = vi.fn(async () => ({
    exit_code: 0,
    stdout: JSON.stringify({ output: '0', pid: 5, exitCode: 0 }),
  }));
  const getSandbox = vi.fn(async () => open);
  const fleet = new Fleet(cfg, { listOrgs: async () => orgs, getSandbox, exec } as unknown as Ring0Client);
  const script = 'printf \'%s\' "$HOME"\nid -u';
  expect(await fleet.shell(e, b, script)).toMatchObject({ output: '0' });
  expect(exec).toHaveBeenCalledWith(
    b.vm,
    expect.objectContaining({
      cmd: 'python3 -I /opt/understudy/worker.py call',
      stdin: JSON.stringify({ op: 'bash', command: script }),
    }),
  );
  for (const patch of [
    { id: 'other' },
    { vlan_id: 'other' },
    { network_policy: vm.network_policy },
    { network_policy: { ...open.network_policy, inbound: 'open' } },
  ]) {
    getSandbox.mockResolvedValueOnce({ ...open, ...patch } as Sandbox);
    await expect(fleet.shell(e, b, script)).rejects.toThrow();
  }
  await expect(fleet.shell(e, { ...b }, script)).rejects.toThrow();
  expect(exec).toHaveBeenCalledOnce();
});
it('records additions, deletions and edits once per prompt and keeps shell output out of the transcript', async () => {
  const e = experiment(),
    b = e.branches[0];
  b.model = 'local/test';
  const before = { ...b.files };
  const after: Record<string, string> = { ...before, 'memory/MEMORY.md': 'updated', 'nested/new.txt': 'new' };
  delete after['project/incident.md'];
  const context = vi.fn().mockResolvedValueOnce(before).mockResolvedValueOnce(after);
  const shell = vi.fn(async () => ({ output: 'private command result', exitCode: 0, pid: 2 }));
  const current = new Lab(cfg, store, () => ({ context, shell }) as unknown as Fleet);
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValueOnce(commandCall('bash project/work.sh'))
      .mockResolvedValueOnce(api({ content: 'Saved' })),
  );
  current.act(e.id, 'ask', 'A', 'make edits');
  await current.wait(e.id);
  expect(b.turns[0].before).toEqual({
    'memory/MEMORY.md': before['memory/MEMORY.md'],
    'nested/new.txt': null,
    'project/incident.md': before['project/incident.md'],
  });
  expect(b.files).toEqual(after);
  expect(JSON.stringify(b.turns)).not.toContain('private command result');
  expect(current.catalog().answering).toEqual([]);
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

it('requires tool support before starting a live experiment', async () => {
  const readonly = { ...cfg, providers: [{ ...cfg.providers[0], tools: false }] };
  const connect = vi.fn();
  const current = new Lab(readonly, store, connect);
  expect(() =>
    current.create('test', store.sources[0].digest, ['local/test', 'local/second'], false),
  ).toThrow(/tool calling/);
  expect(connect).not.toHaveBeenCalled();
  expect(store.experiments).toEqual([]);
});

it('continues from archived copies, preserving blind order and isolating each history without replay', async () => {
  const original = experiment();
  original.closed = true;
  const file = 'project/incident.md';
  for (const [i, b] of original.branches.entries()) {
    b.phase = 'archived';
    b.model = `local/${cfg.providers[0].models[i]}`;
    b.files[file] = `private edit ${b.label}`;
    b.attempts = cfg.maxTurns;
    b.turns = [{ started: 1, input: 'first', output: `reply ${b.label}`, edits: [file] }];
  }
  const saved = structuredClone(original);
  const mock = vi.fn(async () => api({ content: 'new reply' }));
  vi.stubGlobal('fetch', mock);
  const fleet = {
    create: vi.fn(async () => {}),
    context: async (_e: Experiment, b: Experiment['branches'][number]) => ({ ...b.files }),
  };
  const current = new Lab(cfg, store, () => fleet as unknown as Fleet);
  expect(() => current.resume(original.id, 'org-other', 'all', 'test')).toThrow(/organization/);
  expect(() => current.resume(original.id, cfg.orgId, 'all', '  ')).toThrow(/follow-up/);
  expect(() => current.resume(original.id, cfg.orgId, 'C', 'test')).toThrow(/Unknown/);
  expect(fleet.create).not.toHaveBeenCalled();
  const id = current.resume(original.id, cfg.orgId, 'all', 'what next?');
  expect(() => current.resume(original.id, cfg.orgId, 'all', 'what next?')).toThrow(/already/);
  const e = await current.wait(id);
  expect(e.failure).toBeUndefined();
  expect(e.pendingPrompt).toBeUndefined();
  expect(mock).toHaveBeenCalledTimes(2);
  for (const [i, b] of e.branches.entries()) {
    expect(b.vm).toBeUndefined();
    expect(b.model).toBe(original.branches[i].model);
    expect(b.turns.map((t) => t.input)).toEqual(['first', 'what next?']);
    expect(b.attempts).toBe(1);
    const messages = JSON.parse(vi.mocked(fetch).mock.calls[i][1]?.body as string).messages;
    expect(messages).toHaveLength(4);
    expect(messages[0].content).toContain(`private edit ${b.label}`);
    expect(messages[0].content).not.toContain(`private edit ${e.branches[1 - i].label}`);
    expect(messages[2].content).toBe(`reply ${b.label}`);
  }
  expect(current.catalog().experiments[0].branches[0].model).toBe('Hidden');
  expect(e.parent).toBe(original.id);
  e.branches[0].files[file] = 'changed';
  expect(original).toEqual(saved);
  expect(new Store(dir).experiments[1]).toEqual(saved);
});
it('restores new files and memory but refuses traversal in an archive', async () => {
  const id = practice();
  const e = lab.find(id);
  expect(() => lab.resume(id, undefined, 'A', 'question')).toThrow(/Archive/);
  lab.act(id, 'archive');
  await lab.wait(id);
  const next = await lab.wait(lab.resume(id, undefined, 'B', 'question'));
  expect(next.branches.map((b) => b.turns.length)).toEqual([0, 1]);
  e.branches[0].files['memory/MEMORY.md'] = 'different';
  e.branches[0].files['new/notes.txt'] = 'new';
  const restored = await lab.wait(lab.resume(id, undefined, 'A', 'next'));
  expect(restored.branches[0].files).toEqual(e.branches[0].files);
  e.branches[0].files['../unsafe'] = 'outside';
  expect(() => lab.resume(id, undefined, 'A', 'question')).toThrow(/safely/);
});

it('keeps a custom provider key on the controller and routes each request only to its configured endpoint', async () => {
  const tokenFile = join(dir, 'custom.key');
  const token = 'test-only-provider-token';
  writeFileSync(tokenFile, `${token}\n`, { mode: 0o600 });
  const custom = {
    id: 'custom',
    url: 'https://inference.example.test/v1/',
    tokenFile,
    reasoningEffort: 'xhigh',
    models: ['test', 'second', 'third'],
  };
  const settings = { ...cfg, providers: [...cfg.providers, custom] };
  const current = new Lab(settings, store, () => ({ create: async () => {} }) as unknown as Fleet);
  const id = current.create(
    'custom',
    store.sources[0].digest,
    custom.models.map((m) => `custom/${m}`),
    false,
  );
  const e = await current.wait(id);
  expect(e.branches.map((b) => b.reasoningEffort)).toEqual(['xhigh', 'xhigh', 'xhigh']);
  current.act(id, 'blind');
  expect(current.catalog().experiments[0].branches[0].reasoningEffort).toBeUndefined();
  const mock = vi
    .fn()
    .mockResolvedValueOnce(commandCall('id -u'))
    .mockResolvedValueOnce(api({ content: 'root' }));
  vi.stubGlobal('fetch', mock);
  const shell = vi.fn(async () => ({ output: '0', pid: 1, exitCode: 0 }));
  const turn = { input: 'check', started: 1, edits: [] };
  await answer(settings, e.branches[0], turn, shell);
  expect(mock).toHaveBeenCalledTimes(2);
  for (const [url, request] of mock.mock.calls) {
    expect(url).toBe('https://inference.example.test/v1/chat/completions');
    expect(request.headers.Authorization).toBe(`Bearer ${token}`);
    expect(request.redirect).toBe('error');
    expect(request.body).not.toContain(token);
    expect(JSON.parse(request.body)).toMatchObject({ model: 'test', reasoning_effort: 'xhigh' });
  }
  expect(JSON.stringify([current.catalog(), shell.mock.calls, turn])).not.toContain(token);
  expect(JSON.stringify(current.catalog())).not.toContain(tokenFile);
});
it('rejects missing, shared, empty or linked inference key files before provisioning', () => {
  const tokenFile = join(dir, 'provider.key');
  const connect = vi.fn();
  const current = new Lab({ ...cfg, providers: [{ ...cfg.providers[0], tokenFile }] }, store, connect);
  const start = () => current.create('test', store.sources[0].digest, ['local/test', 'local/second'], false);
  expect(start).toThrow(/key file/);
  writeFileSync(tokenFile, 'invalid', { mode: 0o644 });
  expect(start).toThrow(/key file/);
  rmSync(tokenFile);
  writeFileSync(tokenFile, '\n', { mode: 0o600 });
  expect(start).toThrow(/key file/);
  rmSync(tokenFile);
  const target = join(dir, 'other.key');
  writeFileSync(target, 'value', { mode: 0o600 });
  symlinkSync(target, tokenFile);
  expect(start).toThrow(/key file/);
  expect(connect).not.toHaveBeenCalled();
});

it('reports an invalidated upstream login without forwarding the gateway response or retrying', async () => {
  const branch = experiment().branches[0];
  branch.model = 'local/test';
  const mock = vi.fn(async () =>
    Response.json(
      { error: { message: 'auth_unavailable: refresh_token_invalidated private details' } },
      { status: 503 },
    ),
  );
  vi.stubGlobal('fetch', mock);
  await expect(answer(cfg, branch, { input: 'test', started: 1, edits: [] }, vi.fn())).rejects.toThrow(
    /^The inference gateway needs a new upstream login for this model \(HTTP 503\)\.$/,
  );
  expect(mock).toHaveBeenCalledOnce();
});
