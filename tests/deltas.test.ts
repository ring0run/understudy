import { expect, it } from 'vitest';
import type { Branch, Turn } from '../src/types';
import { align, changes, roundFiles, words } from '../src/web/deltas';

it('retains every line and trailing newline when aligning modified blocks', () => {
  const texts = [
    '',
    '\n',
    'ab',
    'ab\n',
    'hello\nworld\n',
    'hello\n\nworld',
    '🐳\nsea\n\n',
    '\t  😄',
    'one\n two\r\n',
  ];
  for (const a of texts)
    for (const b of texts) {
      const rows = align(a, b);
      for (const side of ['left', 'right'] as const) {
        const lines = rows.flatMap((row) => (row[side] ? [row[side]] : []));
        expect(lines.map((l) => l.text + (l.end ? '\n' : '')).join('')).toBe(side === 'left' ? a : b);
        expect(lines.map((l) => l.number)).toEqual(lines.map((_, i) => i + 1));
      }
    }
});
it('aligns reworded lines across blank lines and marks individual changed words', () => {
  const rows = align(
    'Plan\n\nTern 10 seats\nSwift 23 seats',
    'Proposal\nTern 12 seats\nKestrel cancelled\nSwift 5 seats',
  );
  const tern = rows.find((row) => row.left?.text.startsWith('Tern'));
  expect(tern?.right?.text).toBe('Tern 12 seats');
  if (!tern) throw Error();
  expect(
    words(tern)
      ?.filter((p) => p.removed || p.added)
      .map((p) => p.value),
  ).toEqual(['10', '12']);
});
it('compares the union of nested paths and counts insertions and deletions', () => {
  const result = changes(
    { 'project/notes/a.md': 'a\nb', 'project/empty': '', 'project/old': 'abc' },
    { 'project/notes/a.md': 'a\nbc\nd', 'project/empty': '', 'project/new': '' },
  );
  expect(result.map((r) => r.status)).toEqual(['unchanged', 'added', 'modified', 'removed']);
  expect(result[2]).toMatchObject({ added: 2, removed: 1 });
});
it('reconstructs successive prompt changes and refuses to guess missing intermediate texts', () => {
  const path = 'project/incident.md';
  const turn = (started: number, before?: string): Turn => ({
    started,
    input: 'edit',
    edits: [path],
    before: before ? { [path]: before } : undefined,
  });
  const b: Branch = {
    label: 'A',
    model: 'x',
    phase: 'archived',
    files: { [path]: 'new' },
    turns: [turn(1), turn(2, 'middle')],
  };
  const source = { [path]: 'initial' };
  expect(roundFiles(source, b, 1)).toEqual({ before: source, after: { [path]: 'middle' } });
  expect(roundFiles(source, b, 2)).toEqual({ before: { [path]: 'middle' }, after: b.files });
  b.turns[1].before = undefined;
  expect(roundFiles(source, b, 1)).toBeUndefined();
  expect(roundFiles(source, b, 2)).toBeUndefined();
});

it('reconstructs new files and deletions through multiple comparisons', () => {
  const source = { 'a.txt': 'one' };
  const b: Branch = {
    label: 'A',
    model: 'x',
    phase: 'running',
    files: { 'a.txt': 'two' },
    turns: [
      { started: 1, input: 'move', edits: ['a.txt', 'b.txt'], before: { 'a.txt': 'one', 'b.txt': null } },
      { started: 2, input: 'replace', edits: ['b.txt', 'a.txt'], before: { 'b.txt': 'one', 'a.txt': null } },
    ],
  };
  const middle = { 'b.txt': 'one' };
  expect(roundFiles(source, b, 1)).toEqual({ before: source, after: middle });
  expect(roundFiles(source, b, 2)).toEqual({ before: middle, after: b.files });
});
