import { useState, useRef, useEffect, type ReactNode } from 'react';
import { X, Check, ArrowRight, EyeOff, FileText, Cloud, FolderOpen, LockKeyhole } from 'lucide-react';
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
  useEffect(() => {
    ref.current?.showModal();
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
      {Object.entries(source.files).map(([file, text]) => (
        <details key={file}>
          <summary>
            <FileText size={14} />
            {file}
          </summary>
          <pre>{text}</pre>
        </details>
      ))}
    </div>
  );
}
export function Library({ data, close }: { data: Catalog; close: () => void }) {
  return (
    <Dialog title="City library" close={close}>
      <p>
        Open any file to review the exact context each mayor will receive. Mayors can change any file on their
        own VM.
      </p>
      {data.sources.map((s) => (
        <SourceView key={s.digest} source={s} />
      ))}
      <h3>Stage a Gas City workspace</h3>
      <p>
        Stop the controller. From the Understudy folder, preview a local selection, then repeat with{' '}
        <code>--save</code> and restart.
      </p>
      <pre>
        node dist/cli.js import ~/my-city --name Harbor --files agents/mayor/prompt.template.md
        memory/MEMORY.md
      </pre>
    </Dialog>
  );
}

export function NewRun({
  data,
  prior,
  submit,
  close,
}: {
  data: Catalog;
  prior?: Experiment;
  submit: (params: object) => Promise<void>;
  close: () => void;
}) {
  const ready = !!data.org && data.models.length > 0;
  const [practice, setPractice] = useState(!ready || prior?.mode === 'practice');
  const [name, setName] = useState(prior ? `${prior.name.slice(0, 51)} · Replay` : '');
  const [digest, setDigest] = useState(prior?.source.digest ?? data.sources[0].digest);
  const [blind, setBlind] = useState(prior?.blind ?? false);
  const [models, setModels] = useState(
    prior && !prior.blind && prior.mode === 'ring0'
      ? prior.branches.map((b) => b.model).filter((m) => data.models.includes(m))
      : data.models.slice(0, 2),
  );
  const [review, setReview] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const source = data.sources.find((s) => s.digest === digest) ?? data.sources[0];
  function model(i: number, next: string) {
    setModels(models.map((v, j) => (i === j ? next : v)));
  }
  return (
    <Dialog title={review ? 'Review experiment' : 'New experiment'} close={close}>
      {review ? (
        <>
          <p>
            <strong>{name.trim() || source.name}</strong> ·{' '}
            {practice ? '2 scripted mayors' : `${models.length} isolated mayors`}
            {blind ? ' · Blind comparison' : ''}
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
                Each fork gives its mayor a root shell with internet access. Providers receive the selected
                files, prompts, recent history and command output. Use data you trust and can share.
              </p>
              <ul>
                {models.map((m, i) => (
                  <li key={`review-${'ABCD'[i]}`}>{m}</li>
                ))}
              </ul>
              <p>
                Branch compute limit ${data.limit.toFixed(2)}. Seed and model usage are billed separately.{' '}
                {data.maxTurns > 0 && `Up to ${data.maxTurns} prompts per mayor.`}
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
                    models,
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
              City context
              <select value={digest} onChange={(e) => setDigest(e.target.value)}>
                {data.sources.map((s) => (
                  <option value={s.digest} key={s.digest}>
                    {s.name} · {Object.keys(s.files).length} files · {s.digest.slice(0, 8)}
                  </option>
                ))}
              </select>
            </label>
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
            {practice ? (
              <p>
                Try the interface with scripted answers and no VM charges.
                {!ready && ' Add a test organization and models in config.json for live comparisons.'}
              </p>
            ) : (
              <>
                {models.map((m, i) => (
                  <div className="row" key={'ABCD'[i]}>
                    <label className="row">
                      Mayor {'ABCD'[i]}
                      <select value={m} onChange={(e) => model(i, e.target.value)}>
                        {data.models.map((id) => (
                          <option key={id}>{id}</option>
                        ))}
                      </select>
                    </label>
                    {models.length > 2 && (
                      <button
                        type="button"
                        aria-label={`Remove mayor ${'ABCD'[i]}`}
                        onClick={() => setModels(models.filter((_, j) => j !== i))}
                      >
                        <X />
                      </button>
                    )}
                  </div>
                ))}
                {models.length < 4 && (
                  <button
                    type="button"
                    className="outline"
                    onClick={() =>
                      setModels([...models, data.models.find((m) => !models.includes(m)) ?? data.models[0]])
                    }
                  >
                    + Add mayor
                  </button>
                )}
              </>
            )}
            <button type="button" className="checkrow" aria-pressed={blind} onClick={() => setBlind(!blind)}>
              <EyeOff /> Shuffle and hide model names<span>{blind && <Check />}</span>
            </button>
          </div>
          <div className="actions">
            <small>
              <LockKeyhole /> No live adapters
            </small>
            <button
              type="button"
              className="primary"
              disabled={!practice && models.length < 2}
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
