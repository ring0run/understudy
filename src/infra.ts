import { changedPaths } from './files';
import { Ring0Client, Ring0Error, type Sandbox, type RaceView } from '@ring0/sdk';
import { isDeepStrictEqual } from 'node:util';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { key, root } from './config';
import type { Experiment, Branch, Settings, Files, Runtime } from './types';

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
const start = (mode: Runtime) => {
  const service =
    mode === 'workspace'
      ? '/usr/bin/python3 -I /opt/understudy/worker.py serve'
      : '/bin/bash /opt/understudy/boot.sh';
  return `systemd-run --unit=understudy --working-directory=/workspace ${service} && ${cmd}`;
};
const prefix = (run: Experiment) => `understudy-${run.id}`;
const nameOf = (run: Experiment, b: Branch) => `${prefix(run)}-${b.label.toLowerCase()}`;
const uncertain = (e: unknown) =>
  e instanceof Ring0Error &&
  (!e.status ||
    e.status === 408 ||
    e.status === 502 ||
    e.status === 503 ||
    e.status === 504 ||
    e.status >= 520 ||
    e.code === 'invalid_json');
const missing = (e: unknown) => e instanceof Ring0Error && e.status === 404;
export function verifyVM(vm: Sandbox, id: string, name: string, seed = false, root = false) {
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
      policy.outbound === (seed ? 'allow' : root ? 'open' : 'deny') &&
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
    verifyVM(vm, vm.id, nameOf(run, b), false, b.root);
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
  private async rpc(id: string, body: object, boot?: Runtime) {
    const res = await this.client.exec(id, {
      cmd: boot ? start(boot) : cmd,
      stdin: JSON.stringify(body),
      timeout_secs: 60,
      max_output_bytes: 262144,
    });
    requireThat(!res.truncated, 'The workspace reply exceeded its size limit.');
    requireThat(
      !res.exit_code,
      boot
        ? 'The agent did not start. Check the branch service.'
        : 'Workspace request failed. Check the branch service.',
    );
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
    const mode = run.source.runtime ?? 'gascity';
    const isCity = mode === 'gascity';
    update(isCity ? 'Verifying Gas City 1.5.2' : 'Preparing agent workspace');
    verifyVM(seed, seed.id, prefix(run), true);
    const install = await this.client.exec(seed.id, {
      cmd: 'bash -se',
      stdin: isCity
        ? runtime('seed.sh')
        : 'umask 077\nmkdir -p /opt/understudy /workspace\ntest -x /usr/bin/python3',
      timeout_secs: 125,
    });
    requireThat(
      !install.exit_code && (!isCity || install.stdout.includes('1.5.2')),
      isCity ? 'Gas City installation or checksum failed.' : 'Could not prepare the agent workspace.',
    );
    const assets = ['worker.py', 'inventory.py', 'source.json'];
    if (isCity) assets.push('boot.sh');
    for (const name of assets) {
      const content = name === 'source.json' ? JSON.stringify(run.source.files) : runtime(name);
      await this.client.writeFile(seed.id, { path: `/opt/understudy/${name}`, content });
    }
    const restored = await this.client.exec(
      seed.id,
      `python3 -I /opt/understudy/worker.py init ${isCity ? 'gascity' : 'workspace'} && sync`,
    );
    requireThat(!restored.exit_code, 'Could not stage the approved files.');
    for (const b of run.branches) b.root = true;
    run.forkPendingUntil = Date.now() + Math.min(run.ttl, 600) * 1000;
    update('Forking isolated workspaces');
    let race: RaceView;
    try {
      race = await this.client.startRace(seed.id, {
        name: prefix(run),
        labels: run.branches.map((b) => nameOf(run, b)),
        count: run.branches.length,
        mode: 'disk_only',
        network_policy: { inbound: 'ring0-only', outbound: 'open' },
        max_compute_cost_usd: run.limit,
      });
    } catch (err) {
      if (!uncertain(err)) {
        run.forkPendingUntil = undefined;
        throw err;
      }
      // Ring0 keeps forking after the gateway times out. Never repeat the creating POST.
      update('Waiting for Ring0 to finish the original forks');
      race = await this.recoverRace(run, run.forkPendingUntil);
      await this.guard(run);
    }
    this.attach(run, race);
    update('Checking branch isolation');
    let started = 0;
    update(`Starting 0 of ${run.branches.length} agents`);
    const results = await Promise.allSettled(
      run.branches.map(async (b) => {
        requireThat(b.vm, 'Missing branch.');
        const ready = await this.rpc(b.vm, { op: 'status' }, mode);
        requireThat(
          ready.ok &&
            ready.role === (isCity ? 'mayor' : 'agent') &&
            ready.uid === 0 &&
            ready.shell === '/bin/bash',
          'Missing root agent.',
        );
        const context = await this.preview(b.vm, b);
        requireThat(isDeepStrictEqual(context, run.source.files), 'Context mismatch after fork.');
        b.inventoryEnabled = ready.inventory === true;
        if (run.parent) {
          const files = Object.fromEntries(
            changedPaths(context, b.files).map((k) => [k, Object.hasOwn(b.files, k) ? b.files[k] : null]),
          );
          if (Object.keys(files).length)
            requireThat((await this.rpc(b.vm, { op: 'restore', files })).ok, 'Could not restore workspace');
          requireThat(
            isDeepStrictEqual(await this.preview(b.vm, b), b.files),
            'Restored files differ from the archive.',
          );
        }
        b.phase = 'running';
        update(`Started ${++started} of ${run.branches.length} agents`);
      }),
    );
    // Finish all guest requests before allowing cleanup to destroy a failed race.
    const failure = results.find((result) => result.status === 'rejected');
    if (failure) throw failure.reason;
    await this.client.destroySandbox(seed.id);
  }
  private attach(run: Experiment, race: RaceView) {
    verifyRace(run, race);
    run.race = race.race.id;
    for (const b of run.branches) b.vm = race.branches.find((s) => s.name === nameOf(run, b))?.id;
    run.forkPendingUntil = undefined;
  }
  private async lookup(run: Experiment) {
    const matches = (await this.client.listRaces(200, AbortSignal.timeout(15000))).filter(
      (v) =>
        v.race.source_sandbox_id === run.seed && v.race.org_id === run.org && v.race.name === prefix(run),
    );
    requireThat(matches.length <= 1, 'Ambiguous Ring0 race. Check the test organization.');
    return matches[0];
  }
  private async recoverRace(run: Experiment, deadline: number) {
    do {
      const race = await this.lookup(run).catch((err) => {
        if (!uncertain(err) && !(err instanceof Error && err.name === 'TimeoutError')) throw err;
      });
      if (race) return race;
      if (Date.now() >= deadline) break;
      await new Promise((resolve) => setTimeout(resolve, 5000));
    } while (Date.now() < deadline);
    throw new Problem('Timed out waiting for the original Ring0 forks.');
  }
  private async vm(run: Experiment, b: Branch) {
    await this.guard(run);
    requireThat(
      run.race && b.vm && run.branches.includes(b) && b.vm !== run.seed && !run.closed,
      'Branch unavailable.',
    );
    const vm = await this.client.getSandbox(b.vm);
    verifyVM(vm, b.vm, nameOf(run, b), false, b.root);
    b.compute = vm.cost_usd;
    return vm;
  }
  async observe(run: Experiment, b: Branch) {
    if (!b.inventoryEnabled) return;
    try {
      const vm = await this.vm(run, b);
      if (vm.state !== 'running') return;
      const data = z
        .object({
          changes: z
            .array(
              z.object({ path: z.string(), before: z.string().nullable(), after: z.string().nullable() }),
            )
            .max(150),
          count: z.number(),
          incomplete: z.boolean(),
        })
        .parse(await this.rpc(vm.id, { op: 'inventory' }));
      b.inventory = { ...data, sampled: Date.now() };
      b.inventoryError = false;
      return b.inventory;
    } catch {
      b.inventoryError = true;
    }
  }
  async refresh(run: Experiment, b: Branch) {
    const vm = await this.vm(run, b);
    b.phase = vm.state === 'running' ? 'running' : vm.state === 'hibernated' ? 'sleeping' : 'failed';
    if (b.phase === 'running') await this.observe(run, b);
  }
  async power(run: Experiment, b: Branch, wake: boolean) {
    const vm = await this.vm(run, b);
    requireThat(['running', 'hibernated'].includes(vm.state), 'Branch is no longer available.');
    if (wake && vm.state === 'hibernated') await this.client.wakeSandbox(vm.id);
    if (!wake && vm.state === 'running') await this.client.hibernateSandbox(vm.id);
    b.phase = wake ? 'running' : 'sleeping';
    return vm.id;
  }
  private async preview(id: string, b: Branch): Promise<Files> {
    const data = z
      .object({ files: z.record(z.string(), z.string()), omitted: z.array(z.string()), partial: z.boolean() })
      .parse(await this.rpc(id, { op: 'context' }));
    b.previewPartial = data.partial || data.omitted.length > 0;
    return data.files;
  }
  async context(run: Experiment, b: Branch): Promise<Files> {
    const id = await this.power(run, b, true);
    requireThat(b.root, 'This branch uses an older agent. Archive and continue to upgrade.');
    return this.preview(id, b);
  }
  async shell(run: Experiment, b: Branch, command: string) {
    const vm = await this.vm(run, b);
    requireThat(b.root && vm.state === 'running', 'The root agent is unavailable.');
    return z
      .object({
        pid: z.number().int(),
        output: z.string(),
        exitCode: z.number().int().nullable(),
        log: z.string().optional(),
      })
      .parse(await this.rpc(vm.id, { op: 'bash', command }));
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
      : await this.lookup(run);
    if (!race && run.forkPendingUntil) {
      requireThat(
        Date.now() >= run.forkPendingUntil,
        'Ring0 may still be creating branches. Try Archive again in a few minutes.',
      );
      const remaining = await this.client.listSandboxes();
      requireThat(
        !remaining.some((vm) => run.branches.some((b) => vm.name === nameOf(run, b))),
        'Unconfirmed branches remain. Check the test organization before archiving.',
      );
    }
    if (race && race.branches.length === run.branches.length) {
      this.attach(run, race);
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
