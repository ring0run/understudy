import { actor, isHarbor, labels, maxBranches, runtimeNames } from '../context';
import { FileReview, ImportFolder, type SaveContext } from './import';
import { useState, useRef, useLayoutEffect, type ReactNode } from 'react';
import { X, Check, ArrowRight, EyeOff, Cloud, FolderOpen, LockKeyhole } from 'lucide-react';
import type { Catalog, Experiment, Source } from '../types';

export function Dialog({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog ref={ref} aria-label={title} onCancel={close}>
      <div className="dialogHead">
        <h2>{title}</h2>
        <button type="button" aria-label="Close" onClick={close}>
          <X />
        </button>
      </div>
      {children}
    </dialog>
  );
}
export function SourceView({ source }: { source: Source }) {
  return (
    <div className="source">
      <div className="between">
        <strong>{source.name}</strong>
        <code>{source.digest.slice(0, 12)}</code>
      </div>
      <small>
        {runtimeNames[source.runtime ?? 'gascity']} · {Object.keys(source.files).length} files
      </small>
      <FileReview files={source.files} />
    </div>
  );
}
function orderedSources(data: Catalog) {
  return [...data.sources]
    .reverse()
    .sort((a, b) => Number(isHarbor(a)) - Number(isHarbor(b)) || Number(!!b.example) - Number(!!a.example));
}

export function Library({ data, close, save }: { data: Catalog; close: () => void; save: SaveContext }) {
  const [importing, setImporting] = useState(false);
  return (
    <Dialog title={importing ? 'Import folder' : 'Context library'} close={close}>
      {importing ? (
        <ImportFolder
          back={() => setImporting(false)}
          save={async (selection) => {
            await save(selection);
            setImporting(false);
          }}
        />
      ) : (
        <>
          <p>
            Bring your agent’s instructions, memory and project files. Each experiment starts from a saved
            copy.
          </p>
          <button type="button" className="primary" onClick={() => setImporting(true)}>
            <FolderOpen />
            Import folder
          </button>
          {orderedSources(data).map((s) => (
            <SourceView key={s.digest} source={s} />
          ))}
        </>
      )}
    </Dialog>
  );
}

export function NewRun({
  data,
  prior,
  save,
  submit,
  close,
}: {
  data: Catalog;
  prior?: Experiment;
  save: SaveContext;
  submit: (params: object) => Promise<void>;
  close: () => void;
}) {
  const ready = !!data.org && data.models.length > 0;
  const [practice, setPractice] = useState(!ready || prior?.mode === 'practice');
  const [name, setName] = useState(prior ? `${prior.name.slice(0, 51)} · Replay` : '');
  const sources = orderedSources(data);
  const [digest, setDigest] = useState(prior?.source.digest ?? sources[0].digest);
  const [importing, setImporting] = useState(false);
  const [count, setCount] = useState(prior?.branches.length ?? 2);
  const [blind, setBlind] = useState(prior?.blind ?? false);
  const [choices, setChoices] = useState(() =>
    prior && !prior.blind && prior.mode === 'ring0'
      ? prior.branches.map((b) => (data.models.includes(b.model) ? b.model : ''))
      : data.models.slice(0, 2),
  );
  const models = Array.from({ length: count }, (_, i) => choices[i] ?? '');
  const unassigned = models.filter((id) => !id).length;
  const [review, setReview] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const source = data.sources.find((s) => s.digest === digest) ?? data.sources[0];
  const role = actor(source);
  const noun = role.toLowerCase();
  if (importing)
    return (
      <Dialog title="Import folder" close={close}>
        <ImportFolder
          back={() => setImporting(false)}
          save={async (selection) => {
            setDigest(await save(selection));
            setImporting(false);
          }}
        />
      </Dialog>
    );
  return (
    <Dialog title={review ? 'Review experiment' : 'New experiment'} close={close}>
      {review ? (
        <>
          <p>
            <strong>{name.trim() || source.name}</strong> · {count} {practice ? 'scripted' : 'isolated'}{' '}
            {noun}s{blind ? ' · Blind comparison' : ''}
          </p>
          <SourceView source={source} />
          {practice ? (
            <p>Rehearsal uses fixed sample answers. No credentials or network requests are needed.</p>
          ) : (
            <>
              <p>
                <strong>Ring0</strong> · <code>{data.org}</code> · {data.ttl / 60} min lifetime
              </p>
              <p>
                Each fork gives its {noun} a root shell with internet access. Providers receive the selected
                files, prompts, recent history and command output. Use data you trust and can share.
              </p>
              <ul className="modelReview">
                {models.map((m, i) => (
                  <li key={`review-${labels[i]}`}>
                    {blind ? '' : `${labels[i]} · `}
                    {m}
                  </li>
                ))}
              </ul>
              <p>
                Compute budget of ${data.limit.toFixed(2)} shared across all {count} branches. Seed and model
                usage are billed separately.{' '}
                {data.maxTurns > 0 && `Up to ${data.maxTurns} prompts per ${noun}.`}
              </p>
            </>
          )}
          <div className="actions">
            <button type="button" onClick={() => setReview(false)}>
              Back
            </button>
            <button
              type="button"
              className="primary"
              disabled={sending}
              onClick={async () => {
                setSending(true);
                try {
                  await submit({
                    name: name.trim() || source.name,
                    digest,
                    models: practice ? [] : models,
                    count: practice ? count : undefined,
                    blind,
                    practice,
                    org: data.org,
                  });
                } catch (e) {
                  setError(String(e));
                  setSending(false);
                }
              }}
            >
              {practice ? 'Start rehearsal' : 'Launch on Ring0'}
              <ArrowRight />
            </button>
          </div>
        </>
      ) : (
        <>
          <div className="fields">
            <label>
              Experiment name
              <input
                value={name}
                maxLength={60}
                placeholder={source.name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <label>
              Agent context
              <select value={digest} onChange={(e) => setDigest(e.target.value)}>
                {sources.map((s) => (
                  <option value={s.digest} key={s.digest}>
                    {s.name} · {runtimeNames[s.runtime ?? 'gascity']} · {Object.keys(s.files).length} files ·{' '}
                    {s.digest.slice(0, 8)}
                  </option>
                ))}
              </select>
            </label>
            <button type="button" className="outline" onClick={() => setImporting(true)}>
              <FolderOpen />
              Import folder
            </button>
            <div className="switch">
              <button
                type="button"
                disabled={!ready}
                aria-pressed={!practice}
                onClick={() => setPractice(false)}
              >
                <Cloud /> Ring0
              </button>
              <button type="button" aria-pressed={practice} onClick={() => setPractice(true)}>
                <FolderOpen /> Local rehearsal
              </button>
            </div>
            <label className="row">
              Parallel {noun}s
              <select value={count} onChange={(e) => setCount(Number(e.target.value))}>
                {Array.from({ length: maxBranches - 1 }, (_, i) => (
                  <option key={labels[i + 1]} value={i + 2}>
                    {i + 2}
                  </option>
                ))}
              </select>
            </label>
            {practice ? (
              <small>
                Try the interface with scripted answers and no VM charges.
                {!ready && ' Add a test organization and models in config.json for live comparisons.'}
              </small>
            ) : (
              <div className="models">
                {models.map((m, i) => (
                  <label key={labels[i]} className="row">
                    {role} {labels[i]}
                    <select
                      value={m}
                      onChange={(e) => {
                        const next = [...choices];
                        next[i] = e.target.value;
                        setChoices(next);
                      }}
                    >
                      <option disabled value="">
                        Choose a model
                      </option>
                      {data.models.map((id) => (
                        <option key={id}>{id}</option>
                      ))}
                    </select>
                  </label>
                ))}
              </div>
            )}
            <button type="button" className="checkrow" aria-pressed={blind} onClick={() => setBlind(!blind)}>
              <EyeOff /> Shuffle and hide model names<span>{blind && <Check />}</span>
            </button>
          </div>
          <div className="actions">
            <small>
              {!practice && unassigned ? (
                `Choose ${unassigned} more model${unassigned === 1 ? '' : 's'}`
              ) : (
                <>
                  <LockKeyhole /> No live adapters
                </>
              )}
            </small>
            <button
              type="button"
              className="primary"
              disabled={!practice && unassigned > 0}
              onClick={() => setReview(true)}
            >
              Review <ArrowRight />
            </button>
          </div>
        </>
      )}
      {error && <p className="error">{error}</p>}
    </Dialog>
  );
}
