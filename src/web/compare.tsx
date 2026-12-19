import { changedPaths } from '../files';
import { useState } from 'react';
import { Dialog } from './create';
import Markdown from 'react-markdown';
import {
  ArrowUp,
  Archive,
  ChevronLeft,
  ChevronRight,
  FilePenLine,
  Ellipsis,
  Star,
  Clock3,
  Coins,
  Layers,
  ArrowUpRight,
  Minimize2,
  RotateCcw,
  Moon,
  Play,
  LoaderCircle,
} from 'lucide-react';
import type { Branch, Experiment, Turn } from '../types';

export type Action = (action: string, target?: string, input?: string) => Promise<boolean>;
const colors = ['#fc8661', '#b19cf2', '#84cfba', '#f7cf61'];
export function Mayor({ id }: { id: string }) {
  const index = 'ABCD'.indexOf(id);
  return (
    <svg className="face" viewBox="0 0 48 48" aria-hidden="true">
      <g fill={colors[index]}>
        {index === 0 &&
          Array.from({ length: 12 }, (_, i) => (
            <rect
              key={String(i * 30)}
              x="18"
              y="1"
              width="12"
              height="30"
              rx="6"
              transform={`rotate(${i * 30} 24 24)`}
            />
          ))}
        {index === 1 && <path d="M4 18Q0 9 9 5Q24 -2 39 5Q48 9 44 18L33 39Q24 55 15 39Z" />}
        {index === 2 && <rect x="5" y="5" width="38" height="38" rx="11" transform="rotate(20 24 24)" />}
        {index === 3 && <circle cx="24" cy="24" r="22" />}
      </g>
      <g fill="none" stroke="#23221e" strokeWidth="3.1" strokeLinecap="round">
        <path d="M18 20v4M29 20v4" />
        <path strokeWidth="2.2" d={index % 2 ? 'M20 30q4 2 8 -1' : 'M19 30q5 5 10 0'} />
      </g>
    </svg>
  );
}

export function modelName(model: string) {
  const name = model.split('/').at(-1) ?? model;
  if (name === 'Hidden') return 'Hidden model';
  return name
    .replace(/^claude-fable-(\d+)-(\d+)$/, 'Claude Fable $1.$2')
    .replace(/^gemini-(\d+)-neon-xhigh$/, 'Gemini $1 Neon')
    .replace(/-astra$/, ' Astra')
    .replace(/^gpt-/, 'GPT-')
    .replace('gemini-', 'Gemini ')
    .replace('-flash-lite', ' Flash Lite')
    .replace('-mini', ' mini');
}
function Metrics({ turn, hidden, rehearsal }: { turn?: Turn; hidden: boolean; rehearsal: boolean }) {
  if (rehearsal) return <small>Scripted answer</small>;
  if (!turn || hidden || !turn.latency)
    return <small>{hidden ? 'Metrics hidden' : turn?.error ? 'Turn failed' : 'Awaiting response'}</small>;
  return (
    <div className="metrics">
      <span title="End-to-end elapsed time">
        <Clock3 />
        {(turn.latency / 1000).toFixed(2)}s
      </span>
      {turn.tokens != null && (
        <span>
          <Layers />
          {turn.tokens.toLocaleString('en-US')} tokens
        </span>
      )}
      {turn.cost != null && (
        <span title="Reported inference cost">
          <Coins />${turn.cost.toFixed(6)}
        </span>
      )}
    </div>
  );
}
function Output({ turn, busy }: { turn: Turn; busy: boolean }) {
  return turn.error ? (
    <p className="error">{turn.error}</p>
  ) : turn.output ? (
    <Markdown skipHtml disallowedElements={['img', 'a']} unwrapDisallowed>
      {turn.output}
    </Markdown>
  ) : (
    <small>{busy ? 'Thinking…' : 'Interrupted'}</small>
  );
}
export function Timeline({ b, e }: { b: Branch; e: Experiment }) {
  return (
    <div className="timeline">
      <h4>{e.mode === 'practice' ? 'Rehearsal' : 'Ring0 branch'}</h4>
      <code>{b.vm ?? b.phase}</code>
      {!e.blind && <p>{b.model}</p>}
      {b.compute != null && <p>Last sampled compute · ${b.compute.toFixed(6)}</p>}
      {b.turns.map((turn, i) => (
        <div key={turn.started}>
          <h4>
            Prompt {i + 1} · {new Date(turn.started).toLocaleTimeString()}
          </h4>
          <p>{turn.input}</p>
          <Metrics turn={turn} hidden={e.blind} rehearsal={e.mode === 'practice'} />
          {turn.error && <p className="error">{turn.error}</p>}
          {turn.commands?.map((entry, j) => (
            <details key={String(j) + entry.command}>
              <summary>
                Root shell ·{' '}
                {entry.exitCode === null
                  ? 'Running at last check'
                  : entry.exitCode === undefined
                    ? 'Requested'
                    : `Exit ${entry.exitCode}`}
              </summary>
              <pre>{entry.command}</pre>
              {entry.log && <code>{entry.log}</code>}
            </details>
          ))}
          {turn.edits.map((file, j) => (
            <small key={file + String(j)}>
              <FilePenLine />
              {file}
            </small>
          ))}
        </div>
      ))}
    </div>
  );
}
export function Card({
  b,
  e,
  busy,
  act,
  view,
  turn,
  expand,
  focus,
  edits,
}: {
  b: Branch;
  e: Experiment;
  busy: boolean;
  act: Action;
  view: string;
  turn?: Turn;
  expand: () => void;
  focus: boolean;
  edits: () => void;
}) {
  const [open, setOpen] = useState(false);
  const sleep = b.phase === 'sleeping';
  const updated = changedPaths(e.source.files, b.files).length;
  const status = e.blind ? `Mayor ${b.label}` : modelName(b.model);
  return (
    <section className={`card branch-${b.label}`} aria-label={`Mayor ${b.label}`}>
      <header className="cardhead">
        <Mayor id={b.label} />
        <div className="identity">
          <h3 title={b.model}>{status}</h3>
          <small>
            <b>{e.blind ? 'Hidden' : `Mayor ${b.label}`}</b>
            {!e.blind && b.reasoningEffort && ` · ${b.reasoningEffort}`} ·{' '}
            {b.phase === 'running' ? (e.mode === 'ring0' ? 'VM ready' : 'Ready') : b.phase}
          </small>
        </div>
        <button
          type="button"
          className="star"
          aria-label={`Favorite ${b.label}`}
          aria-pressed={!!b.favorite}
          disabled={busy}
          onClick={() => act('favorite', b.label)}
        >
          <Star fill={b.favorite ? 'currentColor' : 'none'} />
        </button>
        <button type="button" aria-label={focus ? 'Show all' : `Expand ${b.label}`} onClick={expand}>
          {focus ? <Minimize2 /> : <ArrowUpRight />}
        </button>
        {!e.closed && (
          <div className="relative">
            <button
              type="button"
              disabled={busy}
              aria-expanded={open}
              aria-label={`Actions for ${b.label}`}
              onClick={() => setOpen(!open)}
            >
              <Ellipsis />
            </button>
            {open && (
              <div className="menu">
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    act(sleep ? 'wake' : 'sleep', b.label);
                  }}
                >
                  {sleep ? <Play /> : <Moon />}
                  {sleep ? 'Wake' : 'Hibernate'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    if (
                      confirm(
                        'Clear the conversation and restore the initial files? Other files and OS changes stay on this VM.',
                      )
                    )
                      act('reset', b.label);
                  }}
                >
                  <RotateCcw />
                  Reset mayor
                </button>
              </div>
            )}
          </div>
        )}
      </header>
      <div className="answer" key={view + turn?.started}>
        {view === 'Activity' ? (
          <Timeline b={b} e={e} />
        ) : turn ? (
          <Output turn={turn} busy={busy} />
        ) : (
          <div className="waiting">
            {busy ? <LoaderCircle className="spin" /> : <Mayor id={b.label} />}
            <strong>
              {busy
                ? e.event
                : e.pendingPrompt
                  ? 'Follow-up pending'
                  : b.turns.length
                    ? 'No reply in this round'
                    : 'Waiting for a prompt'}
            </strong>
          </div>
        )}
      </div>
      {view === 'Compare' && (
        <footer>
          <Metrics turn={turn} hidden={e.blind} rehearsal={e.mode === 'practice'} />
          {!!updated && (
            <button type="button" onClick={edits} title="Current workspace changes">
              <FilePenLine />
              {updated} {updated === 1 ? 'file' : 'files'}
            </button>
          )}
        </footer>
      )}
    </section>
  );
}

export function Pager({ at, total, go }: { at: number; total: number; go: (n: number) => void }) {
  return (
    <div className="pager">
      <button type="button" aria-label="Previous prompt" disabled={at === 0} onClick={() => go(at - 1)}>
        <ChevronLeft />
      </button>
      <span>
        {at + 1} / {total}
      </span>
      <button type="button" aria-label="Next prompt" disabled={at === total - 1} onClick={() => go(at + 1)}>
        <ChevronRight />
      </button>
    </div>
  );
}
export function Composer({
  e,
  busy,
  act,
  after,
  limit,
  ttl,
  org,
  maxTurns,
}: {
  e: Experiment;
  busy: boolean;
  act: Action;
  after: () => void;
  limit: number;
  ttl: number;
  org?: string;
  maxTurns: number;
}) {
  const [input, setInput] = useState(e.pendingPrompt?.input ?? '');
  const [target, setTarget] = useState(e.pendingPrompt?.target ?? 'all');
  const [review, setReview] = useState(false);
  const archived = !!e.closed;
  const live = e.mode === 'ring0';
  const all = target === 'all';
  const label = all ? 'all mayors' : `Mayor ${target}`;
  const blocked = busy || !input.trim();
  const send = async () => {
    if (blocked) return;
    if (archived && live && !review) {
      setReview(true);
      return;
    }
    setReview(false);
    if (await act(archived ? 'continue' : 'ask', target, input.trim())) {
      setInput('');
      after();
    }
  };
  return (
    <div className="composeDock">
      {archived && (
        <small className="resumeHint">
          <Archive />{' '}
          {live
            ? 'Archived · Continue restores each mayor’s conversation and files on new VMs.'
            : 'Archived · Continue in a new scripted rehearsal.'}
        </small>
      )}
      {busy && e.pendingPrompt ? (
        <div className="pending">
          <LoaderCircle className="spin" />
          <div>
            <strong>Queued for {label}</strong>
            <p>{e.pendingPrompt.input}</p>
          </div>
        </div>
      ) : (
        <div className="composer">
          <select aria-label="Send to" value={target} onChange={(ev) => setTarget(ev.target.value)}>
            <option value="all">All mayors</option>
            {e.branches.map((b) => (
              <option key={b.label} value={b.label}>
                Mayor {b.label}
              </option>
            ))}
          </select>
          <textarea
            value={input}
            rows={2}
            maxLength={4000}
            aria-label="Prompt"
            onChange={(ev) => setInput(ev.target.value)}
            placeholder={
              !live
                ? 'Try a prompt to see sample replies…'
                : archived
                  ? `Ask ${label} a follow-up…`
                  : `Message ${label}…`
            }
            onKeyDown={(ev) => {
              if (ev.key === 'Enter' && !ev.shiftKey && !ev.nativeEvent.isComposing) {
                ev.preventDefault();
                void send();
              }
            }}
          />
          <button
            type="button"
            className="primary"
            disabled={blocked}
            onClick={send}
            aria-label={archived ? 'Continue conversation' : 'Send prompt'}
            title="Enter to send · Shift + Enter for a new line"
          >
            {archived ? 'Continue' : 'Send'}
            <ArrowUp />
          </button>
        </div>
      )}
      {review && (
        <Dialog title="Continue this conversation?" close={() => setReview(false)}>
          <p>
            Start {e.branches.length} new Ring0 VMs in <code>{org}</code> and restore each mayor’s own files,
            model and recent conversation. The archive stays intact.
          </p>
          <h4>Send to {label}</h4>
          <pre>{input}</pre>
          <p>
            Each mayor can run commands as root with internet access. Providers receive context, recent
            conversation and command output. Only the saved workspace preview is restored, not the VM disk.
          </p>
          <p>
            {ttl / 60} min lifetime · ${limit.toFixed(2)} branch compute limit ·{' '}
            {maxTurns ? `${maxTurns} new prompts per mayor. ` : ''}Seed and inference charges are separate.
          </p>
          <div className="actions">
            <button type="button" onClick={() => setReview(false)}>
              Back
            </button>
            <button type="button" className="primary" onClick={send} disabled={blocked}>
              Restore and send <ArrowUp />
            </button>
          </div>
        </Dialog>
      )}
    </div>
  );
}
