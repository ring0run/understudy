import { createHash, randomBytes } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
  realpathSync,
  lstatSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { resolve, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { eligible, stage, maxFileBytes, maxFiles, legacyHarbor, type Selection } from './context';
import type { Runtime, Source, Experiment, Settings } from './types';
export const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const home = process.env.UNDERSTUDY_HOME || join(homedir(), '.config', 'understudy');
export function save(file: string, data: unknown) {
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  const tmp = `${file}.${randomBytes(6).toString('hex')}`;
  writeFileSync(tmp, JSON.stringify(data, null, 2), { flag: 'wx', mode: 0o600 });
  renameSync(tmp, file);
}
const model = z.string().regex(/^[\w./:@-]{1,150}$/);
const config = z
  .object({
    orgId: z
      .string()
      .regex(/^org-[\w-]+$/)
      .optional(),
    keyFile: z.string().optional(),
    providers: z
      .array(
        z
          .object({
            id: z.string().regex(/^[a-z][a-z0-9-]{0,30}$/),
            url: z
              .string()
              .url()
              .refine((url) => {
                const u = new URL(url);
                return (
                  !u.username &&
                  !u.password &&
                  !u.hash &&
                  !u.search &&
                  (u.protocol === 'https:' ||
                    (u.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname)))
                );
              }),
            tools: z.boolean().optional(),
            reasoningEffort: z.enum(['none', 'minimal', 'low', 'medium', 'high', 'xhigh']).optional(),
            tokenFile: z.string().min(1).optional(),
            tokenEnv: z
              .string()
              .regex(/^[A-Za-z_][\w]*$/)
              .optional(),
            models: z.array(model).min(1),
          })
          .refine((p) => !(p.tokenFile && p.tokenEnv), 'Choose one provider key source.'),
      )
      .default([]),
    maxTurns: z.number().int().nonnegative().default(0),
    ttl: z.number().int().min(600).max(86400).default(3600),
    limit: z.number().min(0.05).max(20).default(0.5),
  })
  .strict();
export function settings(): Settings {
  const file = join(home, 'config.json');
  const data = config.parse(existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {});
  if (new Set(data.providers.map((p) => p.id)).size !== data.providers.length)
    throw Error('Duplicate provider');
  return data;
}
export function key(cfg: Settings) {
  if (!cfg.orgId) throw Error('Pin a Ring0 test org in config.json first');
  if (!cfg.keyFile) {
    if (!process.env.UNDERSTUDY_RING0_KEY) throw Error('Missing UNDERSTUDY_RING0_KEY');
    return process.env.UNDERSTUDY_RING0_KEY;
  }
  return privateToken(cfg.keyFile);
}
export function privateToken(file: string) {
  const path = resolve(home, file);
  const st = lstatSync(path);
  if (!st.isFile() || (st.mode & 0o077) !== 0 || st.uid !== process.getuid?.())
    throw Error('Require a regular, owner-only key file');
  const token = readFileSync(path, 'utf8').trim();
  if (!token || /[\r\n]/.test(token)) throw Error('Expected a single key');
  return token;
}
export const fixturePaths = [
  'agents/mayor/prompt.template.md',
  'memory/MEMORY.md',
  'project/incident.md',
  'project/sailings.csv',
  'project/passenger-groups.csv',
  'project/dispatch-log.md',
  'memory/boarding.md',
];
export function snapshot(selection: Selection): Source {
  const files = stage(selection);
  const { name, runtime } = selection;
  const payload = JSON.stringify(files);
  // Keep existing Gas City digests stable. A different runtime is a different snapshot.
  const hash = createHash('sha256');
  if (runtime === 'workspace') hash.update('workspace\0');
  return { name: name.trim(), runtime, files, digest: hash.update(payload).digest('hex') };
}
export function capture(folder: string, name: string, selected: string[], mode?: Runtime): Source {
  const base = realpathSync(folder);
  const marker = join(base, 'city.toml');
  const runtime = mode ?? (existsSync(marker) && lstatSync(marker).isFile() ? 'gascity' : 'workspace');
  if (!selected.length || selected.length > maxFiles) throw Error(`Choose 1–${maxFiles} text files.`);
  const entries = selected.map((path): [string, string] => {
    if (!eligible(path)) throw Error('Unsafe import path');
    const file = resolve(base, path);
    if (realpathSync(file) !== file || !lstatSync(file).isFile() || lstatSync(file).size > maxFileBytes)
      throw Error('Only regular non-symlink files up to 96 KiB');
    return [path, readFileSync(file, 'utf8')];
  });
  return snapshot({ name, runtime, entries });
}
export class Store {
  file: string;
  sources: Source[];
  experiments: Experiment[];
  constructor(dir = home) {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    this.file = join(dir, 'state.json');
    const prior = existsSync(this.file) ? JSON.parse(readFileSync(this.file, 'utf8')) : {};
    const harbor = capture(join(root, 'examples/harbor'), 'Port Ember', fixturePaths);
    harbor.example = 'port-ember';
    const saved: Source[] = prior.sources ?? [];
    this.sources = [harbor, ...saved.filter((s) => s.digest !== harbor.digest)];
    for (const s of this.sources.slice(1)) {
      if (s.digest === legacyHarbor || s.example) s.name = 'Port Ember (previous version)';
    }
    this.experiments = prior.experiments ?? [];
  }
  add(source: Source) {
    if (this.sources.some((s) => s.digest === source.digest)) return;
    const sources = [...this.sources, source];
    save(this.file, { sources, experiments: this.experiments });
    this.sources = sources;
  }
  save() {
    save(this.file, { sources: this.sources, experiments: this.experiments });
  }
}
