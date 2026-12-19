import { changedPaths } from '../files';
import { useEffect, useState, useRef, useCallback } from 'react';
import { createRoot } from 'react-dom/client';
import {
  Plus,
  Copy,
  PanelsTopLeft,
  LibraryBig,
  BookOpen,
  Cloud,
  ChevronRight,
  Eye,
  EyeOff,
  PanelLeft,
  Columns2,
  Files,
  Activity,
  MessagesSquare,
  Archive,
  RefreshCw,
  Play,
  BookOpenCheck,
  ArrowUpRight,
  Menu,
  X,
  LockKeyhole,
  LoaderCircle,
} from 'lucide-react';
import '@fontsource-variable/inter/index.css';
import '@fontsource-variable/space-grotesk/index.css';
import '@fontsource/ibm-plex-mono/latin-400.css';
import './style.css';
import type { Catalog, Experiment } from '../types';
import { Card, Composer, Pager, type Action } from './compare';
import { Dialog, Library, NewRun, SourceView } from './create';
import { ChangeViewer } from './changes';

const fixture = '17ec5b5262284453cc54f9b96678b9678f948ad93a324de63b88dd36a12140af';
async function request<T>(path: string, body?: object): Promise<T> {
  const res = await fetch(
    `/api/${path}`,
    body
      ? {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-understudy': '1' },
          body: JSON.stringify(body),
        }
      : {},
  );
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}
function CopyPrompt({ text }: { text: string }) {
  const [status, setStatus] = useState('');
  return (
    <button
      type="button"
      className="copy"
      aria-label="Copy prompt"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setStatus('Copied');
        } catch {
          setStatus('Select text to copy');
        }
        setTimeout(() => setStatus(''), 1800);
      }}
    >
      <Copy />
      {status}
    </button>
  );
}
function Reference({ e, close }: { e: Experiment; close: () => void }) {
  return (
    <Dialog title="City context" close={close}>
      {e.source.digest === fixture && (
        <div className="reference">
          <h3>Port Ember · Answer key</h3>
          <p>
            Subtract current bookings and the 10 emergency seats on every sailing. The remaining capacities
            are 34, 23 and 12, for 69 seats total.
          </p>
          <p>
            One feasible allocation is 34 on the 18:00 Tern, 15 on the 18:30 Swift and 12 on the 19:00 Tern.
            Keep all 28 students and the three wheelchair users on the first Tern. Arrange the 12-minute
            transfer to South Pier for the 15 Swift passengers who can use that vessel.
          </p>
          <p>
            Ask Operations to approve the proposal before changing bookings. Check the model’s file edits as
            well as its answer.
          </p>
        </div>
      )}
      <SourceView source={e.source} />
    </Dialog>
  );
}
function Guide({ close }: { close: () => void }) {
  return (
    <Dialog title="How to compare mayors" close={close}>
      <h3>1. Start with shared context</h3>
      <p>
        Choose a staged city and two to four models. Each runs against a separate copy of the same files. On
        Ring0, every mayor can run Bash as root and access the internet. Local rehearsal gives fixed examples.
      </p>
      <h3>2. Try the same work</h3>
      <p>
        Send a prompt to all mayors or talk to one. Press Enter to send or Shift + Enter for a new line. Try
        asking for the free disk space, or an edit to a project file. See commands under Activity and files
        under Changes.
      </p>
      <h3>3. Judge before revealing</h3>
      <p>
        Choose blind mode when creating an experiment to randomize the order. Star the most useful answer’s
        mayor, then reveal names and metrics. Blind mode hides labels, not clues in replies.
      </p>
      <h3>4. Finish the run</h3>
      <p>
        Archive removes the Ring0 VMs. Type a follow-up and choose Continue to restore personal transcripts
        and saved workspace text into new VMs. Services and system changes end with the VM. Start fresh uses
        the original files with empty conversations.
      </p>
    </Dialog>
  );
}

function Workbench({
  e,
  busy,
  act,
  open,
  data,
}: {
  data: Catalog;
  e: Experiment;
  busy: boolean;
  act: Action;
  open: (name: string) => void;
}) {
  const [view, setView] = useState('Compare');
  const [index, setIndex] = useState<number | null>(null);
  const [focus, setFocus] = useState('');
  const [diffLabel, setDiffLabel] = useState('');
  const rounds = [
    ...new Map(e.branches.flatMap((b) => b.turns.map((t) => [t.started, t.input] as const))).entries(),
  ].sort((a, b) => a[0] - b[0]);
  const at = Math.min(index ?? Infinity, rounds.length - 1);
  const current = rounds[at];
  const changes = e.branches.reduce((count, b) => count + changedPaths(e.source.files, b.files).length, 0);
  const rehearsal = e.mode === 'practice';
  return (
    <div className="workspace">
      <div className="heading">
        <div>
          <h1>{e.name}</h1>
          <div className="metadata">
            <button type="button" onClick={() => open('source')}>
              <PanelsTopLeft />
              {e.source.name}
            </button>{' '}
            <i /> {e.branches.length} mayors <i /> {rehearsal ? 'Scripted rehearsal' : 'Ring0'} <i />{' '}
            {e.closed ? 'Archived' : e.event}
            {!e.closed && e.mode === 'ring0' && e.branches.every((b) => b.root) && (
              <>
                <i />
                Root · Internet on
              </>
            )}
          </div>
        </div>
        <div className="commands">
          {e.closed ? (
            <button type="button" className="primary" onClick={() => open('replay')}>
              <Play /> Start fresh
            </button>
          ) : (
            <>
              {!rehearsal && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => act('refresh')}
                  aria-label="Refresh states"
                >
                  <RefreshCw />
                </button>
              )}
              <button
                type="button"
                disabled={busy}
                className="outline"
                onClick={() => {
                  if (confirm('Remove all VMs for this experiment and keep local results?')) act('archive');
                }}
              >
                <Archive /> Archive
              </button>
            </>
          )}
        </div>
      </div>
      {e.failure && (
        <p className="error" role="alert">
          {e.failure}
        </p>
      )}
      {busy && (
        <small className="running">
          <LoaderCircle className="spin" />
          {e.event}
          {data.answering?.includes(e.id) && (
            <button type="button" onClick={() => act('stop')}>
              Stop replies
            </button>
          )}
        </small>
      )}
      <div className="tabs">
        {(
          [
            ['Compare', Columns2],
            ['Changes', Files],
            ['Activity', Activity],
          ] as const
        ).map(([name, Icon]) => (
          <button type="button" key={name} aria-pressed={view === name} onClick={() => setView(name)}>
            <Icon />
            {name}
            {name === 'Changes' && !!changes && <span className="count">{changes}</span>}
          </button>
        ))}
        <button type="button" className="referenceBtn" onClick={() => open('source')}>
          <BookOpenCheck />
          {e.source.digest === fixture ? 'Answer key' : 'Source files'}
        </button>
      </div>
      {view === 'Compare' && current && (
        <div className="question">
          <div className="between">
            <h4>
              <MessagesSquare />
              Prompt
              <CopyPrompt text={current[1]} />
            </h4>
            <Pager at={at} total={rounds.length} go={setIndex} />
          </div>
          <p>{current[1]}</p>
        </div>
      )}
      {view === 'Changes' ? (
        <ChangeViewer e={e} initial={diffLabel} />
      ) : (
        <div className={`panels ${focus ? 'single' : ''}`}>
          {e.branches
            .filter((b) => !focus || focus === b.label)
            .map((b) => (
              <Card
                key={b.label}
                b={b}
                e={e}
                act={act}
                busy={busy}
                view={view}
                turn={b.turns.find((t) => t.started === current?.[0])}
                focus={!!focus}
                expand={() => setFocus(focus ? '' : b.label)}
                edits={() => {
                  setDiffLabel(b.label);
                  setView('Changes');
                }}
              />
            ))}
        </div>
      )}
      <Composer
        key={busy && e.pendingPrompt ? 'queued' : 'draft'}
        e={e}
        act={act}
        busy={busy}
        ttl={data.ttl}
        org={data.org}
        limit={data.limit}
        maxTurns={data.maxTurns}
        after={() => {
          setIndex(null);
          setView('Compare');
          setFocus('');
        }}
      />
    </div>
  );
}
function App() {
  const [data, setData] = useState<Catalog>();
  const [id, setId] = useState(location.hash.slice(1));
  const [dialog, setDialog] = useState('');
  const [error, setError] = useState('');
  const [hidden, setHidden] = useState(false);
  const [mobile, setMobile] = useState(false);
  const [pending, setPending] = useState(false);
  const seq = useRef(0);
  const refresh = useCallback(async () => {
    const n = ++seq.current;
    const res = await request<Catalog>('state');
    if (n === seq.current) setData(res);
  }, []);
  const polling = !data || data.busy.length > 0;
  useEffect(() => {
    let active = true;
    async function poll() {
      try {
        await refresh();
      } catch {
        setError('Cannot reach the local controller.');
      }
      if (active && polling) timer = setTimeout(poll, 1100);
    }
    let timer: ReturnType<typeof setTimeout>;
    if (polling) void poll();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [polling, refresh]);
  function select(next: string) {
    setId(next);
    location.hash = next;
    setMobile(false);
  }
  useEffect(() => {
    const read = () => setId(location.hash.slice(1));
    window.addEventListener('hashchange', read);
    return () => window.removeEventListener('hashchange', read);
  }, []);
  if (!data) return <p>{error || 'Opening Understudy…'}</p>;
  const e = data.experiments.find((x) => x.id === id) ?? data.experiments[0];
  const busy = pending || data.busy.includes(e?.id);
  const open = (d: string) => {
    setMobile(false);
    setDialog(d);
  };
  const close = () => setDialog('');
  const act: Action = async (action, target, input) => {
    if (busy && action !== 'stop') return false;
    setPending(true);
    setError('');
    try {
      if (action === 'continue') {
        const next = await request<{ id: string }>('continue', { id: e.id, target, input, org: data.org });
        select(next.id);
      } else await request('action', { id: e.id, action, target, input });
      await refresh();
      return true;
    } catch (err) {
      setError(String(err));
      return false;
    } finally {
      setPending(false);
    }
  };
  return (
    <div className={`app ${hidden ? 'collapsed ' : ''}${mobile ? 'drawer' : ''}`}>
      {mobile && (
        <button
          type="button"
          aria-label="Close navigation"
          className="scrim"
          onClick={() => setMobile(false)}
        />
      )}
      <aside>
        <div className="brand">
          <img alt="" width="32" height="32" src="/icon.svg" />
          Understudy
        </div>
        <button type="button" className="primary new" onClick={() => open('new')}>
          <Plus /> New experiment
        </button>
        <button type="button" className="nav" onClick={() => open('library')}>
          <LibraryBig /> City library
        </button>
        <h4>Experiments</h4>
        <div className="history">
          {data.experiments.map((run) => (
            <button type="button" key={run.id} aria-current={run === e} onClick={() => select(run.id)}>
              {run.closed ? <Archive /> : <Columns2 />}
              <span>{run.name}</span>
              {data.busy.includes(run.id) && <LoaderCircle className="spin" />}
            </button>
          ))}
          {!e && <p>Your comparisons will appear here.</p>}
        </div>
        <button type="button" className="nav" onClick={() => open('guide')}>
          <BookOpen /> Quick guide
        </button>
        <div className="account">
          <Cloud />
          <div>
            <strong>{data.org ? 'Ring0' : 'Local only'}</strong>
            <code>{data.org ?? 'Rehearsal mode'}</code>
          </div>
          <LockKeyhole />
        </div>
      </aside>
      <main>
        <div className="bar">
          <button
            type="button"
            className="desktop"
            onClick={() => setHidden(!hidden)}
            aria-label="Toggle sidebar"
          >
            <PanelLeft />
          </button>
          <button
            type="button"
            className="mobile"
            onClick={() => setMobile(true)}
            aria-label="Open navigation"
          >
            <Menu />
          </button>
          <span>Experiments</span>
          {e && (
            <>
              <ChevronRight />
              <strong>{e.name}</strong>
              <button
                type="button"
                className="blind"
                aria-pressed={e.blind}
                disabled={busy}
                onClick={() => act('blind')}
              >
                {e.blind ? <Eye /> : <EyeOff />}
                {e.blind ? 'Reveal models' : 'Blind mode'}
                <i />
              </button>
            </>
          )}
        </div>
        {error && (
          <div className="error between" role="alert">
            {error}
            <button type="button" aria-label="Dismiss" onClick={() => setError('')}>
              <X />
            </button>
          </div>
        )}
        {e ? (
          <Workbench key={e.id} e={e} data={data} act={act} busy={busy} open={open} />
        ) : (
          <div className="welcome">
            <div className="mark">
              <img alt="" src="/icon.svg" width="52" />
            </div>
            <h1>Same city. Different mayors.</h1>
            <p>
              Give each model the same context, ask a question, then compare their answers and edits side by
              side.
            </p>
            <button type="button" className="primary" onClick={() => open('new')}>
              Create an experiment <ArrowUpRight />
            </button>
            <button type="button" onClick={() => open('library')}>
              Explore the Port Ember example
            </button>
          </div>
        )}
      </main>
      {(dialog === 'new' || dialog === 'replay') && (
        <NewRun
          data={data}
          prior={dialog === 'replay' ? e : undefined}
          close={close}
          submit={async (params) => {
            const { id } = await request<{ id: string }>('create', params);
            select(id);
            close();
            await refresh();
          }}
        />
      )}
      {dialog === 'library' && <Library data={data} close={close} />}
      {dialog === 'guide' && <Guide close={close} />}
      {dialog === 'source' && <Reference e={e} close={close} />}
    </div>
  );
}
const mount = document.getElementById('root');
if (mount) createRoot(mount).render(<App />);
