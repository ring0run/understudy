import type { Files, Runtime, Source } from './types';

// Ring0 accepts 2 through 16 branches in a single disk-only race.
export const labels = 'ABCDEFGHIJKLMNOP';
export const maxBranches = labels.length;
export const maxFiles = 128;
export const maxFileBytes = 96 * 1024;
export const maxContextBytes = 128 * 1024;
export const runtimeNames = { gascity: 'Gas City', workspace: 'Agent workspace' };
export const actor = (source: Source) => (source.runtime === 'workspace' ? 'Agent' : 'Mayor');
export const legacyHarbor = '17ec5b5262284453cc54f9b96678b9678f948ad93a324de63b88dd36a12140af';
export const isHarbor = (source: Source) => source.example === 'port-ember' || source.digest === legacyHarbor;
export interface Selection {
  name: string;
  runtime: Runtime;
  entries: [string, string][];
}

const bytes = (value: string) => new TextEncoder().encode(value).length;
const reserved = new Set(['city.toml', 'pack.toml', 'packs.lock', 'agents/mayor/agent.toml']);
export function eligible(path: string) {
  return (
    path.length <= 1024 &&
    path
      .split('/')
      .every(
        (part) =>
          /^[\p{L}\p{N}_-][\p{L}\p{N}\p{M}_. ()-]*$/u.test(part) &&
          part !== 'node_modules' &&
          bytes(part) <= 255,
      ) &&
    /\.(md|mdx|txt|csv|json|jsonl|ts|tsx|js|jsx|css|py|go|rs|html|sql|yaml|yml|toml|xml|rst)$/i.test(path) &&
    !/secret|token|credential|password|auth\.json|(?:^|\/)(?:config|state)\.json$/i.test(path) &&
    !reserved.has(path.toLowerCase())
  );
}

export function destination(path: string, runtime: Runtime) {
  return runtime === 'workspace' ||
    path === 'agents/mayor/prompt.template.md' ||
    path.startsWith('memory/') ||
    path.startsWith('project/')
    ? path
    : `project/${path}`;
}

export class ContextError extends Error {}

export function stage({ name, runtime, entries }: Selection): Files {
  if (!name.trim() || name.trim().length > 60)
    throw new ContextError('Choose a name of up to 60 characters.');
  if (!entries.length || entries.length > maxFiles)
    throw new ContextError(`Choose 1–${maxFiles} text files.`);
  const files: Files = {};
  for (const [path, raw] of entries) {
    if (!eligible(path)) throw new ContextError('Unsafe or unsupported import path.');
    if (bytes(raw) > maxFileBytes) throw new ContextError(`${path} exceeds 96 KiB.`);
    const text = raw.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
    if (
      text.includes('\0') ||
      /\uFFFD|-----BEGIN .*PRIVATE KEY|(?:sk-|gh[pousr]_|github_pat_|xox[baprs]-|ring0_live_|AKIA)[\w-]{10,}|(?:api[_-]?key|password|secret|token)\s*["']?\s*[:=]\s*["']?\S{6,}/i.test(
        text,
      )
    )
      throw new ContextError(
        `Possible secret or binary data in ${path}. Remove it and review the selection.`,
      );
    const dest = destination(path, runtime);
    if (
      Object.keys(files).some(
        (other) => other === dest || other.startsWith(`${dest}/`) || dest.startsWith(`${other}/`),
      )
    )
      throw new ContextError(`Conflicting paths at ${dest}.`);
    files[dest] = text;
  }
  const ordered = Object.fromEntries(
    Object.keys(files)
      .sort()
      .map((path) => [path, files[path]]),
  );
  if (bytes(JSON.stringify(ordered)) > maxContextBytes)
    throw new ContextError('Choose up to 128 KiB of context including paths and JSON formatting.');
  return ordered;
}
