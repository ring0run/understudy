import type { Files } from './types';

export function changedPaths(before: Files, after: Files) {
  return [...new Set([...Object.keys(before), ...Object.keys(after)])].filter(
    (path) => !Object.hasOwn(before, path) || !Object.hasOwn(after, path) || before[path] !== after[path],
  );
}
