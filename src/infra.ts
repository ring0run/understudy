import { Ring0Client, Ring0Error, type Sandbox, type RaceView } from '@ring0/sdk';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { key, root } from './config';
import type { Experiment, Branch, Settings, Files } from './types';

export class Problem extends Error {}
export function report(error: unknown) {
  if (error instanceof Problem) return error.message;
  if (error instanceof Ring0Error)
    return `Ring0 request failed (${error.status || 'transport'}). Check access, limits and connectivity.`;
  return 'Operation failed. Check local configuration and connectivity.';
}
export function requireThat(value: unknown, message: string): asserts value {
  if (!value) throw new Problem(message);
}
const runtime = (name: string) => readFileSync(join(root, 'runtime', name), 'utf8');
const downloads = ['github.com', 'release-assets.githubusercontent.com', 'objects.githubusercontent.com'];
const cmd = 'python3 -I /opt/understudy/worker.py call';
const start = `systemd-run --unit=understudy --working-directory=/workspace /bin/bash /opt/understudy/boot.sh && ${cmd}`;
const prefix = (run: Experiment) => `understudy-${run.id}`;
const nameOf = (run: Experiment, b: Branch) => `${prefix(run)}-${b.label.toLowerCase()}`;
const missing = (e: unknown) => e instanceof Ring0Error && e.status === 404;
export function verifyVM(vm: Sandbox, id: string, name: string, seed = false) {
  requireThat(
    vm.id === id &&
      vm.name === name &&
      !vm.vlan_id &&
      !vm.vlan_slug &&
      !vm.vlan_ip &&
      !vm.attached_volumes?.length,
    'VM identity or isolation changed. Refusing access.',
  );
  const policy = vm.network_policy;
  requireThat(
    policy?.inbound === 'ring0-only' &&
      policy.outbound === (seed ? 'allow' : 'deny') &&
      !policy.credentials?.length,
    'Network policy mismatch. Refusing access.',
  );
  if (seed)
    requireThat(
      policy.allow_domains?.length === downloads.length &&
        downloads.every((d) => policy.allow_domains?.includes(d)),
      'Unexpected seed download policy.',
    );
  requireThat(vm.hard_ttl_secs > 0 && vm.ttl_action === 'destroy', 'A hard deletion deadline is required.');
}
export function verifyRace(run: Experiment, v: RaceView) {
  const r = v.race;
  requireThat(
    run.seed &&
      r.source_sandbox_id === run.seed &&
      r.org_id === run.org &&
      r.name === prefix(run) &&
      (!run.race || run.race === r.id),
    'Race ownership mismatch.',
  );
  const ids = new Set(r.branch_ids);
  requireThat(
    ids.size === run.branches.length && v.branches.length === ids.size && !ids.has(run.seed),
    'Unexpected branch set.',
  );
  for (const b of run.branches) {
    const vm = v.branches.find((s) => s.name === nameOf(run, b));
    requireThat(vm && ids.delete(vm.id) && (!b.vm || b.vm === vm.id), 'Unexpected branch identity.');
    verifyVM(vm, vm.id, nameOf(run, b));
  }
}

export class Fleet {
  readonly client: Ring0Client;
  constructor(
    private cfg: Settings,
    client?: Ring0Client,
  ) {
    this.client =
      client ??
      new Ring0Client({
        apiKey: key(cfg),
        apiUrl: 'https://api.ring0.run',
        timeoutMs: 360_000,
        retryAttempts: 1,
      });
  }
  async guard(run: Experiment) {
    requireThat(
      run.mode === 'ring0' && /^[a-f0-9]{16}$/.test(run.id) && run.org && this.cfg.orgId === run.org,
      'Experiment belongs to another organization.',
    );
    const data = await this.client.listOrgs();
    const match = data.orgs.find((o) => o.id === run.org);
    requireThat(
      match && data.active_org_id === run.org && match.auto_attach_default_vlan === false,
      'Wrong Ring0 organization or automatic VLAN attachment enabled.',
    );
  }
  private async rpc(id: string, body: object, boot = false) {
    const res = await this.client.exec(id, {
      cmd: boot ? start : cmd,
      stdin: JSON.stringify(body),
      timeout_secs: 35,
      max_output_bytes: 262144,
    });
    requireThat(!res.exit_code && !res.truncated, 'Gas City mayor unavailable. Check the branch service.');
    const data = JSON.parse(res.stdout);
    requireThat(!data.error, 'Workspace request rejected.');
    return data;
  }
  async create(run: Experiment, update: (s: string) => void) {
    await this.guard(run);
    requireThat(!run.seed && !run.race, 'Experiment already created.');
    const seed = await this.client.createSandbox({
      name: prefix(run),
      size: 'small',
      idempotency_key: prefix(run),
      hard_ttl_secs: run.ttl,
      ttl_action: 'destroy',
      idle_hibernate_secs: 600,
      network_policy: { inbound: 'ring0-only', outbound: 'allow', allow_domains: downloads },
    });
    run.seed = seed.id;
    update('Verifying Gas City 1.5.2');
    verifyVM(seed, seed.id, prefix(run), true);
    const install = await this.client.exec(seed.id, {
      cmd: 'bash -se',
      stdin: runtime('seed.sh'),
      timeout_secs: 125,
    });
    requireThat(
      !install.exit_code && install.stdout.includes('1.5.2'),
      'Gas City installation or checksum failed.',
    );
    for (const name of ['worker.py', 'boot.sh', 'source.json']) {
      const content = name === 'source.json' ? JSON.stringify(run.source.files) : runtime(name);
      await this.client.writeFile(seed.id, { path: `/opt/understudy/${name}`, content });
    }
    const restored = await this.client.exec(seed.id, 'python3 -I /opt/understudy/worker.py init && sync');
    requireThat(!restored.exit_code, 'Could not stage the approved files.');
    update('Forking isolated workspaces');
    const race = await this.client.startRace(seed.id, {
      name: prefix(run),
      labels: run.branches.map((b) => nameOf(run, b)),
      count: run.branches.length,
      mode: 'disk_only',
      network_policy: { inbound: 'ring0-only', outbound: 'deny' },
      max_compute_cost_usd: run.limit,
    });
    run.race = race.race.id;
    update('Checking branch isolation');
    verifyRace(run, race);
    for (const b of run.branches) b.vm = race.branches.find((s) => s.name === nameOf(run, b))?.id;
    update('Starting the mayors');
    for (const b of run.branches) {
      requireThat(b.vm, 'Missing branch.');
      const ready = await this.rpc(b.vm, { op: 'status' }, true);
      requireThat(ready.ok && ready.role === 'mayor', 'Missing mayor process.');
      const context = await this.rpc(b.vm, { op: 'context' });
      requireThat(
        JSON.stringify(context) === JSON.stringify(run.source.files),
        'Context mismatch after fork.',
      );
      b.phase = 'running';
    }
    await this.client.destroySandbox(seed.id);
  }
  private async vm(run: Experiment, b: Branch) {
    await this.guard(run);
    requireThat(
      run.race && b.vm && run.branches.includes(b) && b.vm !== run.seed && !run.closed,
      'Branch unavailable.',
    );
    const vm = await this.client.getSandbox(b.vm);
    verifyVM(vm, b.vm, nameOf(run, b));
    b.compute = vm.cost_usd;
    return vm;
  }
  async refresh(run: Experiment, b: Branch) {
    const vm = await this.vm(run, b);
    b.phase = vm.state === 'running' ? 'running' : vm.state === 'hibernated' ? 'sleeping' : 'failed';
  }
  async power(run: Experiment, b: Branch, wake: boolean) {
    const vm = await this.vm(run, b);
    requireThat(['running', 'hibernated'].includes(vm.state), 'Branch is no longer available.');
    if (wake && vm.state === 'hibernated') await this.client.wakeSandbox(vm.id);
    if (!wake && vm.state === 'running') await this.client.hibernateSandbox(vm.id);
    b.phase = wake ? 'running' : 'sleeping';
    return vm.id;
  }
  async context(run: Experiment, b: Branch): Promise<Files> {
    const id = await this.power(run, b, true);
    const files = z.record(z.string(), z.string()).parse(await this.rpc(id, { op: 'context' }));
    requireThat(
      Object.keys(files).length === Object.keys(run.source.files).length &&
        Object.keys(files).every(
          (k) =>
            Object.hasOwn(run.source.files, k) &&
            (k.startsWith('project/') || files[k] === run.source.files[k]),
        ) &&
        Buffer.byteLength(JSON.stringify(files)) <= 49152,
      'Unexpected workspace contents. Reset this mayor.',
    );
    return files;
  }
  async edit(run: Experiment, b: Branch, path: string, text: string) {
    const vm = await this.vm(run, b);
    requireThat(
      Object.hasOwn(run.source.files, path) && path.startsWith('project/'),
      'Edit outside project.',
    );
    const res = await this.rpc(vm.id, { op: 'write', path, text });
    requireThat(res.ok, 'Workspace write failed.');
  }
  async reset(run: Experiment, b: Branch) {
    const id = await this.power(run, b, true);
    requireThat((await this.rpc(id, { op: 'reset' })).ok, 'Reset failed.');
  }
  async destroy(run: Experiment) {
    await this.guard(run);
    if (!run.seed) return;
    const race = run.race
      ? await this.client.getRace(run.race).catch((e) => {
          if (!missing(e)) throw e;
          return null;
        })
      : (await this.client.listRaces(200)).find(
          (v) => v.race.source_sandbox_id === run.seed && v.race.name === prefix(run),
        );
    if (race && race.branches.length === run.branches.length) {
      verifyRace(run, race);
      const res = await this.client.cancelRace(race.race.id, { purge: true });
      requireThat(!res.failed_reap_sandbox_ids?.length, 'Incomplete cleanup. Check Ring0 before archiving.');
    }
    // A race can disappear before the local archive, for example after expiry.
    for (const b of run.branches) {
      if (!b.vm) continue;
      const vm = await this.client.getSandbox(b.vm).catch((e) => {
        if (!missing(e)) throw e;
        return null;
      });
      requireThat(!vm, 'Branch still exists. Verify Test Org cleanup before archiving.');
    }
    requireThat(
      !race ||
        race.branches.length === run.branches.length ||
        (!race.branches.length && run.branches.every((b) => b.vm)),
      'Incomplete race. Verify cleanup in Ring0.',
    );
    const seed = await this.client.getSandbox(run.seed).catch((e) => {
      if (!missing(e)) throw e;
      return null;
    });
    if (seed) {
      verifyVM(seed, run.seed, prefix(run), true);
      await this.client.destroySandbox(run.seed);
    }
  }
}
