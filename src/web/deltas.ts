import { diffLines, diffWordsWithSpace } from 'diff';
import type { Branch, Files } from '../types';

export interface Line {
  number: number;
  text: string;
  end: boolean;
}
export type Row = { left?: Line; right?: Line; change: boolean };
export type FileChange = {
  path: string;
  status: 'added' | 'removed' | 'modified' | 'unchanged';
  rows: Row[];
  added: number;
  removed: number;
};

function lines(text: string, start: number): Line[] {
  const parts = text.split('\n');
  if (parts.at(-1) === '') parts.pop();
  return parts.map((value, index) => ({
    number: start + index,
    text: value,
    end: index < parts.length - 1 || text.endsWith('\n'),
  }));
}
// Preserve order on both sides. For small replacement blocks, pair similar
// lines even when one version inserted a blank line or reordered the prose.
function replacements(a: Line[], b: Line[]): Row[] {
  const rows: Row[] = [];
  if (a.length * b.length > 1600 || !a.length || !b.length) {
    for (let i = 0; i < Math.max(a.length, b.length); i++)
      rows.push({ left: a[i], right: b[i], change: true });
    return rows;
  }
  const tokens = (line: Line) =>
    new Set(line.text.toLowerCase().match(/[\p{L}\p{N}]+(?:[.:_-][\p{L}\p{N}]+)*/gu) ?? []);
  const aa = a.map(tokens),
    bb = b.map(tokens);
  const score = Array.from({ length: a.length + 1 }, () => new Float64Array(b.length + 1));
  const match = (i: number, j: number) => {
    if (a[i].text === b[j].text) return 1;
    let common = 0;
    for (const word of aa[i]) if (bb[j].has(word)) common++;
    return common / Math.max(1, Math.min(aa[i].size, bb[j].size));
  };
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--) {
      score[i][j] = Math.max(match(i, j) + score[i + 1][j + 1], score[i + 1][j], score[i][j + 1]);
    }
  let i = 0,
    j = 0;
  while (i < a.length || j < b.length) {
    if (i === a.length) rows.push({ right: b[j++], change: true });
    else if (j === b.length) rows.push({ left: a[i++], change: true });
    else if (score[i][j] === match(i, j) + score[i + 1][j + 1])
      rows.push({ left: a[i++], right: b[j++], change: true });
    else if (score[i][j] === score[i + 1][j]) rows.push({ left: a[i++], change: true });
    else rows.push({ right: b[j++], change: true });
  }
  return rows;
}
export function align(left: string, right: string): Row[] {
  // Bound work on completely rewritten files. A full replacement is still a lossless diff.
  const parts = diffLines(left, right, { maxEditLength: 1500 }) ?? [
    { value: left, removed: true, added: false },
    { value: right, added: true, removed: false },
  ];
  const rows: Row[] = [];
  let a = 1,
    b = 1;
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    if (!p.removed && !p.added) {
      for (const l of lines(p.value, a)) {
        rows.push({ left: l, right: { ...l, number: b++ }, change: false });
        a++;
      }
      continue;
    }
    const prev = p.removed ? lines(p.value, a) : [];
    const next = p.added ? lines(p.value, b) : parts[i + 1]?.added ? lines(parts[++i].value, b) : [];
    for (const row of replacements(prev, next)) rows.push(row);
    a += prev.length;
    b += next.length;
  }
  return rows;
}

export function words(row: Row) {
  if (!row.change || !row.left || !row.right || row.left.text.length + row.right.text.length > 5000) return;
  return diffWordsWithSpace(row.left.text, row.right.text, { maxEditLength: 280 });
}

export function changes(left: Files, right: Files): FileChange[] {
  return [...new Set([...Object.keys(left), ...Object.keys(right)])].sort().map((path) => {
    const status = !Object.hasOwn(left, path)
      ? 'added'
      : !Object.hasOwn(right, path)
        ? 'removed'
        : left[path] === right[path]
          ? 'unchanged'
          : 'modified';
    const rows = align(left[path] ?? '', right[path] ?? '');
    const added = rows.filter((r) => r.change && r.right).length;
    const removed = rows.filter((r) => r.change && r.left).length;
    return { path, status, rows, added, removed };
  });
}

// Undo later writes to reconstruct the exact context of a single round. Older
// records can infer a first write from the seed, never an intermediate version.
export function roundFiles(source: Files, branch: Branch, at: number) {
  const files = { ...branch.files };
  for (let i = branch.turns.length - 1; i >= 0; i--) {
    const turn = branch.turns[i];
    if (turn.started < at) break;
    const after = { ...files };
    for (const path of new Set(turn.edits)) {
      if (turn.before?.[path] === null) delete files[path];
      else if (turn.before?.[path] !== undefined) files[path] = turn.before[path];
      else if (branch.turns.slice(0, i).some((t) => t.edits.includes(path))) return;
      else files[path] = source[path];
    }
    if (turn.started === at) return { before: files, after };
  }
}
