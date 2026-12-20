import { labels, actor } from '../context';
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
  Info,
  ArrowUpRight,
  Minimize2,
  RotateCcw,
  Terminal,
  Moon,
  Play,
  LoaderCircle,
} from 'lucide-react';
import type { Branch, Experiment, Turn } from '../types';

export type Action = (action: string, target?: string, input?: string) => Promise<boolean>;
const colors = ['#fc8661', '#b19cf2', '#84cfba', '#f7cf61'];
export function Mayor({ id }: { id: string }) {
  const position = labels.indexOf(id);
  const index = position % colors.length;
  return (
    <svg className="face" viewBox="0 0 48 48" aria-hidden="true">
      <g fill={colors[(index + Math.floor(position / colors.length)) % colors.length]}>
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
    .replace(/^kimi-k([\d.]+)-pro$/, 'Kimi K$1 Pro')
    .replace(/^deepseek-v([\d.]+)-flash-(\d{4})$/, 'DeepSeek V$1 Flash $2')
    .replace(/-astra$/, ' Astra')
    .replace(/^gpt-/, 'GPT-')
    .replace('gemini-', 'Gemini ')
    .replace('-flash-lite', ' Flash Lite')
    .replace('-mini', ' mini');
}
function TokenCounts({ usage }: { usage: NonNullable<Turn['tokenUsage']> }) {
  const values = [
    ['Input', usage.input],
    ['Cached input', usage.cachedInput],
    ['Output', usage.output],
  ] as const;
  return (
    <dl className="tokenCounts" aria-label="Tokens for this reply">
      {values.map(([label, count]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{count == null ? <span>Unavailable</span> : count.toLocaleString('en-US')}</dd>
        </div>
      ))}
    </dl>
  );
}

function TokenDetails({ turn, close }: { turn: Turn; close: () => void }) {
  const usage = turn.tokenUsage;
  return (
    <Dialog title="Tokens for this reply" close={close}>
      {usage && <TokenCounts usage={usage} />}
      <p>
        {usage
          ? `This reply used ${usage.requests.toLocaleString('en-US')} model ${usage.requests === 1 ? 'request' : 'requests'}.`
          : 'Only the total was saved for this reply.'}{' '}
        The total covers input and output across model requests, including follow-ups after tool calls.
      </p>
      <p>
        <strong>Input</strong> includes the prompt, instructions, conversation history, files and tool results
        sent to the model. Each request counts the context it receives.
      </p>
      <p>
        <strong>Cached input</strong> is the portion the provider read from its cache. The input count already
        includes it.
      </p>
      <p>
        <strong>Output</strong> includes generated text and tool calls. It can also include reasoning tokens.
      </p>
      {usage && (usage.input == null || usage.cachedInput == null || usage.output == null) && (
        <p>
          Unavailable means the provider omitted a count on at least one request. A reported zero appears as
          0.
        </p>
      )}
    </Dialog>
  );
}

function Metrics({ turn, hidden, rehearsal }: { turn?: Turn; hidden: boolean; rehearsal: boolean }) {
  const [showDetails, setShowDetails] = useState(false);
  if (rehearsal) return <small>Scripted answer</small>;
  if (!turn || hidden || turn.latency == null)
    return <small>{hidden ? 'Metrics hidden' : turn?.error ? 'Turn failed' : 'Awaiting response'}</small>;
  const usage = turn.tokenUsage;
  const hasDetails = usage && (usage.input != null || usage.cachedInput != null || usage.output != null);
  return (
    <>
      {hasDetails && <TokenCounts usage={usage} />}
      <div className="metrics">
        <span title="End-to-end elapsed time">
          <Clock3 />
          {(turn.latency / 1000).toFixed(2)}s
        </span>
        {(turn.tokens != null || usage) && (
          <button
            type="button"
            className="tokenInfo"
            aria-haspopup="dialog"
            title="How tokens are counted"
            onClick={() => setShowDetails(true)}
          >
            {turn.tokens == null
              ? hasDetails
                ? 'Token details'
                : 'Tokens unavailable'
              : `${turn.tokens.toLocaleString('en-US')} total tokens`}
            <Info />
          </button>
        )}
        {turn.cost != null && (
          <span title="Reported inference cost">
            <Coins />${turn.cost.toFixed(6)}
          </span>
        )}
      </div>
      {showDetails && <TokenDetails turn={turn} close={() => setShowDetails(false)} />}
    </>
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
function CommandList({ turn, expanded = false }: { turn: Turn; expanded?: boolean }) {
  return turn.commands?.map((entry, index) => {
    const status =
      entry.exitCode === null
        ? 'Running at last check'
        : entry.exitCode === undefined
          ? 'Requested'
          : `Exit ${entry.exitCode}`;
    return (
      <details className="shellCall" key={String(index) + entry.command} open={expanded}>
        <summary>
          {index + 1} · Root shell
          <span className={entry.exitCode ? 'exitFailure' : undefined}>{status}</span>
        </summary>
        <pre>{entry.command}</pre>
        {entry.pid != null && <small>PID {entry.pid}</small>}
        {entry.log && (
          <small>
            Guest log <code>{entry.log}</code>
          </small>
        )}
      </details>
    );
  });
}

function ToolCalls({ turn, agent, model }: { turn: Turn; agent: string; model?: string }) {
  const [open, setOpen] = useState(false);
  const count = turn.commands?.length ?? 0;
  if (!count) return null;
  const description = `${count} tool call${count === 1 ? '' : 's'}`;
  return (
    <>
      <button
        type="button"
        className="toolCount"
        aria-haspopup="dialog"
        aria-label={`${description} for ${agent}`}
        title={description}
        onClick={() => setOpen(true)}
      >
        <Terminal /> {description}
      </button>
      {open && (
        <Dialog title={`Tool calls · ${agent}`} close={() => setOpen(false)}>
          <div className="callReview">
            <small>
              {model && `${model} · `}
              {description} · {new Date(turn.started).toLocaleTimeString()}
            </small>
            <p className="callPrompt">{turn.input}</p>
            <CommandList turn={turn} expanded />
            {turn.error && <p className="error">{turn.error}</p>}
            {!!turn.edits.length && (
              <div className="callFiles">
                <h4>Files changed in this reply</h4>
                {turn.edits.map((path) => (
                  <small key={path}>
                    <FilePenLine />
                    <code>{path}</code>
                  </small>
                ))}
              </div>
            )}
            <p className="callNote">
              Understudy saves commands and exit status. Shell output stays out of the transcript.
            </p>
          </div>
        </Dialog>
      )}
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
          <CommandList turn={turn} />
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
  const agent = `${actor(e.source)} ${b.label}`;
  const status = e.blind ? agent : modelName(b.model);
  return (
    <section className={`card branch-${b.label}`} aria-label={agent}>
      <header className="cardhead">
        <Mayor id={b.label} />
        <div className="identity">
          <h3 title={b.model}>{status}</h3>
          <div className="identityMeta">
            <small>
              <b>{e.blind ? 'Hidden' : agent}</b>
              {!e.blind && b.reasoningEffort && ` · ${b.reasoningEffort}`} ·{' '}
              {b.phase === 'running' ? (e.mode === 'ring0' ? 'VM ready' : 'Ready') : b.phase}
            </small>
            {view === 'Compare' && turn && (
              <ToolCalls key={turn.started} turn={turn} agent={agent} model={e.blind ? undefined : status} />
            )}
          </div>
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
                  Reset {actor(e.source).toLowerCase()}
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
  after: (target: string) => void;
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
  const role = actor(e.source);
  const noun = role.toLowerCase();
  const label = all ? `all ${noun}s` : `${role} ${target}`;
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
      after(target);
    }
  };
  return (
    <div className="composeDock">
      {archived && (
        <small className="resumeHint">
          <Archive />{' '}
          {live
            ? `Archived · Continue restores each ${noun}’s conversation and files on new VMs.`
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
            <option value="all">All {noun}s</option>
            {e.branches.map((b) => (
              <option key={b.label} value={b.label}>
                {role} {b.label}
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
            Start {e.branches.length} new Ring0 VMs in <code>{org}</code> and restore each {noun}’s own files,
            model and recent conversation. The archive stays intact.
          </p>
          <h4>Send to {label}</h4>
          <pre>{input}</pre>
          <p>
            Each {noun} can run commands as root with internet access. Providers receive context, recent
            conversation and command output. Only the saved workspace preview is restored, not the VM disk.
          </p>
          <p>
            {ttl / 60} min lifetime · ${limit.toFixed(2)} shared compute budget ·{' '}
            {maxTurns ? `${maxTurns} new prompts per ${noun}. ` : ''}Seed and inference charges are separate.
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
