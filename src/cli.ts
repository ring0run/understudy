#!/usr/bin/env node
import { Command, Option } from 'commander';
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { capture, root, home, settings, Store } from './config';
import { Problem, report, requireThat } from './infra';
import { Lab } from './lab';
import { labels, maxBranches, runtimeNames } from './context';
import { server } from './server';

function writer() {
  mkdirSync(home, { recursive: true, mode: 0o700 });
  const file = join(home, 'controller.pid');
  if (existsSync(file)) {
    const pid = Number(readFileSync(file, 'utf8'));
    try {
      process.kill(pid, 0);
      throw new Problem('Another controller is running. Stop it before using a CLI write command.');
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ESRCH') throw err;
      unlinkSync(file);
    }
  }
  writeFileSync(file, String(process.pid), { flag: 'wx', mode: 0o600 });
  process.on('exit', () => {
    if (existsSync(file) && readFileSync(file, 'utf8') === String(process.pid)) unlinkSync(file);
  });
  const lab = new Lab(settings(), new Store());
  for (const e of lab.store.experiments) {
    for (const b of e.branches) {
      const t = b.turns.at(-1);
      if (t && !t.output && !t.error)
        t.error = 'Controller stopped during this turn. Check the workspace before retrying.';
    }
    if (!e.closed && e.branches.some((b) => b.phase === 'starting'))
      e.failure = 'Provisioning interrupted. Archive to clean up before retrying.';
  }
  return lab;
}

const program = new Command().name('understudy').description('Compare agents on isolated Ring0 workspaces.');
program
  .command('serve', { isDefault: true })
  .option('-p, --port <port>', 'Local HTTP port', '4242')
  .action(({ port }) => {
    requireThat(existsSync(join(root, 'dist/web/index.html')), 'Build first with npm run build.');
    const lab = writer();
    const app = server(lab);
    app.on('error', () => {
      console.error('Cannot start controller. Check the port.');
      process.exitCode = 1;
    });
    app.listen(Number(port), process.env.UNDERSTUDY_CONTAINER === '1' ? '0.0.0.0' : '127.0.0.1', () =>
      console.log(`Understudy on http://127.0.0.1:${port}`),
    );
    const stop = () => {
      app.close();
      // Speculative connections have no HTTP request for closeIdleConnections to recognize.
      app.closeAllConnections();
      void lab.settle();
    };
    process.once('SIGTERM', stop);
    process.once('SIGINT', stop);
  });
program
  .command('import <folder>')
  .requiredOption('-f, --files <paths...>', 'Relative text files to stage')
  .requiredOption('-n, --name <name>')
  .addOption(
    new Option('--runtime <type>', 'Default is gascity with city.toml, workspace otherwise').choices(
      Object.keys(runtimeNames),
    ),
  )
  .option('--save', 'Store this reviewed selection locally')
  .action((folder, opts) => {
    let source: ReturnType<typeof capture>;
    try {
      source = capture(folder, opts.name, opts.files, opts.runtime);
    } catch (err) {
      throw new Problem(
        `Import failed. ${err instanceof Error && !('code' in err) ? err.message : 'Check the folder and selected paths.'}`,
      );
    }
    console.log(source.name, source.runtime, source.digest);
    for (const [path, text] of Object.entries(source.files))
      console.log(path, Buffer.byteLength(text), 'bytes');
    if (!opts.save) {
      console.log('Preview only. Review files and repeat with --save to stage locally.');
      return;
    }
    const { store } = writer();
    store.add(source);
  });
program.command('list').action(() => {
  const { sources, experiments } = new Store();
  for (const s of sources) console.log('Source', s.digest, s.name);
  for (const e of experiments) console.log(e.id, e.mode, e.name, e.event);
});
async function result(lab: Lab, id: string) {
  const e = await lab.wait(id);
  console.log(
    JSON.stringify(
      lab.catalog().experiments.find((v) => v.id === id),
      null,
      2,
    ),
  );
  if (e.failure || e.branches.some((b) => b.turns.at(-1)?.error)) process.exitCode = 1;
}
program
  .command('create <name>')
  .option('--source <digest>', 'Source digest, defaults to Port Ember')
  .option('--models <models...>', `Two to ${maxBranches} provider/model IDs`)
  .option('--blind')
  .option('--count <number>', `Scripted agents for --practice (2–${maxBranches})`, Number)
  .option('--practice', 'Use local scripted responses')
  .option('--org <id>', 'Confirm test organization for paid VMs')
  .action(async (name, opts) => {
    const lab = writer();
    requireThat(
      opts.practice || (opts.org && opts.org === lab.cfg.orgId),
      'Pass --org with the configured test organization ID or use --practice.',
    );
    await result(
      lab,
      lab.create(
        name,
        opts.source ?? lab.store.sources[0].digest,
        opts.models ?? [],
        !!opts.blind,
        opts.practice,
        opts.count,
      ),
    );
  });
program
  .command('continue <id> <prompt>')
  .description('Restore an archive into new workspaces and send one follow-up')
  .option('--org <id>', 'Confirm the original test organization for paid VMs')
  .option('--target <label>', `One agent A–${labels.at(-1)} or all`, 'all')
  .action(async (id, prompt, opts) => {
    const lab = writer();
    await result(lab, lab.resume(id, opts.org, opts.target, prompt));
  });
for (const action of ['ask', 'sleep', 'wake', 'refresh', 'reset', 'archive', 'blind']) {
  program
    .command(`${action} <id>${action === 'ask' ? ' <prompt>' : ''}`)
    .option('--target <label>', `One agent A–${labels.at(-1)} or all`, 'all')
    .option('--yes', 'Confirm reset or archive')
    .action(async (id, inputOrOpts, more) => {
      const opts = action === 'ask' ? more : inputOrOpts;
      requireThat(!['reset', 'archive'].includes(action) || opts.yes, `Pass --yes to confirm ${action}.`);
      const lab = writer();
      lab.act(id, action, opts.target, action === 'ask' ? inputOrOpts : '');
      await result(lab, id);
    });
}
program.parseAsync().catch((err) => {
  console.error(report(err));
  process.exitCode = 1;
});
