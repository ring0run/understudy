import { isHarbor, labels, maxBranches } from './context';
import { changedPaths } from './files';
import { randomBytes, randomInt } from 'node:crypto';
import type { Experiment, Settings, Branch, Catalog, Turn } from './types';
import type { Store } from './config';
import { Fleet, report, requireThat, Problem } from './infra';
import { answer, provider } from './models';

const preview = ['sample/Harbor analyst', 'sample/Dispatch planner'];
export class Lab {
  private jobs = new Map<string, Promise<void>>();
  private active = new Map<string, Set<AbortController>>();
  constructor(
    readonly cfg: Settings,
    readonly store: Store,
    private connect = () => new Fleet(cfg),
  ) {}
  catalog(): Catalog {
    return {
      sources: this.store.sources,
      models: this.cfg.providers.flatMap((p) => p.models.map((m) => `${p.id}/${m}`)),
      org: this.cfg.orgId,
      experiments: this.store.experiments.map((e) =>
        e.blind
          ? {
              ...e,
              failure: e.failure ? 'Experiment needs attention. Reveal to inspect.' : undefined,
              branches: e.branches.map((b) => ({
                ...b,
                model: 'Hidden',
                reasoningEffort: undefined,
                turns: b.turns.map((t) => ({
                  ...t,
                  cost: undefined,
                  tokens: undefined,
                  tokenUsage: undefined,
                  latency: undefined,
                })),
              })),
            }
          : e,
      ),
      ttl: this.cfg.ttl,
      limit: this.cfg.limit,
      maxTurns: this.cfg.maxTurns,
      busy: [...this.jobs.keys()],
      answering: [...this.active.keys()],
    };
  }
  find(id: string) {
    const e = this.store.experiments.find((r) => r.id === id);
    requireThat(e, 'Unknown experiment.');
    return e;
  }
  private queue(e: Experiment, op: () => Promise<void>) {
    requireThat(!this.jobs.has(e.id), 'Wait for the current operation to finish.');
    e.failure = undefined;
    const job = Promise.resolve()
      .then(op)
      .catch((err) => {
        e.failure = report(err);
        e.event = 'Needs attention';
      })
      .finally(() => {
        this.jobs.delete(e.id);
        this.store.save();
      });
    this.jobs.set(e.id, job);
    this.store.save();
  }
  async wait(id: string) {
    await this.jobs.get(id);
    return this.find(id);
  }
  stop(id: string) {
    const controllers = this.active.get(id);
    requireThat(controllers, 'No replies in progress.');
    for (const c of controllers) c.abort();
  }
  async settle() {
    for (const id of this.active.keys()) this.stop(id);
    await Promise.all(this.jobs.values());
  }
  create(name: string, digest: string, models: string[], blind: boolean, practice = false, count?: number) {
    const source = this.store.sources.find((s) => s.digest === digest);
    requireThat(source, 'Unknown source.');
    requireThat(practice || count === undefined, 'The number of live agents is set by the model list.');
    const size = practice ? (count ?? 2) : models.length;
    requireThat(
      Number.isInteger(size) && size >= 2 && size <= maxBranches,
      `Choose two to ${maxBranches} agents.`,
    );
    if (practice) {
      models = Array.from({ length: size }, (_, i) =>
        isHarbor(source) && i < preview.length ? preview[i] : `sample/Script ${i + 1}`,
      );
    } else requireThat(this.cfg.orgId, 'Configure a dedicated Ring0 test organization.');
    models = [...models];
    if (blind)
      for (let i = models.length - 1; i > 0; i--) {
        const j = randomInt(i + 1);
        [models[i], models[j]] = [models[j], models[i]];
      }
    const e: Experiment = {
      id: randomBytes(8).toString('hex'),
      name: name.trim() || source.name,
      source,
      mode: practice ? 'practice' : 'ring0',
      org: practice ? undefined : this.cfg.orgId,
      created: Date.now(),
      ttl: this.cfg.ttl,
      limit: this.cfg.limit,
      blind,
      event: practice ? 'Local rehearsal' : 'Creating a clean seed',
      branches: models.map((model, i) => ({
        label: labels[i],
        model,
        reasoningEffort: practice ? undefined : provider(this.cfg, model).reasoningEffort,
        phase: practice ? 'running' : 'starting',
        turns: [],
        files: { ...source.files },
      })),
    };
    return this.start(e);
  }
  resume(id: string, org: string | undefined, target: string, input: string) {
    const previous = this.find(id);
    requireThat(previous.closed, 'Archive this experiment before continuing it in a new run.');
    requireThat(
      !this.store.experiments.some((e) => e.parent === id && this.jobs.has(e.id)),
      'A continuation is already starting.',
    );
    const live = previous.mode === 'ring0';
    requireThat(
      !live || (org && previous.org === org && org === this.cfg.orgId),
      'Confirm the original test organization.',
    );
    requireThat(input.trim() && input.length <= 4000, 'Enter a follow-up of up to 4,000 characters.');
    requireThat(target === 'all' || previous.branches.some((b) => b.label === target), 'Unknown agent.');
    const source = this.store.sources.find((v) => v.digest === previous.source.digest);
    requireThat(
      source &&
        (source.runtime ?? 'gascity') === (previous.source.runtime ?? 'gascity') &&
        JSON.stringify(source.files) === JSON.stringify(previous.source.files),
      'Original context is missing or changed.',
    );
    const branches = previous.branches.map((b): Branch => {
      const p = live ? provider(this.cfg, b.model) : undefined;
      requireThat(
        Object.entries(b.files).every(
          ([path, text]) =>
            typeof text === 'string' &&
            path !== 'city.toml' &&
            path.split('/').every((part) => part && !part.startsWith('.')),
        ) && Buffer.byteLength(JSON.stringify(b.files)) <= 180 * 1024,
        'The saved workspace cannot be restored safely.',
      );
      return {
        label: b.label,
        model: b.model,
        reasoningEffort: b.reasoningEffort ?? p?.reasoningEffort,
        files: { ...b.files },
        turns: structuredClone(b.turns),
        favorite: b.favorite,
        attempts: 0,
        phase: live ? 'starting' : 'running',
      };
    });
    const name = previous.name.replace(/ · Continued( \d+)?$/, '');
    const number =
      1 + this.store.experiments.filter((e) => e.parent && e.name.startsWith(`${name} · Continued`)).length;
    return this.start({
      id: randomBytes(8).toString('hex'),
      name: `${name} · Continued${number === 1 ? '' : ` ${number}`}`,
      source,
      mode: previous.mode,
      org: previous.org,
      created: Date.now(),
      ttl: this.cfg.ttl,
      limit: this.cfg.limit,
      blind: previous.blind,
      event: 'Restoring conversation',
      branches,
      parent: id,
      pendingPrompt: { target, input: input.trim() },
    });
  }
  private start(e: Experiment) {
    this.store.experiments.unshift(e);
    if (e.mode === 'practice' && !e.pendingPrompt) this.store.save();
    else
      this.queue(e, async () => {
        let fleet: Fleet | null = null;
        try {
          if (e.mode === 'ring0') {
            fleet = this.connect();
            await fleet.create(e, (s) => {
              e.event = s;
              this.store.save();
            });
          }
        } catch (err) {
          for (const b of e.branches) b.phase = 'failed';
          try {
            if (fleet) await fleet.destroy(e);
            e.closed = true;
          } catch {
            throw new Problem(`${report(err)} Check Test Org cleanup. The VM TTL remains active.`);
          }
          throw err;
        }
        const prompt = e.pendingPrompt;
        if (prompt) {
          e.pendingPrompt = undefined;
          e.event = 'Comparing responses';
          const targets = e.branches.filter((b) => prompt.target === 'all' || b.label === prompt.target);
          const round = Date.now();
          await Promise.all(targets.map((b) => this.turn(e, b, prompt.input, fleet, round)));
        }
        e.event = 'Ready';
      });
    return e.id;
  }
  act(id: string, action: string, target = 'all', input = '') {
    const e = this.find(id);
    if (action === 'stop') return this.stop(id);
    requireThat(!this.jobs.has(id), 'This experiment is busy.');
    const branches = e.branches.filter((b) => target === 'all' || b.label === target);
    requireThat(branches.length, 'Unknown agent.');
    if (action === 'blind') {
      e.blind = !e.blind;
      this.store.save();
      return;
    }
    if (action === 'favorite') {
      requireThat(branches.length === 1, 'Choose one agent.');
      branches[0].favorite = !branches[0].favorite;
      this.store.save();
      return;
    }
    requireThat(!e.closed, 'This experiment is archived.');
    const remote = e.mode === 'ring0';
    if (action === 'ask') {
      requireThat(input.trim() && input.length <= 4000, 'Enter a prompt up to 4,000 characters.');
      requireThat(
        !this.cfg.maxTurns || branches.every((b) => (b.attempts ?? b.turns.length) < this.cfg.maxTurns),
        'Turn limit reached. Start a new comparison.',
      );
    }
    requireThat(['ask', 'refresh', 'sleep', 'wake', 'reset', 'archive'].includes(action), 'Unknown action.');
    this.queue(e, async () => {
      const fleet = remote ? this.connect() : null;
      if (action === 'archive') {
        e.event = 'Removing lab VMs';
        if (fleet) await fleet.destroy(e);
        for (const b of e.branches) b.phase = 'archived';
        e.closed = true;
        e.event = 'Archived';
        return;
      }
      e.event = action === 'ask' ? 'Comparing responses' : 'Updating workspaces';
      const round = Math.max(Date.now(), ...e.branches.map((b) => (b.turns.at(-1)?.started ?? 0) + 1));
      const outcomes = await Promise.allSettled(
        branches.map(async (b) => {
          if (action === 'refresh' && fleet) await fleet.refresh(e, b);
          if (action === 'ask') await this.turn(e, b, input.trim(), fleet, round);
          if (action === 'reset') {
            if (fleet) await fleet.reset(e, b);
            b.files = fleet ? await fleet.context(e, b) : { ...e.source.files };
            b.turns = [];
            b.favorite = false;
            b.phase = 'running';
          }
          if (action === 'sleep' || action === 'wake') {
            if (fleet) await fleet.power(e, b, action === 'wake');
            else b.phase = action === 'wake' ? 'running' : 'sleeping';
          }
        }),
      );
      const err = outcomes.find((v) => v.status === 'rejected');
      if (err) throw err.reason;
      e.event = 'Ready';
    });
  }
  private async turn(e: Experiment, b: Branch, input: string, fleet: Fleet | null, round: number) {
    const t: Turn = { input, started: round, edits: [] };
    b.attempts = (b.attempts ?? b.turns.length) + 1;
    b.turns.push(t);
    this.store.save();
    const controller = new AbortController();
    const controllers = this.active.get(e.id) ?? new Set<AbortController>();
    this.active.set(e.id, controllers);
    controllers.add(controller);
    try {
      if (fleet) {
        b.files = await fleet.context(e, b);
        await answer(
          this.cfg,
          b,
          t,
          async (command) => {
            this.store.save();
            return fleet.shell(e, b, command);
          },
          controller.signal,
          Object.keys(e.source.files),
          e.source.runtime,
        );
      } else {
        b.phase = 'running';
        t.output = !isHarbor(e.source)
          ? `**Sample response**\n\nThis copy starts with ${Object.keys(e.source.files).length} files in /workspace. Run on Ring0 to get a model’s response to your prompt.`
          : b.model === preview[0]
            ? '**Sample response**\n\nCapacity comes first. I would keep the school group together and protect emergency seating.\n\nThis rehearsal uses a fixed example. Create a Ring0 experiment for live answers.'
            : '**Sample response**\n\nStart with the accessible sailings, then offer alternatives to flexible travelers.\n\nThis rehearsal uses a fixed example. Create a Ring0 experiment for live answers.';
      }
    } catch (err) {
      t.error = controller.signal.aborted
        ? 'Stopped. Commands already started may continue on the VM.'
        : report(err);
    } finally {
      controllers.delete(controller);
      if (!controllers.size) this.active.delete(e.id);
      t.latency = Math.max(0, Date.now() - t.started);
      if (fleet && t.commands?.length) {
        try {
          const after = await fleet.context(e, b);
          for (const path of changedPaths(b.files, after)) {
            t.before ??= Object.create(null) as Record<string, string | null>;
            t.before[path] = Object.hasOwn(b.files, path) ? b.files[path] : null;
            t.edits.push(path);
          }
          b.files = after;
        } catch {
          b.previewPartial = true;
        }
      }
      if (fleet && b.inventoryEnabled) t.inventory = await fleet.observe(e, b);
      this.store.save();
    }
  }
}
