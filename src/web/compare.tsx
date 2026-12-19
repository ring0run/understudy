import { useState } from 'react';
import Markdown from 'react-markdown';
import {
  ArrowUp,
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
function Changes({ b, e }: { b: Branch; e: Experiment }) {
  const changed = Object.keys(e.source.files).filter((f) => b.files[f] !== e.source.files[f]);
  return (
    <>
      {changed.length === 0 && <p className="muted">No files changed in this workspace.</p>}
      {changed.map((path) => (
        <div key={path} className="edit">
          <strong>{path}</strong>
          <details>
            <summary>Original file</summary>
            <pre>{e.source.files[path]}</pre>
          </details>
          <h4>Current file</h4>
          <pre>{b.files[path]}</pre>
        </div>
      ))}
    </>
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
  const updated = Object.keys(b.files).filter((p) => b.files[p] !== e.source.files[p]).length;
  const status = e.blind ? `Mayor ${b.label}` : modelName(b.model);
  return (
    <section className={`card branch-${b.label}`} aria-label={`Mayor ${b.label}`}>
      <header className="cardhead">
        <Mayor id={b.label} />
        <div className="identity">
          <h3 title={b.model}>{status}</h3>
          <small>
            <b>{e.blind ? 'Hidden' : `Mayor ${b.label}`}</b> · {b.phase === 'running' ? 'Ready' : b.phase}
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
                    if (confirm('Discard this mayor’s conversation and edits?')) act('reset', b.label);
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
        {view === 'Changes' ? (
          <Changes b={b} e={e} />
        ) : view === 'Activity' ? (
          <Timeline b={b} e={e} />
        ) : turn ? (
          <Output turn={turn} busy={busy} />
        ) : (
          <div className="waiting">
            {busy ? <LoaderCircle className="spin" /> : <Mayor id={b.label} />}
            <strong>
              {busy ? e.event : b.turns.length ? 'No reply in this round' : 'Waiting for a prompt'}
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
}: {
  e: Experiment;
  busy: boolean;
  act: Action;
  after: () => void;
}) {
  const [input, setInput] = useState('');
  const [target, setTarget] = useState('all');
  const send = async () => {
    if (!busy && input.trim() && (await act('ask', target, input.trim()))) {
      setInput('');
      after();
    }
  };
  return (
    <div className="composer">
      <select aria-label="Send to" value={target} onChange={(e) => setTarget(e.target.value)}>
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
        onChange={(e) => setInput(e.target.value)}
        placeholder={
          e.mode === 'practice' ? 'Try a prompt to see sample replies…' : 'Ask a question or request an edit…'
        }
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            void send();
          }
        }}
      />
      <button
        type="button"
        className="primary"
        disabled={busy || !input.trim()}
        onClick={send}
        aria-label="Send prompt"
        title="Send (⌘ / Ctrl + Enter)"
      >
        <ArrowUp />
      </button>
    </div>
  );
}
