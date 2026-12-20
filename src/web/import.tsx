import { useRef, useState } from 'react';
import { ArrowRight, FolderOpen } from 'lucide-react';
import {
  eligible,
  stage,
  maxFiles,
  maxContextBytes,
  maxFileBytes,
  runtimeNames,
  type Selection,
} from '../context';
import type { Runtime, Files } from '../types';

export type SaveContext = (selection: Selection) => Promise<string>;
type Candidate = { file: File; path: string };

export function ImportFolder({
  save,
  back,
}: {
  save: (selection: Selection) => Promise<void>;
  back: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [name, setName] = useState('');
  const [runtime, setRuntime] = useState<Runtime>('workspace');
  const [choices, setChoices] = useState<Candidate[]>([]);
  const [ignored, setIgnored] = useState(0);
  const [selected, setSelected] = useState(new Set<string>());
  const [filter, setFilter] = useState('');
  const [review, setReview] = useState<{ selection: Selection; files: Files }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const picked = choices.filter((x) => selected.has(x.path));
  const size = picked.reduce((sum, x) => sum + x.file.size, 0);
  const visible = choices.filter((x) => x.path.toLowerCase().includes(filter.toLowerCase()));
  function choose(list: FileList | null) {
    if (!list?.length) return;
    const files = Array.from(list, (file) => ({
      file,
      path: file.webkitRelativePath.split('/').slice(1).join('/'),
    }));
    setName(list[0].webkitRelativePath.split('/')[0].slice(0, 60));
    setRuntime(files.some((x) => x.path === 'city.toml') ? 'gascity' : 'workspace');
    const candidates = files
      .filter((x) => eligible(x.path) && x.file.size <= maxFileBytes)
      .sort((a, b) => a.path.localeCompare(b.path));
    setChoices(candidates);
    setIgnored(list.length - candidates.length);
    setFilter('');
    setSelected(new Set());
    setError(candidates.length ? '' : 'No eligible text files in this folder.');
  }
  function toggle(items: Candidate[], include: boolean) {
    const next = new Set(selected);
    for (const { path } of items) {
      if (include) next.add(path);
      else next.delete(path);
    }
    setSelected(next);
    setError('');
  }
  async function proceed() {
    setBusy(true);
    setError('');
    try {
      if (review) await save(review.selection);
      else {
        const entries = await Promise.all(
          picked.map(async ({ path, file }): Promise<[string, string]> => [path, await file.text()]),
        );
        const selection = { name, runtime, entries };
        setReview({ selection, files: stage(selection) });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not import the selected files.');
    } finally {
      setBusy(false);
    }
  }
  const over = size > maxContextBytes || picked.length > maxFiles;
  return (
    <>
      {review ? (
        <>
          <p>
            Review the exact files for <strong>{name}</strong> · {runtimeNames[runtime]}. Saving stores a copy
            on this computer. A live run shares context with the providers you choose.
          </p>
          <p>Remove any private data or credentials before saving. Automatic checks can miss secrets.</p>
          <FileReview files={review.files} />
        </>
      ) : (
        <>
          {!choices.length && (
            <p>
              Choose which instructions, memory and working files to copy. Your original folder stays
              untouched.
            </p>
          )}
          <input
            type="file"
            hidden
            multiple
            aria-label="Context folder"
            ref={input}
            onChange={(e) => {
              choose(e.target.files);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            className="outline"
            disabled={busy}
            onClick={() => {
              if (input.current) {
                input.current.webkitdirectory = true;
                input.current.click();
              }
            }}
          >
            <FolderOpen />
            {choices.length ? 'Change folder' : 'Choose folder'}
          </button>
          {choices.length > 0 && (
            <>
              <div className="fields importFields">
                <label>
                  Context name
                  <input maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
                </label>
                <label>
                  Runtime
                  <select value={runtime} onChange={(e) => setRuntime(e.target.value as Runtime)}>
                    <option value="workspace">Agent workspace</option>
                    <option value="gascity">Gas City</option>
                  </select>
                </label>
              </div>
              <p>
                {runtime === 'workspace'
                  ? 'Keeps relative paths under /workspace. A root Bash agent uses your files without starting your original framework.'
                  : 'Runs a supervised mayor. The mayor prompt, memory/ and project/ keep their paths. Other files go under project/.'}
              </p>
              {choices.length > 8 && (
                <input
                  aria-label="Filter files"
                  placeholder="Filter files"
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                />
              )}
              <div className="between">
                <button type="button" disabled={!visible.length} onClick={() => toggle(visible, true)}>
                  {filter ? 'Select matches' : 'Select all'}
                </button>
                <button type="button" onClick={() => toggle(picked, false)}>
                  Clear selection
                </button>
              </div>
              <div className="picker">
                {visible.map((x) => (
                  <label key={x.path}>
                    <input
                      type="checkbox"
                      checked={selected.has(x.path)}
                      onChange={(e) => toggle([x], e.target.checked)}
                    />
                    <span>{x.path}</span>
                    <small>
                      {x.file.size < 1024 ? `${x.file.size} B` : `${(x.file.size / 1024).toFixed(1)} KiB`}
                    </small>
                  </label>
                ))}
                {!visible.length && <p>No matching files.</p>}
              </div>
              <p className={over ? 'error' : undefined}>
                {selected.size} of {maxFiles} files · {Math.ceil(size / 1024)} of {maxContextBytes / 1024} KiB
              </p>
              {!!ignored && <small>{ignored} excluded · Hidden, reserved, unsupported or over 96 KiB</small>}
            </>
          )}
        </>
      )}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <div className="actions">
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            setError('');
            if (review) setReview(undefined);
            else back();
          }}
        >
          Back
        </button>
        <button
          type="button"
          className="primary"
          disabled={busy || !name.trim() || !selected.size || over}
          onClick={proceed}
        >
          {review ? 'Save context' : 'Review files'} <ArrowRight />
        </button>
      </div>
    </>
  );
}

export function FileReview({ files }: { files: Files }) {
  return (
    <>
      {Object.entries(files).map(([file, text]) => (
        <details key={file}>
          <summary>{file}</summary>
          <pre>{text}</pre>
        </details>
      ))}
    </>
  );
}
