import { actor } from '../context';
import { useMemo, useState } from 'react';
import {
  ArrowRight,
  ChevronRight,
  Columns2,
  FileText,
  Folder,
  Layers,
  Rows2,
  Server,
  FolderTree,
} from 'lucide-react';
import type { Branch, Experiment } from '../types';
import { Mayor, modelName } from './compare';
import { changes, roundFiles, words, type FileChange, type Row } from './deltas';
import './changes.css';

function Counts({ plus, minus }: { plus: number; minus: number }) {
  return (
    <span className="counts">
      <span>+{plus}</span>
      <span>−{minus}</span>
    </span>
  );
}
function Tree({
  files,
  selected,
  pick,
  folder = '',
}: {
  files: FileChange[];
  selected?: string;
  pick: (path: string) => void;
  folder?: string;
}) {
  const children = new Map<string, FileChange[]>();
  const leaves = [];
  for (const file of files) {
    const name = file.path.slice(folder.length);
    if (!name.includes('/')) {
      leaves.push(file);
      continue;
    }
    const dir = name.split('/')[0];
    if (!children.has(dir)) children.set(dir, []);
    children.get(dir)?.push(file);
  }
  return (
    <>
      {[...children.entries()].map(([dir, nested]) => (
        <details open key={dir}>
          <summary>
            <ChevronRight />
            <Folder />
            {dir}
            <span>{nested.length}</span>
          </summary>
          <Tree files={nested} selected={selected} pick={pick} folder={`${folder + dir}/`} />
        </details>
      ))}
      {leaves.map((file) => (
        <button
          type="button"
          title={file.path}
          aria-current={selected === file.path}
          key={file.path}
          onClick={() => pick(file.path)}
        >
          <FileText />
          <span>{file.path.slice(folder.length)}</span>
          {file.status !== 'unchanged' && <b className={file.status}>{file.status[0].toUpperCase()}</b>}
        </button>
      ))}
    </>
  );
}

function DiffRow({ row, split, side }: { row: Row; split: boolean; side?: 'left' | 'right' }) {
  const spans = words(row);
  function cell(side: 'left' | 'right') {
    const line = row[side];
    if (!line) return <div className="blank" />;
    const left = side === 'left';
    const sign = row.change ? (left ? '−' : '+') : ' ';
    return (
      <div className={`codeLine ${row.change ? (left ? 'del' : 'add') : ''}`}>
        {split ? (
          <span>{line.number}</span>
        ) : (
          <>
            <span>{!row.change || left ? row.left?.number : ''}</span>
            <span>{!row.change || !left ? row.right?.number : ''}</span>
          </>
        )}
        <span>{sign}</span>
        <code>
          {spans
            ? spans.map((part, i) => {
                if (left ? part.added : part.removed) return null;
                return part.added || part.removed ? (
                  <mark key={String(i) + part.value}>{part.value}</mark>
                ) : (
                  part.value
                );
              })
            : line.text}
          {!line.end && (
            <span className="noNewline" title="No newline at end of file">
              {' '}
              ∅
            </span>
          )}
        </code>
      </div>
    );
  }
  if (split)
    return (
      <div className="paired">
        {cell('left')}
        {cell('right')}
      </div>
    );
  return cell(side ?? 'left');
}
function Patch({
  file,
  oldName,
  newName,
  split,
}: {
  file: FileChange;
  oldName: string;
  newName: string;
  split: boolean;
}) {
  const [full, setFull] = useState(false);
  const visible = new Set<number>();
  if (!full && file.status !== 'unchanged') {
    for (const [i, row] of file.rows.entries())
      if (row.change) for (let j = i - 3; j <= i + 3; j++) visible.add(j);
  }
  const content = [];
  let last = -1;
  for (let i = 0; i < file.rows.length; i++) {
    const row = file.rows[i];
    if (visible.size && (!visible.has(i) || (!row.change && (row.left?.text.length ?? 0) > 220))) continue;
    if (i - last > 1)
      content.push(
        <button className="fold" type="button" key={`fold${i}`} onClick={() => setFull(true)}>
          Show {i - last - 1} unchanged {i - last === 2 ? 'line' : 'lines'}
        </button>,
      );
    if (!split && row.change) {
      let end = i + 1;
      while (file.rows[end]?.change) end++;
      for (const side of ['left', 'right'] as const)
        for (const line of file.rows.slice(i, end)) {
          if (line[side])
            content.push(<DiffRow key={side + line[side].number} row={line} split={false} side={side} />);
        }
      i = end - 1;
    } else
      content.push(
        <DiffRow key={`${String(row.left?.number)}-${row.right?.number}`} row={row} split={split} />,
      );
    last = i;
  }
  if (last < file.rows.length - 1)
    content.push(
      <button className="fold" type="button" key="tail" onClick={() => setFull(true)}>
        Show {file.rows.length - last - 1} unchanged lines
      </button>,
    );
  return (
    <div className="patch">
      <div className="fileHeading">
        <FileText />
        <code>{file.path}</code>
        <span className="tag">{file.status}</span>
        <Counts plus={file.added} minus={file.removed} />
      </div>
      <div className={`revisionLabels ${split ? 'split' : ''}`}>
        <span>{oldName}</span>
        {!split && <ArrowRight />}
        <span>{newName}</span>
      </div>
      <div className="codeBody">{content.length ? content : <p>Empty file</p>}</div>
    </div>
  );
}
function SystemChanges({ b, e }: { b: Branch; e: Experiment }) {
  const [sample, setSample] = useState('');
  const snapshots = b.turns.filter((t) => t.inventory && t.started >= e.created);
  if (e.mode === 'practice')
    return (
      <div className="observations">
        <h3>VM changes since boot</h3>
        <p>A local rehearsal has no virtual machines.</p>
      </div>
    );
  const audit = sample ? snapshots.find((t) => t.started === Number(sample))?.inventory : b.inventory;
  return (
    <div className="observations">
      <div className="sampleHeading">
        <h3>VM changes since boot</h3>
        {!!snapshots.length && (
          <select aria-label="VM snapshot" value={sample} onChange={(event) => setSample(event.target.value)}>
            <option value="">Latest snapshot</option>
            {snapshots.map((t) => (
              <option key={t.started} value={t.started}>
                After prompt {b.turns.indexOf(t) + 1}
              </option>
            ))}
          </select>
        )}
      </div>
      <p>
        Snapshots cover installed Debian packages, systemd configuration, cron definitions, local binaries and
        project metadata. Background services can also make changes. See Activity for commands run by this
        agent.
      </p>
      {!audit ? (
        <p className="notice">
          {b.inventoryError
            ? 'The last VM snapshot failed.'
            : b.phase === 'archived'
              ? 'No system snapshot was recorded for this archive.'
              : 'The first snapshot is taken after a message or a refresh while running.'}
        </p>
      ) : (
        <>
          <div className="sampled">
            <Server />
            {audit.count} observed changes · {new Date(audit.sampled).toLocaleString()}
          </div>
          {(b.inventoryError || audit.incomplete) && (
            <p className="notice">
              {b.inventoryError
                ? 'Showing the last available sample. Latest scan failed.'
                : 'Scan or results limited. Some changes may be missing.'}
            </p>
          )}
          {audit.changes.map((item) => (
            <div className="systemChange" key={item.path}>
              <strong>{item.after === null ? 'Removed' : item.before === null ? 'Added' : 'Modified'}</strong>{' '}
              <code>{item.path}</code>
              {item.before !== null && <code className="del">− {item.before}</code>}
              {item.after !== null && <code className="add">+ {item.after}</code>}
            </div>
          ))}
          <p>
            File entries show mode, owner and group. Small files can include a content hash. Large binaries
            use size and modification time. Package entries show versions.
          </p>
        </>
      )}
    </div>
  );
}

export function ChangeViewer({ e, initial }: { e: Experiment; initial: string }) {
  const [label, setLabel] = useState(initial || e.branches[0].label);
  const [against, setAgainst] = useState('original');
  const [path, setPath] = useState('');
  const [all, setAll] = useState(false);
  const [system, setSystem] = useState(false);
  const [split, setSplit] = useState(() => window.innerWidth > 900);
  const b = e.branches.find((x) => x.label === label) ?? e.branches[0];
  const other = e.branches.find((x) => x.label === against);
  const single = against.startsWith('round-');
  const stamp = Number(against.slice(6));
  const round = useMemo(
    () => (single ? roundFiles(e.source.files, b, stamp) : undefined),
    [b, e.source.files, stamp, single],
  );
  const oldName = other ? `${actor(e.source)} ${other.label}` : single ? 'Before prompt' : 'Original context';
  const newName = single ? 'After prompt' : `${actor(e.source)} ${b.label}`;
  const files = useMemo(
    () => changes(round?.before ?? other?.files ?? e.source.files, round?.after ?? b.files),
    [round, other, b, e.source.files],
  );
  const modified = files.filter((f) => f.status !== 'unchanged');
  const visible = all ? files : modified;
  const selected = visible.find((f) => f.path === path) ?? modified[0] ?? visible[0];
  const totals = modified.reduce((n, f) => [n[0] + f.added, n[1] + f.removed], [0, 0]);
  return (
    <div className="changeViewer">
      <div className="mayorStrip">
        {e.branches.map((branch) => (
          <button
            type="button"
            key={branch.label}
            title={e.blind ? undefined : modelName(branch.model)}
            aria-pressed={b === branch}
            onClick={() => {
              setLabel(branch.label);
              if (against === branch.label || single) setAgainst('original');
            }}
          >
            <Mayor id={branch.label} /> {branch.label}
            {e.blind || e.branches.length > 4 ? '' : ` · ${modelName(branch.model)}`}
          </button>
        ))}
      </div>
      {b.previewPartial && (
        <p className="notice">Partial file preview. Large, binary or unreadable files may be omitted.</p>
      )}
      <div className="diffBox">
        <div className="diffTools">
          <div className="switch">
            <button type="button" aria-pressed={!system} onClick={() => setSystem(false)}>
              <FolderTree /> Files
            </button>
            <button type="button" aria-pressed={system} onClick={() => setSystem(true)}>
              <Server /> VM
            </button>
          </div>
          {!system && (
            <>
              <label>
                Compare
                <select
                  value={against}
                  aria-label="Compare revisions"
                  onChange={(ev) => setAgainst(ev.target.value)}
                >
                  <option value="original">Original context → {b.label}</option>
                  {e.branches
                    .filter((branch) => branch !== b)
                    .map((branch) => (
                      <option key={branch.label} value={branch.label}>
                        {actor(e.source)} {branch.label} → {b.label}
                      </option>
                    ))}
                  {b.turns.length > 0 && (
                    <optgroup label="Changes from one prompt">
                      {b.turns.map((t, i) => (
                        <option value={`round-${t.started}`} key={t.started}>
                          Prompt {i + 1} · {t.input.slice(0, 40)}
                          {t.input.length > 40 ? '…' : ''}
                        </option>
                      ))}
                    </optgroup>
                  )}
                </select>
              </label>
              <div className="switch layouts">
                <button type="button" aria-pressed={split} onClick={() => setSplit(true)}>
                  <Columns2 /> Split
                </button>
                <button type="button" aria-pressed={!split} onClick={() => setSplit(false)}>
                  <Rows2 /> Unified
                </button>
              </div>
            </>
          )}
        </div>
        {system ? (
          <SystemChanges key={b.label} b={b} e={e} />
        ) : single && !round ? (
          <p className="notice">
            This older run has no intermediate copy for that prompt. Compare with the original context
            instead.
          </p>
        ) : (
          <div className="diffLayout">
            <div className="fileList">
              <div className="totals">
                <strong>{modified.length} changed</strong>
                <Counts plus={totals[0]} minus={totals[1]} />
              </div>
              <label>
                <input type="checkbox" checked={all} onChange={(ev) => setAll(ev.target.checked)} /> Show all{' '}
                {files.length} files
              </label>
              <nav aria-label="Workspace folders">
                <Tree files={visible} selected={selected?.path} pick={setPath} />
              </nav>
            </div>
            {selected ? (
              <Patch
                key={selected.path + against + label}
                file={selected}
                oldName={oldName}
                newName={newName}
                split={split}
              />
            ) : (
              <div className="waiting">
                <Layers />
                No file differences in this comparison.
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
