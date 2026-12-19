import { randomBytes, randomInt } from 'node:crypto';
import type { Experiment, Settings, Branch, Catalog, Turn } from './types';
import type { Store } from './config';
import { Fleet, report, requireThat, Problem } from './infra';
import { answer, provider } from './models';

const preview = ['sample/Harbor analyst', 'sample/Dispatch planner'];
export class Lab {
  private jobs = new Map<string, Promise<void>>();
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
                turns: b.turns.map((t) => ({ ...t, cost: undefined, tokens: undefined, latency: undefined })),
              })),
            }
          : e,
      ),
      ttl: this.cfg.ttl,
      limit: this.cfg.limit,
      maxTurns: this.cfg.maxTurns,
      busy: [...this.jobs.keys()],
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
  async settle() {
    await Promise.all(this.jobs.values());
  }
  create(name: string, digest: string, models: string[], blind: boolean, practice = false) {
    const source = this.store.sources.find((s) => s.digest === digest);
    requireThat(source, 'Unknown source.');
    if (practice) models = [...preview];
    else {
      requireThat(this.cfg.orgId, 'Configure a dedicated Ring0 test organization.');
      requireThat(models.length >= 2 && models.length <= 4, 'Choose two to four models.');
      for (const model of models) provider(this.cfg, model);
    }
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
        label: 'ABCD'[i],
        model,
        phase: practice ? 'running' : 'starting',
        turns: [],
        files: { ...source.files },
      })),
    };
    this.store.experiments.unshift(e);
    if (practice) this.store.save();
    else
      this.queue(e, async () => {
        const fleet = this.connect();
        try {
          await fleet.create(e, (s) => {
            e.event = s;
            this.store.save();
          });
          e.event = 'Ready';
        } catch (err) {
          for (const b of e.branches) b.phase = 'failed';
          try {
            await fleet.destroy(e);
            e.closed = true;
          } catch {
            throw new Problem(`${report(err)} Check Test Org cleanup. The VM TTL remains active.`);
          }
          throw err;
        }
      });
    return e.id;
  }
  act(id: string, action: string, target = 'all', input = '') {
    const e = this.find(id);
    requireThat(!this.jobs.has(id), 'This experiment is busy.');
    const branches = e.branches.filter((b) => target === 'all' || b.label === target);
    requireThat(branches.length, 'Unknown mayor.');
    if (action === 'blind') {
      e.blind = !e.blind;
      this.store.save();
      return;
    }
    if (action === 'favorite') {
      requireThat(branches.length === 1, 'Choose one mayor.');
      branches[0].favorite = !branches[0].favorite;
      this.store.save();
      return;
    }
    requireThat(!e.closed, 'This experiment is archived.');
    const remote = e.mode === 'ring0';
    if (action === 'ask') {
      requireThat(input.trim() && input.length <= 4000, 'Enter a prompt up to 4,000 characters.');
      requireThat(
        branches.every((b) => (b.attempts ?? b.turns.length) < this.cfg.maxTurns),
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
            b.files = { ...e.source.files };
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
    try {
      if (fleet) {
        b.files = await fleet.context(e, b);
        await answer(this.cfg, b, t, (path, text) => fleet.edit(e, b, path, text));
      } else {
        b.phase = 'running';
        t.output =
          b.model === preview[0]
            ? '**Sample response**\n\nCapacity comes first. I would keep the school group together and protect emergency seating.\n\nThis rehearsal uses a fixed example. Create a Ring0 experiment for live answers.'
            : '**Sample response**\n\nStart with the accessible sailings, then offer alternatives to flexible travelers.\n\nThis rehearsal uses a fixed example. Create a Ring0 experiment for live answers.';
      }
    } catch (err) {
      t.error = report(err);
    } finally {
      t.latency = Math.max(0, Date.now() - t.started);
      this.store.save();
    }
  }
}
