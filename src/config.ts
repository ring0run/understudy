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
import type { Files, Source, Experiment, Settings } from './types';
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
];
export function capture(folder: string, name: string, selected: string[]): Source {
  const base = realpathSync(folder);
  if (!lstatSync(join(base, 'city.toml')).isFile()) throw Error('Expected a Gas City folder with city.toml');
  if (!selected.length || selected.length > 40) throw Error('Choose 1–40 text files');
  const files: Files = {};
  for (const path of [...new Set(selected)].sort()) {
    if (
      !/^(?:[A-Za-z0-9_-][\w.-]*\/)*[A-Za-z0-9_-][\w.-]*\.(md|txt|csv|json|ts|js|css|py|go|rs|html|sql|yaml|yml|toml)$/i.test(
        path,
      ) ||
      /secret|token|credential|password|auth\.json|^city\.toml$/i.test(path)
    )
      throw Error('Unsafe import path');
    const file = resolve(base, path);
    if (realpathSync(file) !== file || !lstatSync(file).isFile() || lstatSync(file).size > 16384)
      throw Error('Only regular non-symlink files up to 16 KiB');
    const text = readFileSync(file, 'utf8').replaceAll('\r\n', '\n').replaceAll('\r', '\n');
    if (
      text.includes('\0') ||
      /\uFFFD|-----BEGIN .*PRIVATE KEY|(?:sk-|gh[pousr]_|github_pat_|xox[baprs]-|ring0_live_|AKIA)[\w-]{10,}|(?:api[_-]?key|password|secret|token)\s*["']?\s*[:=]\s*["']?\S{6,}/i.test(
        text,
      )
    )
      throw Error('Possible secret or binary file. Review your selection.');
    const dst =
      path === 'agents/mayor/prompt.template.md' || path.startsWith('memory/') || path.startsWith('project/')
        ? path
        : `project/${path}`;
    if (Object.hasOwn(files, dst)) throw Error('Two imports map to the same file');
    files[dst] = text;
  }
  const payload = JSON.stringify(files);
  if (Buffer.byteLength(payload) > 49152) throw Error('Choose less than 48 KiB of context');
  return {
    name: z.string().trim().min(1).max(60).parse(name),
    files,
    digest: createHash('sha256').update(payload).digest('hex'),
  };
}
export class Store {
  file: string;
  sources: Source[];
  experiments: Experiment[];
  constructor(dir = home) {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    this.file = join(dir, 'state.json');
    const prior = existsSync(this.file) ? JSON.parse(readFileSync(this.file, 'utf8')) : {};
    this.sources = prior.sources ?? [capture(join(root, 'examples/harbor'), 'Port Ember', fixturePaths)];
    this.experiments = prior.experiments ?? [];
  }
  save() {
    save(this.file, { sources: this.sources, experiments: this.experiments });
  }
}
